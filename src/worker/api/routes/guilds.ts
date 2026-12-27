import { Hono } from "hono";
import type { ManageableGuild } from "../../../shared/types";
import { guildConfigUpdateSchema } from "../../../shared/validation";
import {
  getGuildConfig,
  getGuildOverviewStats,
  pruneArchivedGuildData,
  upsertGuildConfig,
} from "../../db/guilds";
import { fetchGuildMeta, getBotGuilds } from "../../lib/discord-api";
import { errorMessage, logError } from "../../lib/logger";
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
