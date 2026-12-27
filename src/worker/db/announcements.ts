import { MAX_PENDING_ANNOUNCEMENTS_PER_GUILD } from "../../shared/discord-constants";
import type {
  AnnouncementStatus,
  EmbedDraft,
  ScheduledAnnouncement,
} from "../../shared/types";

interface AnnouncementRow {
  id: string;
  guild_id: string;
  channel_id: string;
  title: string;
  content: string;
  embed_json: string;
  scheduled_for: number;
  status: AnnouncementStatus;
  error_message: string | null;
  created_by: string;
  created_at: number;
}

function mapRow(row: AnnouncementRow): ScheduledAnnouncement {
  let embed: EmbedDraft = {};
  try {
    embed = JSON.parse(row.embed_json) as EmbedDraft;
  } catch {
    embed = {};
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    title: row.title,
    content: row.content,
    embed,
    scheduledFor: row.scheduled_for,
    status: row.status,
    errorMessage: row.error_message,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export async function listScheduledAnnouncements(
  db: D1Database,
  guildId: string,
): Promise<ScheduledAnnouncement[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM scheduled_announcements WHERE guild_id = ? ORDER BY scheduled_for ASC",
    )
    .bind(guildId)
    .all<AnnouncementRow>();
  return (results ?? []).map(mapRow);
}

export async function listDueAnnouncements(
  db: D1Database,
  now: number,
): Promise<ScheduledAnnouncement[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM scheduled_announcements WHERE status = 'pending' AND scheduled_for <= ? ORDER BY scheduled_for ASC LIMIT 25",
    )
    .bind(now)
    .all<AnnouncementRow>();
  return (results ?? []).map(mapRow);
}

export async function createScheduledAnnouncement(
  db: D1Database,
  input: {
    guildId: string;
    channelId: string;
    title: string;
    content: string;
    embed: EmbedDraft;
    scheduledFor: number;
    createdBy: string;
  },
): Promise<ScheduledAnnouncement> {
  const countRow = await db
    .prepare(
      "SELECT COUNT(*) AS c FROM scheduled_announcements WHERE guild_id = ? AND status = 'pending'",
    )
    .bind(input.guildId)
    .first<{ c: number }>();
  if ((countRow?.c ?? 0) >= MAX_PENDING_ANNOUNCEMENTS_PER_GUILD) {
    throw new Error(
      `Maximum of ${MAX_PENDING_ANNOUNCEMENTS_PER_GUILD} pending scheduled posts reached.`,
    );
  }

  const id = crypto.randomUUID();
  const createdAt = Date.now();
  await db
    .prepare(
      `INSERT INTO scheduled_announcements (
         id, guild_id, channel_id, title, content, embed_json,
         scheduled_for, status, created_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
    .bind(
      id,
      input.guildId,
      input.channelId,
      input.title,
      input.content,
      JSON.stringify(input.embed),
      input.scheduledFor,
      input.createdBy,
      createdAt,
    )
    .run();

  return {
    id,
    guildId: input.guildId,
    channelId: input.channelId,
    title: input.title,
    content: input.content,
    embed: input.embed,
    scheduledFor: input.scheduledFor,
    status: "pending",
    errorMessage: null,
    createdBy: input.createdBy,
    createdAt,
  };
}

export async function markAnnouncementFailed(
  db: D1Database,
  id: string,
  errorMessage: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE scheduled_announcements SET status = 'failed', error_message = ? WHERE id = ?",
    )
    .bind(errorMessage.slice(0, 500), id)
    .run();
}

export async function deleteScheduledAnnouncement(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM scheduled_announcements WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function deleteAnnouncementById(
  db: D1Database,
  id: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM scheduled_announcements WHERE id = ?")
    .bind(id)
    .run();
}
