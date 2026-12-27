import { Hono } from "hono";
import type { GuildBackupPayload, ManageableGuild } from "../../../shared/types";
import {
  companionPresenceSchema,
  companionWelcomeSchema,
  guildBackupImportSchema,
  guildConfigUpdateSchema,
} from "../../../shared/validation";
import {
  createCustomCommand,
  getCustomCommandByName,
  listCustomCommands,
} from "../../db/custom-commands";
import {
  createFaq,
  getFaqBySlug,
  listFaqs,
  slugifyFaq,
  updateFaq,
} from "../../db/faqs";
import {
  getGuildConfig,
  getGuildOverviewStats,
  pruneArchivedGuildData,
  upsertGuildConfig,
} from "../../db/guilds";
import { createRolePanel, listRolePanels } from "../../db/role-panels";
import {
  fetchGuildMeta,
  getBotGuilds,
  getGuild,
  sendChannelMessage,
} from "../../lib/discord-api";
import { errorMessage, logError } from "../../lib/logger";
import { runGuildHealthCheck } from "../../services/health-check";
import {
  buildBotInviteUrl,
  cachedFetchJson,
  getUserManageableGuilds,
  resolveBotClientId,
} from "../auth";
import {
  formatZodError,
  requireAuth,
  requireGuildAdmin,
  type ApiEnv,
} from "../middleware";
import {
  getCompanionHeartbeat,
  getCompanionPresence,
  setCompanionPresence,
} from "./companion";

export const guildsRoutes = new Hono<ApiEnv>();

guildsRoutes.use("*", requireAuth);

guildsRoutes.get("/", async (c) => {
  const session = c.get("session");
  const refresh = c.req.query("refresh") === "1";
  try {
    const [userGuilds, botClientId, botGuildIds] = await Promise.all([
      getUserManageableGuilds(session.at, refresh),
      resolveBotClientId(c.env),
      c.env.DISCORD_BOT_TOKEN
        ? cachedFetchJson(
            "bot-guilds",
            30,
            async () => {
              const guilds = await getBotGuilds(c.env.DISCORD_BOT_TOKEN!);
              return guilds.map((g) => g.id);
            },
            refresh,
          ).catch(() => [] as string[])
        : Promise.resolve([] as string[]),
    ]);

    const installedSet = new Set(botGuildIds);
    const items: ManageableGuild[] = userGuilds
      .map((g) => {
        const botInstalled = installedSet.has(g.id);
        return {
          id: g.id,
          name: g.name,
          icon: g.icon ?? null,
          owner: Boolean(g.owner),
          permissions: g.permissions ?? "0",
          botInstalled,
          inviteUrl:
            !botInstalled && botClientId
              ? buildBotInviteUrl(botClientId, g.id)
              : null,
        };
      })
      .sort(
        (a, b) =>
          Number(b.botInstalled) - Number(a.botInstalled) ||
          a.name.localeCompare(b.name),
      );

    return c.json({ guilds: items });
  } catch (error) {
    logError("Failed to list manageable guilds", { error: errorMessage(error) });
    return c.json({ error: "Could not load your Discord servers." }, 502);
  }
});

guildsRoutes.get("/:guildId/discord-meta", requireGuildAdmin, async (c) => {
  const guildId = c.req.param("guildId")!;
  const refresh = c.req.query("refresh") === "1";
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "DISCORD_BOT_TOKEN is not configured." }, 503);
  }
  try {
    const meta = await cachedFetchJson(
      `guild-meta/${guildId}`,
      60,
      () => fetchGuildMeta(c.env.DISCORD_BOT_TOKEN!, guildId),
      refresh,
    );
    return c.json(meta);
  } catch (error) {
    logError("Failed to fetch guild metadata", {
      guildId,
      error: errorMessage(error),
    });
    return c.json(
      { error: "Could not load channels and roles from Discord. Make sure the bot is in this server." },
      502,
    );
  }
});

