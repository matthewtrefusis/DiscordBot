import { Hono } from "hono";
import {
  streamSourceCreateSchema,
  streamSourceUpdateSchema,
} from "../../../shared/validation";
import {
  createStreamSource,
  deleteStreamSource,
  getStreamSource,
  listStreamSources,
  updateStreamSource,
} from "../../db/streams";
import { errorMessage } from "../../lib/logger";
import {
  resolveStreamSource,
  sendStreamTestAlert,
} from "../../services/stream-poller";
import {
  formatZodError,
  requireAuth,
  requireGuildAdmin,
  type ApiEnv,
} from "../middleware";

export const streamsRoutes = new Hono<ApiEnv>();
streamsRoutes.use("*", requireAuth, requireGuildAdmin);

streamsRoutes.get("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const sources = await listStreamSources(c.env.DB, guildId);
  return c.json({ sources });
});

streamsRoutes.post("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const raw = await c.req.json().catch(() => null);
  const parsed = streamSourceCreateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }

  try {
    const resolved = await resolveStreamSource(
      c.env,
      parsed.data.input,
      parsed.data.platformHint,
    );
    const source = await createStreamSource(c.env.DB, {
      guildId,
      platform: resolved.platform,
      externalId: resolved.externalId,
      handle: resolved.handle,
      displayName: resolved.displayName,
      channelUrl: resolved.channelUrl,
      uploadsPlaylistId: resolved.uploadsPlaylistId,
      targetChannelId: parsed.data.targetChannelId ?? null,
      mentionRoleId: parsed.data.mentionRoleId ?? null,
      customTemplate: parsed.data.customTemplate ?? null,
      notifyLive: parsed.data.notifyLive,
      notifyVideos: parsed.data.notifyVideos,
      excludeShorts: parsed.data.excludeShorts,
      editOnOffline: parsed.data.editOnOffline,
      lastLiveId: resolved.lastLiveId,
      lastVideoId: resolved.lastVideoId,
    });
    return c.json({ source }, 201);
  } catch (error) {
    const msg = errorMessage(error);
    const status = msg.includes("UNIQUE") ? 409 : msg.includes("Maximum") ? 400 : 400;
    return c.json(
      { error: msg.includes("UNIQUE") ? "That channel is already configured." : msg },
      status,
    );
  }
});

streamsRoutes.post("/test", async (c) => {
  const guildId = c.req.param("guildId")!;
  try {
    const sources = await listStreamSources(c.env.DB, guildId);
    const channelId = await sendStreamTestAlert(c.env, guildId, sources[0] ?? null);
    return c.json({ ok: true, channelId });
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 400);
  }
});

streamsRoutes.patch("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const raw = await c.req.json().catch(() => null);
  const parsed = streamSourceUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  const source = await updateStreamSource(c.env.DB, guildId, id, parsed.data);
  if (!source) return c.json({ error: "Stream source not found." }, 404);
  return c.json({ source });
});

streamsRoutes.delete("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const deleted = await deleteStreamSource(c.env.DB, guildId, id);
  if (!deleted) return c.json({ error: "Stream source not found." }, 404);
  return c.json({ ok: true });
});

streamsRoutes.post("/:id/test", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const source = await getStreamSource(c.env.DB, guildId, id);
  if (!source) return c.json({ error: "Stream source not found." }, 404);
  try {
    const channelId = await sendStreamTestAlert(c.env, guildId, source);
    return c.json({ ok: true, channelId });
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 400);
  }
});
