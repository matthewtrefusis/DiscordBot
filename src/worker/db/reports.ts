import { MAX_REPORTS_PER_GUILD } from "../../shared/discord-constants";
import type { Report, ReportStatus } from "../../shared/types";

interface ReportRow {
  id: string;
  guild_id: string;
  reporter_id: string;
  reporter_tag: string;
  target_user_id: string | null;
  target_user_tag: string | null;
  message_link: string | null;
  reason: string;
  status: ReportStatus;
  moderator_id: string | null;
  moderator_note: string | null;
  alert_channel_id: string | null;
  alert_message_id: string | null;
  created_at: number;
  updated_at: number;
}

function mapRow(row: ReportRow): Report {
  return {
    id: row.id,
    guildId: row.guild_id,
    reporterId: row.reporter_id,
    reporterTag: row.reporter_tag,
    targetUserId: row.target_user_id,
    targetUserTag: row.target_user_tag,
    messageLink: row.message_link,
    reason: row.reason,
    status: row.status,
    moderatorId: row.moderator_id,
    moderatorNote: row.moderator_note,
    alertChannelId: row.alert_channel_id,
    alertMessageId: row.alert_message_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listReports(
  db: D1Database,
  guildId: string,
  status?: ReportStatus,
): Promise<Report[]> {
  const stmt = status
    ? db
        .prepare(
          "SELECT * FROM reports WHERE guild_id = ? AND status = ? ORDER BY created_at DESC LIMIT 100",
        )
        .bind(guildId, status)
    : db
        .prepare(
          "SELECT * FROM reports WHERE guild_id = ? ORDER BY created_at DESC LIMIT 100",
        )
        .bind(guildId);
  const { results } = await stmt.all<ReportRow>();
  return (results ?? []).map(mapRow);
}

export async function getReport(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<Report | null> {
  const row = await db
    .prepare("SELECT * FROM reports WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .first<ReportRow>();
  return row ? mapRow(row) : null;
}

export async function createReport(
  db: D1Database,
  input: {
    guildId: string;
    reporterId: string;
    reporterTag: string;
    targetUserId?: string | null;
    targetUserTag?: string | null;
    messageLink?: string | null;
    reason: string;
  },
): Promise<Report> {
  const id = crypto.randomUUID();
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO reports (
         id, guild_id, reporter_id, reporter_tag,
         target_user_id, target_user_tag, message_link,
         reason, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    )
    .bind(
      id,
      input.guildId,
      input.reporterId,
      input.reporterTag,
      input.targetUserId ?? null,
      input.targetUserTag ?? null,
      input.messageLink ?? null,
      input.reason,
      now,
      now,
    )
    .run();

  // Keep per-guild reports bounded at MAX_REPORTS_PER_GUILD by pruning oldest closed rows first
  const countRow = await db
    .prepare("SELECT COUNT(*) AS c FROM reports WHERE guild_id = ?")
    .bind(input.guildId)
    .first<{ c: number }>();
  const overflow = (countRow?.c ?? 0) - MAX_REPORTS_PER_GUILD;
  if (overflow > 0) {
    await db
      .prepare(
        `DELETE FROM reports WHERE id IN (
           SELECT id FROM reports
           WHERE guild_id = ?
           ORDER BY CASE WHEN status IN ('resolved', 'dismissed') THEN 0 ELSE 1 END, updated_at ASC
           LIMIT ?
         )`,
      )
      .bind(input.guildId, overflow)
      .run();
  }

  return {
    id,
    guildId: input.guildId,
    reporterId: input.reporterId,
    reporterTag: input.reporterTag,
    targetUserId: input.targetUserId ?? null,
    targetUserTag: input.targetUserTag ?? null,
    messageLink: input.messageLink ?? null,
    reason: input.reason,
    status: "open",
    moderatorId: null,
    moderatorNote: null,
    alertChannelId: null,
    alertMessageId: null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateReportStatus(
  db: D1Database,
  guildId: string,
  id: string,
  patch: {
    status: ReportStatus;
    moderatorId?: string | null;
    moderatorNote?: string | null;
  },
): Promise<Report | null> {
  const existing = await getReport(db, guildId, id);
  if (!existing) return null;
  const now = Date.now();
  await db
    .prepare(
      `UPDATE reports
       SET status = ?, moderator_id = ?, moderator_note = ?, updated_at = ?
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(
      patch.status,
      patch.moderatorId !== undefined ? patch.moderatorId : existing.moderatorId,
      patch.moderatorNote !== undefined ? patch.moderatorNote : existing.moderatorNote,
      now,
      guildId,
      id,
    )
    .run();
  return getReport(db, guildId, id);
}

export async function updateReportAlertMessage(
  db: D1Database,
  guildId: string,
  id: string,
  channelId: string,
  messageId: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE reports SET alert_channel_id = ?, alert_message_id = ? WHERE guild_id = ? AND id = ?",
    )
    .bind(channelId, messageId, guildId, id)
    .run();
}