guildsRoutes.get("/:guildId/overview", requireGuildAdmin, async (c) => {
  const guildId = c.req.param("guildId")!;
  const [config, overview] = await Promise.all([
    getGuildConfig(c.env.DB, guildId),
    getGuildOverviewStats(c.env.DB, guildId),
  ]);
  return c.json({ config, ...overview });
});

guildsRoutes.patch("/:guildId/config", requireGuildAdmin, async (c) => {
  const guildId = c.req.param("guildId")!;
  const raw = await c.req.json().catch(() => null);
  const parsed = guildConfigUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  const config = await upsertGuildConfig(c.env.DB, guildId, parsed.data);
  return c.json({ config });
});

guildsRoutes.post("/:guildId/prune", requireGuildAdmin, async (c) => {
  const guildId = c.req.param("guildId")!;
  const deleted = await pruneArchivedGuildData(c.env.DB, guildId);
  const overview = await getGuildOverviewStats(c.env.DB, guildId);
  return c.json({ deleted, storageFootprint: overview.storageFootprint });
});

guildsRoutes.get("/:guildId/health", requireGuildAdmin, async (c) => {
  const guildId = c.req.param("guildId")!;
  try {
    const result = await runGuildHealthCheck(c.env, guildId);
    return c.json(result);
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 502);
  }
});

guildsRoutes.get("/:guildId/companion", requireGuildAdmin, async (c) => {
  const guildId = c.req.param("guildId")!;
  const [status, presence, config] = await Promise.all([
    getCompanionHeartbeat(c.env.DB),
    getCompanionPresence(c.env.DB),
    getGuildConfig(c.env.DB, guildId),
  ]);
  return c.json({
    syncConfigured: Boolean(c.env.COMPANION_SYNC_SECRET),
    status,
    presence,
    config: config.companion,
  });
});

guildsRoutes.patch("/:guildId/companion/presence", requireGuildAdmin, async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = companionPresenceSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  await setCompanionPresence(c.env.DB, parsed.data);
  return c.json({ presence: parsed.data });
});

guildsRoutes.post("/:guildId/companion/test-welcome", requireGuildAdmin, async (c) => {
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "DISCORD_BOT_TOKEN is not configured." }, 503);
  }
  const guildId = c.req.param("guildId")!;
  const session = c.get("session");
  const raw = (await c.req.json().catch(() => null)) as { welcome?: unknown } | null;

  let welcome;
  if (raw && raw.welcome !== undefined) {
    const parsed = companionWelcomeSchema.safeParse(raw.welcome);
    if (!parsed.success) {
      return c.json({ error: formatZodError(parsed.error.issues) }, 400);
    }
    welcome = parsed.data;
  } else {
    welcome = (await getGuildConfig(c.env.DB, guildId)).companion.welcome;
  }

  if (!welcome.channelId) {
    return c.json({ error: "Select a welcome channel first." }, 400);
  }

  const guildInfo = await getGuild(c.env.DISCORD_BOT_TOKEN, guildId).catch(() => ({
    id: guildId,
    name: "this server",
    approximate_member_count: 1,
  }));

  const username = session.u.globalName ?? session.u.username;
  const memberCount = guildInfo.approximate_member_count ?? 1;
  const rendered = welcome.message
    .replaceAll("{user}", `<@${session.u.id}>`)
    .replaceAll("{username}", username)
    .replaceAll("{server}", guildInfo.name)
    .replaceAll("{memberCount}", String(memberCount));

  const avatarUrl = session.u.avatar
    ? `https://cdn.discordapp.com/avatars/${session.u.id}/${session.u.avatar}.png?size=256`
    : undefined;

  const payload = welcome.useEmbed
    ? {
        content: `[Test Preview] <@${session.u.id}>`,
        embeds: [
          {
            title: `Welcome to ${guildInfo.name}!`,
            description: rendered,
            color: welcome.embedColor,
            ...(avatarUrl ? { thumbnail: { url: avatarUrl } } : {}),
            footer: { text: `Member #${memberCount} · Test Welcome` },
            timestamp: new Date().toISOString(),
          },
        ],
        allowed_mentions: { parse: [] },
      }
    : {
        content: `[Test Preview] ${rendered}`,
        allowed_mentions: { parse: [] },
      };

  try {
    await sendChannelMessage(c.env.DISCORD_BOT_TOKEN, welcome.channelId, payload);
    return c.json({ ok: true, channelId: welcome.channelId });
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 502);
  }
});

