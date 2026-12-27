import { Hono } from "hono";
import {
  rolePanelCreateSchema,
  rolePanelUpdateSchema,
} from "../../../shared/validation";
import {
  createRolePanel,
  deleteRolePanel,
  getRolePanel,
  listRolePanels,
  setRolePanelMessage,
  updateRolePanel,
} from "../../db/role-panels";
import {
  editChannelMessage,
  sendChannelMessage,
} from "../../lib/discord-api";
import { formatRolePanelMessage } from "../../lib/discord-format";
import { errorMessage } from "../../lib/logger";
import {
  formatZodError,
  requireAuth,
  requireGuildAdmin,
  type ApiEnv,
} from "../middleware";

export const rolePanelsRoutes = new Hono<ApiEnv>();
rolePanelsRoutes.use("*", requireAuth, requireGuildAdmin);

rolePanelsRoutes.get("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const panels = await listRolePanels(c.env.DB, guildId);
  return c.json({ panels });
});

rolePanelsRoutes.post("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const raw = await c.req.json().catch(() => null);
  const parsed = rolePanelCreateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  try {
    const panel = await createRolePanel(c.env.DB, {
      guildId,
      ...parsed.data,
    });
    return c.json({ panel }, 201);
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 400);
  }
});

rolePanelsRoutes.put("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const raw = await c.req.json().catch(() => null);
  const parsed = rolePanelUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  const panel = await updateRolePanel(c.env.DB, guildId, id, parsed.data);
  if (!panel) return c.json({ error: "Role panel not found." }, 404);
  return c.json({ panel });
});

rolePanelsRoutes.post("/:id/deploy", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "DISCORD_BOT_TOKEN is not configured." }, 503);
  }
  const panel = await getRolePanel(c.env.DB, guildId, id);
  if (!panel) return c.json({ error: "Role panel not found." }, 404);

  const payload = formatRolePanelMessage(panel) as unknown as Record<string, unknown>;
  try {
    let messageId = panel.messageId;
    if (messageId) {
      try {
        await editChannelMessage(
          c.env.DISCORD_BOT_TOKEN,
          panel.channelId,
          messageId,
          payload,
        );
      } catch {
        const posted = await sendChannelMessage(
          c.env.DISCORD_BOT_TOKEN,
          panel.channelId,
          payload,
        );
        messageId = posted.id;
      }
    } else {
      const posted = await sendChannelMessage(
        c.env.DISCORD_BOT_TOKEN,
        panel.channelId,
        payload,
      );
      messageId = posted.id;
    }

    await setRolePanelMessage(c.env.DB, guildId, panel.id, messageId);
    const updated = await getRolePanel(c.env.DB, guildId, panel.id);
    return c.json({ panel: updated });
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 502);
  }
});

rolePanelsRoutes.delete("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const deleted = await deleteRolePanel(c.env.DB, guildId, id);
  if (!deleted) return c.json({ error: "Role panel not found." }, 404);
  return c.json({ ok: true });
});
