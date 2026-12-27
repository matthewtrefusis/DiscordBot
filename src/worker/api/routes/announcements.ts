import { Hono } from "hono";
import {
  scheduleAnnouncementSchema,
  sendAnnouncementSchema,
} from "../../../shared/validation";
import {
  createScheduledAnnouncement,
  deleteScheduledAnnouncement,
  listScheduledAnnouncements,
} from "../../db/announcements";
import { sendChannelMessage } from "../../lib/discord-api";
import { buildDiscordEmbed } from "../../lib/discord-format";
import { errorMessage } from "../../lib/logger";
import {
  formatZodError,
  requireAuth,
  requireGuildAdmin,
  type ApiEnv,
} from "../middleware";

export const announcementsRoutes = new Hono<ApiEnv>();
announcementsRoutes.use("*", requireAuth, requireGuildAdmin);

// Immediate send: zero D1 rows written!
announcementsRoutes.post("/send", async (c) => {
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "DISCORD_BOT_TOKEN is not configured." }, 503);
  }
  const raw = await c.req.json().catch(() => null);
  const parsed = sendAnnouncementSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  try {
    const { embeds, components } = buildDiscordEmbed(parsed.data.embed);
    const posted = await sendChannelMessage(
      c.env.DISCORD_BOT_TOKEN,
      parsed.data.channelId,
      {
        ...(parsed.data.content ? { content: parsed.data.content } : {}),
        ...(embeds.length > 0 ? { embeds } : {}),
        ...(components.length > 0 ? { components } : {}),
        allowed_mentions: { parse: [] },
      },
    );
    return c.json({ ok: true, messageId: posted.id });
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 502);
  }
});

announcementsRoutes.get("/scheduled", async (c) => {
  const guildId = c.req.param("guildId")!;
  const items = await listScheduledAnnouncements(c.env.DB, guildId);
  return c.json({ announcements: items });
});

announcementsRoutes.post("/scheduled", async (c) => {
  const guildId = c.req.param("guildId")!;
  const session = c.get("session");
  const raw = await c.req.json().catch(() => null);
  const parsed = scheduleAnnouncementSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  try {
    const announcement = await createScheduledAnnouncement(c.env.DB, {
      guildId,
      channelId: parsed.data.channelId,
      title: parsed.data.title,
      content: parsed.data.content,
      embed: parsed.data.embed,
      scheduledFor: parsed.data.scheduledFor,
      createdBy: session.u.globalName ?? session.u.username,
    });
    return c.json({ announcement }, 201);
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 400);
  }
});

announcementsRoutes.delete("/scheduled/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const deleted = await deleteScheduledAnnouncement(c.env.DB, guildId, id);
  if (!deleted) return c.json({ error: "Scheduled announcement not found." }, 404);
  return c.json({ ok: true });
});