guildsRoutes.get("/:guildId/export", requireGuildAdmin, async (c) => {
  const guildId = c.req.param("guildId")!;
  const [config, faqs, rolePanels, customCommands] = await Promise.all([
    getGuildConfig(c.env.DB, guildId),
    listFaqs(c.env.DB, guildId),
    listRolePanels(c.env.DB, guildId),
    listCustomCommands(c.env.DB, guildId),
  ]);

  const payload: GuildBackupPayload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    config: {
      modLogChannelId: config.modLogChannelId,
      reportsChannelId: config.reportsChannelId,
      ticketCategoryId: config.ticketCategoryId,
      ticketStaffRoleId: config.ticketStaffRoleId,
      ticketLogChannelId: config.ticketLogChannelId,
      streamDefaultChannelId: config.streamDefaultChannelId,
      streamDefaultRoleId: config.streamDefaultRoleId,
      streamDefaultTemplate: config.streamDefaultTemplate,
      modDmEnabled: config.modDmEnabled,
      modAppealUrl: config.modAppealUrl,
      companion: config.companion,
      appeals: config.appeals,
      modules: config.modules,
    },
    faqs: faqs.map((f) => ({
      question: f.question,
      answer: f.answer,
      category: f.category,
      slug: f.slug,
    })),
    rolePanels: rolePanels.map((p) => ({
      channelId: p.channelId,
      title: p.title,
      description: p.description,
      color: p.color,
      roles: p.roles,
    })),
    customCommands: customCommands.map((cmd) => ({
      name: cmd.name,
      description: cmd.description,
      responseType: cmd.responseType,
      responseContent: cmd.responseContent,
      embed: cmd.embed,
      ephemeral: cmd.ephemeral,
    })),
  };

  return c.json(payload);
});

guildsRoutes.post("/:guildId/import", requireGuildAdmin, async (c) => {
  const guildId = c.req.param("guildId")!;
  const raw = await c.req.json().catch(() => null);
  const parsed = guildBackupImportSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }

  let faqsImported = 0;
  let rolePanelsImported = 0;
  let customCommandsImported = 0;

  if (parsed.data.config) {
    await upsertGuildConfig(c.env.DB, guildId, parsed.data.config);
  }

  for (const faq of parsed.data.faqs ?? []) {
    const slug = faq.slug || slugifyFaq(faq.question);
    const existing = await getFaqBySlug(c.env.DB, guildId, slug);
    try {
      if (existing) {
        await updateFaq(c.env.DB, guildId, existing.id, { ...faq, slug });
      } else {
        await createFaq(c.env.DB, { guildId, ...faq, slug });
      }
      faqsImported += 1;
    } catch {
      // Skip if guild cap reached
    }
  }

  for (const panel of parsed.data.rolePanels ?? []) {
    try {
      await createRolePanel(c.env.DB, { guildId, ...panel });
      rolePanelsImported += 1;
    } catch {
      // Skip if guild cap reached
    }
  }

  for (const cmd of parsed.data.customCommands ?? []) {
    const existing = await getCustomCommandByName(c.env.DB, guildId, cmd.name);
    if (existing) continue;
    try {
      await createCustomCommand(c.env.DB, {
        guildId,
        name: cmd.name,
        description: cmd.description,
        responseType: cmd.responseType,
        responseContent: cmd.responseContent,
        embed: cmd.embed ?? null,
        ephemeral: cmd.ephemeral,
        discordCommandId: null,
      });
      customCommandsImported += 1;
    } catch {
      // Skip if guild cap reached
    }
  }

  return c.json({
    ok: true,
    imported: {
      config: Boolean(parsed.data.config),
      faqs: faqsImported,
      rolePanels: rolePanelsImported,
      customCommands: customCommandsImported,
    },
  });
});
