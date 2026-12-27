import { Hono } from "hono";
import { customCommandUpsertSchema } from "../../../shared/validation";
import {
  createCustomCommand,
  deleteCustomCommand,
  getCustomCommandById,
  listCustomCommands,
  updateCustomCommand,
} from "../../db/custom-commands";
import {
  createGuildCommand,
  deleteGuildCommand,
  editGuildCommand,
} from "../../lib/discord-api";
import { errorMessage, logWarn } from "../../lib/logger";
import { resolveBotClientId } from "../auth";
import {
  formatZodError,
  requireAuth,
  requireGuildAdmin,
  type ApiEnv,
} from "../middleware";

export const customCommandsRoutes = new Hono<ApiEnv>();
customCommandsRoutes.use("*", requireAuth, requireGuildAdmin);

customCommandsRoutes.get("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const commands = await listCustomCommands(c.env.DB, guildId);
  return c.json({ commands });
});

customCommandsRoutes.post("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const raw = await c.req.json().catch(() => null);
  const parsed = customCommandUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }

  let discordCommandId: string | null = null;
  let syncWarning: string | null = null;
  if (c.env.DISCORD_BOT_TOKEN) {
    const appId = await resolveBotClientId(c.env);
    if (appId) {
      try {
        const registered = await createGuildCommand(
          c.env.DISCORD_BOT_TOKEN,
          appId,
          guildId,
          { name: parsed.data.name, description: parsed.data.description },
        );
        discordCommandId = registered.id;
      } catch (error) {
        syncWarning = `Saved in dashboard, but Discord sync failed: ${errorMessage(error)}`;
        logWarn("Custom command Discord sync failed", {
          guildId,
          name: parsed.data.name,
          error: errorMessage(error),
        });
      }
    }
  }

  try {
    const command = await createCustomCommand(c.env.DB, {
      guildId,
      name: parsed.data.name,
      description: parsed.data.description,
      responseType: parsed.data.responseType,
      responseContent: parsed.data.responseContent,
      embed: parsed.data.embed ?? null,
      ephemeral: parsed.data.ephemeral,
      discordCommandId,
    });
    return c.json({ command, warning: syncWarning }, 201);
  } catch (error) {
    if (discordCommandId && c.env.DISCORD_BOT_TOKEN) {
      const appId = await resolveBotClientId(c.env);
      if (appId) {
        await deleteGuildCommand(
          c.env.DISCORD_BOT_TOKEN,
          appId,
          guildId,
          discordCommandId,
        ).catch(() => {});
      }
    }
    const msg = errorMessage(error);
    return c.json(
      { error: msg.includes("UNIQUE") ? "A custom command with that name already exists." : msg },
      msg.includes("UNIQUE") ? 409 : 400,
    );
  }
});

customCommandsRoutes.put("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const existing = await getCustomCommandById(c.env.DB, guildId, id);
  if (!existing) return c.json({ error: "Custom command not found." }, 404);

  const raw = await c.req.json().catch(() => null);
  const parsed = customCommandUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }

  let discordCommandId = existing.discordCommandId;
  let syncWarning: string | null = null;
  if (c.env.DISCORD_BOT_TOKEN) {
    const appId = await resolveBotClientId(c.env);
    if (appId) {
      try {
        if (discordCommandId) {
          await editGuildCommand(
            c.env.DISCORD_BOT_TOKEN,
            appId,
            guildId,
            discordCommandId,
            { name: parsed.data.name, description: parsed.data.description },
          );
        } else {
          const created = await createGuildCommand(
            c.env.DISCORD_BOT_TOKEN,
            appId,
            guildId,
            { name: parsed.data.name, description: parsed.data.description },
          );
          discordCommandId = created.id;
        }
      } catch (error) {
        syncWarning = `Updated in dashboard, but Discord sync failed: ${errorMessage(error)}`;
      }
    }
  }

  try {
    const command = await updateCustomCommand(c.env.DB, guildId, id, {
      name: parsed.data.name,
      description: parsed.data.description,
      responseType: parsed.data.responseType,
      responseContent: parsed.data.responseContent,
      embed: parsed.data.embed ?? null,
      ephemeral: parsed.data.ephemeral,
      discordCommandId,
    });
    return c.json({ command, warning: syncWarning });
  } catch (error) {
    const msg = errorMessage(error);
    return c.json(
      { error: msg.includes("UNIQUE") ? "A custom command with that name already exists." : msg },
      msg.includes("UNIQUE") ? 409 : 400,
    );
  }
});

customCommandsRoutes.delete("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const existing = await getCustomCommandById(c.env.DB, guildId, id);
  if (!existing) return c.json({ error: "Custom command not found." }, 404);

  if (existing.discordCommandId && c.env.DISCORD_BOT_TOKEN) {
    const appId = await resolveBotClientId(c.env);
    if (appId) {
      await deleteGuildCommand(
        c.env.DISCORD_BOT_TOKEN,
        appId,
        guildId,
        existing.discordCommandId,
      ).catch(() => {});
    }
  }
  await deleteCustomCommand(c.env.DB, guildId, id);
  return c.json({ ok: true });
});
