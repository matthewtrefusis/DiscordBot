import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import type {
  GuildConfig,
  PublicAppealCaseSummary,
  PublicAppealEligibility,
  PublicAppealPageResponse,
} from "../../../shared/types";
import { appealSubmitSchema } from "../../../shared/validation";
import { getGuildConfig } from "../../db/guilds";
import { listCasesForUser } from "../../db/moderation";
import type { AppEnv } from "../../env";
import {
  getGuild,
  getGuildBan,
  getGuildMember,
} from "../../lib/discord-api";
import { sendChannelMessage } from "../../lib/discord-api";
import { formatAppealSubmissionMessage } from "../../lib/discord-format";
import { errorMessage, logError } from "../../lib/logger";
import {
  cachedFetchJson,
  readSession,
  SESSION_COOKIE_NAME,
} from "../auth";
import { formatZodError, requireAuth, type ApiEnv } from "../middleware";

function getCache(): Cache | null {
  try {
    const store = caches as unknown as { default?: Cache };
    return store.default ?? null;
  } catch {
    return null;
  }
}

function cooldownCacheRequest(guildId: string, userId: string): Request {
  return new Request(`https://cache.internal/appeal-cooldown/${guildId}/${userId}`);
}

async function getAppealCooldown(guildId: string, userId: string): Promise<number | null> {
  const cache = getCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(cooldownCacheRequest(guildId, userId));
    if (!hit) return null;
    const data = (await hit.json()) as { expiresAt?: unknown };
    if (typeof data?.expiresAt === "number" && data.expiresAt > Date.now()) {
      return data.expiresAt;
    }
    return null;
  } catch {
    return null;
  }
}

async function setAppealCooldown(
  guildId: string,
  userId: string,
  cooldownHours: number,
): Promise<number> {
  const ttlSec = Math.max(60, Math.round(cooldownHours * 3600));
  const expiresAt = Date.now() + ttlSec * 1000;
  const cache = getCache();
  if (cache) {
    try {
      await cache.put(
        cooldownCacheRequest(guildId, userId),
        new Response(JSON.stringify({ expiresAt }), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `max-age=${ttlSec}`,
          },
        }),
      );
    } catch {
      // Ignore cache write errors
    }
  }
  return expiresAt;
}

async function resolveGuildPublicInfo(
  env: AppEnv,
  guildId: string,
): Promise<{ id: string; name: string; icon: string | null }> {
  const fallback = {
    id: guildId,
    name: `Server ${guildId.slice(-4)}`,
    icon: null as string | null,
  };
  if (!env.DISCORD_BOT_TOKEN) return fallback;
  try {
    return await cachedFetchJson(`appeal-guild/${guildId}`, 300, async () => {
      const g = await getGuild(env.DISCORD_BOT_TOKEN!, guildId);
      return {
        id: g.id,
        name: g.name,
        icon: g.icon ?? null,
      };
    });
  } catch {
    return fallback;
  }
}

async function inspectAppellantEligibility(
  env: AppEnv,
  guildId: string,
  userId: string,
  config: GuildConfig,
): Promise<PublicAppealEligibility> {
  let isBanned = false;
  let banReason: string | null = null;
  let banCheckUnavailable = false;
  let isTimedOut = false;
  let timeoutUntil: string | null = null;

  if (env.DISCORD_BOT_TOKEN) {
    try {
      const ban = await getGuildBan(env.DISCORD_BOT_TOKEN, guildId, userId);
      if (ban.status === "banned") {
        isBanned = true;
        banReason = ban.reason;
      } else if (ban.status === "forbidden") {
        banCheckUnavailable = true;
      }
    } catch {
      banCheckUnavailable = true;
    }

    if (!isBanned) {
      try {
        const member = await getGuildMember(env.DISCORD_BOT_TOKEN, guildId, userId);
        if (member.communication_disabled_until) {
          const untilMs = Date.parse(member.communication_disabled_until);
          if (Number.isFinite(untilMs) && untilMs > Date.now()) {
            isTimedOut = true;
            timeoutUntil = member.communication_disabled_until;
          }
        }
      } catch {
        // User may not be in the guild or lacks member access; safe to ignore
      }
    }
  } else {
    banCheckUnavailable = true;
  }

  const [rawCases, cooldownUntil] = await Promise.all([
    listCasesForUser(env.DB, guildId, userId, 3).catch(() => []),
    getAppealCooldown(guildId, userId),
  ]);

  const recentCases: PublicAppealCaseSummary[] = rawCases.map((item) => ({
    caseNumber: item.caseNumber,
    action: item.action,
    reason: item.reason,
    createdAt: item.createdAt,
  }));

  const cooldownActive = cooldownUntil !== null && cooldownUntil > Date.now();
  const canSubmit = (!config.appeals.requireBan || isBanned) && !cooldownActive;

  return {
    isBanned,
    banReason,
    banCheckUnavailable,
    isTimedOut,
    timeoutUntil,
    recentCases,
    cooldownUntil: cooldownActive ? cooldownUntil : null,
    canSubmit,
  };
}

