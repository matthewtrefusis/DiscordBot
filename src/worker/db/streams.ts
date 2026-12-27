import { MAX_STREAM_SOURCES_PER_GUILD } from "../../shared/discord-constants";
import type { StreamPlatform, StreamSource } from "../../shared/types";

interface StreamRow {
  id: string;
  guild_id: string;
  platform: StreamPlatform;
  external_id: string;
  handle: string;
  display_name: string;
  channel_url: string;
  uploads_playlist_id: string | null;
  target_channel_id: string | null;
  mention_role_id: string | null;
  custom_template: string | null;
  notify_live: number;
  notify_videos: number;
  exclude_shorts: number;
  edit_on_offline: number;
  paused: number;
  last_live_id: string | null;
  last_video_id: string | null;
  last_alert_channel_id: string | null;
  last_alert_message_id: string | null;
  last_checked_at: number | null;
  created_at: number;
}

function mapRow(row: StreamRow): StreamSource {
  return {
    id: row.id,
    guildId: row.guild_id,
    platform: row.platform,
    externalId: row.external_id,
    handle: row.handle,
    displayName: row.display_name,
    channelUrl: row.channel_url,
    uploadsPlaylistId: row.uploads_playlist_id,
    targetChannelId: row.target_channel_id,
    mentionRoleId: row.mention_role_id,
    customTemplate: row.custom_template,
    notifyLive: row.notify_live === 1,
    notifyVideos: row.notify_videos === 1,
    excludeShorts: row.exclude_shorts === 1,
    editOnOffline: row.edit_on_offline !== 0,
    paused: row.paused === 1,
    lastLiveId: row.last_live_id,
    lastVideoId: row.last_video_id,
    lastAlertChannelId: row.last_alert_channel_id ?? null,
    lastAlertMessageId: row.last_alert_message_id ?? null,
    lastCheckedAt: row.last_checked_at,
    createdAt: row.created_at,
  };
}

export async function listStreamSources(
  db: D1Database,
  guildId: string,
): Promise<StreamSource[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM stream_sources WHERE guild_id = ? ORDER BY created_at DESC",
    )
    .bind(guildId)
    .all<StreamRow>();
  return (results ?? []).map(mapRow);
}

export async function listActiveStreamSources(
  db: D1Database,
): Promise<StreamSource[]> {
  const { results } = await db
    .prepare("SELECT * FROM stream_sources WHERE paused = 0 ORDER BY guild_id, created_at")
    .all<StreamRow>();
  return (results ?? []).map(mapRow);
}

export async function getStreamSource(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<StreamSource | null> {
  const row = await db
    .prepare("SELECT * FROM stream_sources WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .first<StreamRow>();
  return row ? mapRow(row) : null;
}

export interface CreateStreamSourceInput {
  guildId: string;
  platform: StreamPlatform;
  externalId: string;
  handle: string;
  displayName: string;
  channelUrl: string;
  uploadsPlaylistId?: string | null;
  targetChannelId?: string | null;
  mentionRoleId?: string | null;
  customTemplate?: string | null;
  notifyLive: boolean;
  notifyVideos: boolean;
  excludeShorts?: boolean;
  editOnOffline?: boolean;
  lastLiveId?: string | null;
  lastVideoId?: string | null;
}

export async function createStreamSource(
  db: D1Database,
  input: CreateStreamSourceInput,
): Promise<StreamSource> {
  const countRow = await db
    .prepare("SELECT COUNT(*) AS c FROM stream_sources WHERE guild_id = ?")
    .bind(input.guildId)
    .first<{ c: number }>();
  if ((countRow?.c ?? 0) >= MAX_STREAM_SOURCES_PER_GUILD) {
    throw new Error(`Maximum of ${MAX_STREAM_SOURCES_PER_GUILD} stream sources reached for this server.`);
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO stream_sources (
         id, guild_id, platform, external_id, handle, display_name, channel_url,
         uploads_playlist_id, target_channel_id, mention_role_id, custom_template,
         notify_live, notify_videos, exclude_shorts, edit_on_offline,
         paused, last_live_id, last_video_id, last_checked_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.guildId,
      input.platform,
      input.externalId,
      input.handle,
      input.displayName,
      input.channelUrl,
      input.uploadsPlaylistId ?? null,
      input.targetChannelId ?? null,
      input.mentionRoleId ?? null,
      input.customTemplate ?? null,
      input.notifyLive ? 1 : 0,
      input.notifyVideos ? 1 : 0,
      input.excludeShorts ? 1 : 0,
      input.editOnOffline === false ? 0 : 1,
      input.lastLiveId ?? null,
      input.lastVideoId ?? null,
      now,
      now,
    )
    .run();

  const created = await getStreamSource(db, input.guildId, id);
  if (!created) throw new Error("Failed to load created stream source.");
  return created;
}

export async function updateStreamSource(
  db: D1Database,
  guildId: string,
  id: string,
  patch: {
    targetChannelId?: string | null;
    mentionRoleId?: string | null;
    customTemplate?: string | null;
    notifyLive?: boolean;
    notifyVideos?: boolean;
    excludeShorts?: boolean;
    editOnOffline?: boolean;
    paused?: boolean;
  },
): Promise<StreamSource | null> {
  const existing = await getStreamSource(db, guildId, id);
  if (!existing) return null;

  await db
    .prepare(
      `UPDATE stream_sources SET
         target_channel_id = ?,
         mention_role_id = ?,
         custom_template = ?,
         notify_live = ?,
         notify_videos = ?,
         exclude_shorts = ?,
         edit_on_offline = ?,
         paused = ?
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(
      patch.targetChannelId !== undefined ? patch.targetChannelId : existing.targetChannelId,
      patch.mentionRoleId !== undefined ? patch.mentionRoleId : existing.mentionRoleId,
      patch.customTemplate !== undefined ? patch.customTemplate : existing.customTemplate,
      (patch.notifyLive ?? existing.notifyLive) ? 1 : 0,
      (patch.notifyVideos ?? existing.notifyVideos) ? 1 : 0,
      (patch.excludeShorts ?? existing.excludeShorts) ? 1 : 0,
      (patch.editOnOffline ?? existing.editOnOffline) ? 1 : 0,
      (patch.paused ?? existing.paused) ? 1 : 0,
      guildId,
      id,
    )
    .run();

  return getStreamSource(db, guildId, id);
}

export async function updateStreamPollState(
  db: D1Database,
  id: string,
  state: {
    lastLiveId: string | null;
    lastVideoId: string | null;
    lastAlertChannelId?: string | null;
    lastAlertMessageId?: string | null;
    lastCheckedAt: number;
  },
): Promise<void> {
  await db
    .prepare(
      `UPDATE stream_sources
       SET last_live_id = ?,
           last_video_id = ?,
           last_alert_channel_id = ?,
           last_alert_message_id = ?,
           last_checked_at = ?
       WHERE id = ?`,
    )
    .bind(
      state.lastLiveId,
      state.lastVideoId,
      state.lastAlertChannelId ?? null,
      state.lastAlertMessageId ?? null,
      state.lastCheckedAt,
      id,
    )
    .run();
}

export async function deleteStreamSource(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM stream_sources WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}