export const appealsRoutes = new Hono<ApiEnv>();

appealsRoutes.get("/:guildId", async (c) => {
  const guildId = c.req.param("guildId");
  if (!guildId || !/^\d{17,20}$/.test(guildId)) {
    return c.json({ error: "Invalid guild ID." }, 400);
  }

  const [config, guild, session] = await Promise.all([
    getGuildConfig(c.env.DB, guildId),
    resolveGuildPublicInfo(c.env, guildId),
    readSession(c.env, getCookie(c, SESSION_COOKIE_NAME)),
  ]);

  const oauthConfigured = Boolean(
    c.env.DISCORD_CLIENT_ID && c.env.DISCORD_CLIENT_SECRET,
  );

  if (!config.appeals.enabled || !config.appeals.channelId) {
    const disabledPayload: PublicAppealPageResponse = {
      enabled: false,
      guild,
      requireBan: config.appeals.requireBan,
      cooldownHours: config.appeals.cooldownHours,
      introText: config.appeals.introText,
      questions: config.appeals.questions,
      authenticated: Boolean(session),
      oauthConfigured,
      user: session ? session.u : null,
      eligibility: null,
    };
    return c.json(disabledPayload);
  }

  const eligibility = session
    ? await inspectAppellantEligibility(c.env, guildId, session.u.id, config)
    : null;

  const payload: PublicAppealPageResponse = {
    enabled: true,
    guild,
    requireBan: config.appeals.requireBan,
    cooldownHours: config.appeals.cooldownHours,
    introText: config.appeals.introText,
    questions: config.appeals.questions,
    authenticated: Boolean(session),
    oauthConfigured,
    user: session ? session.u : null,
    eligibility,
  };

  return c.json(payload);
});

appealsRoutes.post("/:guildId", requireAuth, async (c) => {
  const guildId = c.req.param("guildId");
  if (!guildId || !/^\d{17,20}$/.test(guildId)) {
    return c.json({ error: "Invalid guild ID." }, 400);
  }
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "DISCORD_BOT_TOKEN is not configured." }, 503);
  }

  const session = c.get("session");
  const config = await getGuildConfig(c.env.DB, guildId);
  if (!config.appeals.enabled || !config.appeals.channelId) {
    return c.json({ error: "Appeals are not currently enabled for this server." }, 404);
  }

  const raw = await c.req.json().catch(() => null);
  const parsed = appealSubmitSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }

  const qa = config.appeals.questions.map((q, index) => ({
    question: q.label,
    required: q.required,
    answer: (parsed.data.answers[index] ?? "").trim(),
  }));

  for (const item of qa) {
    if (item.required && item.answer.length < 5) {
      return c.json(
        { error: "Please answer all required questions (at least 5 characters each)." },
        400,
      );
    }
  }
  if (!qa.some((item) => item.answer.length > 0)) {
    return c.json({ error: "Please provide at least one response." }, 400);
  }

  const eligibility = await inspectAppellantEligibility(
    c.env,
    guildId,
    session.u.id,
    config,
  );

  if (eligibility.cooldownUntil && eligibility.cooldownUntil > Date.now()) {
    return c.json(
      {
        error: "You already submitted an appeal recently. Please wait before submitting another.",
        cooldownUntil: eligibility.cooldownUntil,
      },
      429,
    );
  }
  if (config.appeals.requireBan && !eligibility.isBanned) {
    return c.json(
      { error: "This server only accepts appeals from currently banned accounts." },
      403,
    );
  }

  const appealId = crypto.randomUUID().slice(0, 8).toUpperCase();
  const payload = formatAppealSubmissionMessage({
    appealId,
    user: session.u,
    appealType: parsed.data.appealType,
    isBanned: eligibility.isBanned,
    banReason: eligibility.banReason,
    isTimedOut: eligibility.isTimedOut,
    timeoutUntil: eligibility.timeoutUntil,
    recentCases: eligibility.recentCases,
    qa: qa.map(({ question, answer }) => ({ question, answer })),
  });

  try {
    await sendChannelMessage(
      c.env.DISCORD_BOT_TOKEN,
      config.appeals.channelId,
      payload,
    );
  } catch (error) {
    logError("Failed to deliver appeal submission to Discord", {
      guildId,
      appealId,
      error: errorMessage(error),
    });
    return c.json({ error: "Could not deliver your appeal to staff right now." }, 502);
  }

  const cooldownUntil = await setAppealCooldown(
    guildId,
    session.u.id,
    config.appeals.cooldownHours,
  );

  return c.json({ ok: true, appealId, cooldownUntil }, 201);
});
