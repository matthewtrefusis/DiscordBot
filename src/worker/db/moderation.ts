import { MAX_MOD_CASES_PER_GUILD } from "../../shared/discord-constants";
import type { ModerationAction, ModerationCase } from "../../shared/types";

interface CaseRow {
  id: string;
  case_number: number;
  guild_id: string;
  action: ModerationAction;
  target_id: string;
  target_tag: string | null;
  moderator_id: string;
  moderator_tag: string | null;
  reason: string;
  duration_minutes: number | null;
  created_at: number;
}

function mapRow(row: CaseRow): ModerationCase {
  return {
    id: row.id,
    caseNumber: row.case_number,
    guildId: row.guild_id,
    action: row.action,
    targetId: row.target_id,
    targetTag: row.target_tag,
    moderatorId: row.moderator_id,
    moderatorTag: row.moderator_tag,
    reason: row.reason,
    durationMinutes: row.duration_minutes,
    createdAt: row.created_at,
  };
}

export async function listModerationCases(
  db: D1Database,
  guildId: string,
  filters?: { action?: ModerationAction; targetId?: string },
): Promise<ModerationCase[]> {
  const conditions = ["guild_id = ?"];
  const params: (string | number)[] = [guildId];
  if (filters?.action) {
    conditions.push("action = ?");
    params.push(filters.action);
  }
  if (filters?.targetId) {
    conditions.push("target_id = ?");
    params.push(filters.targetId);
  }
  const { results } = await db
    .prepare(
      `SELECT * FROM moderation_cases WHERE ${conditions.join(" AND ")} ORDER BY case_number DESC LIMIT 100`,
    )
    .bind(...params)
    .all<CaseRow>();
  return (results ?? []).map(mapRow);
}

export async function listCasesForUser(
  db: D1Database,
  guildId: string,
  targetId: string,
  limit = 10,
): Promise<ModerationCase[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM moderation_cases WHERE guild_id = ? AND target_id = ? ORDER BY case_number DESC LIMIT ?",
    )
    .bind(guildId, targetId, limit)
    .all<CaseRow>();
  return (results ?? []).map(mapRow);
}

export async function createModerationCase(
  db: D1Database,
  input: {
    guildId: string;
    action: ModerationAction;
    targetId: string;
    targetTag?: string | null;
    moderatorId: string;
    moderatorTag?: string | null;
    reason?: string;
    durationMinutes?: number | null;
  },
): Promise<ModerationCase> {
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  const reason = (input.reason ?? "").trim().slice(0, 400);

  let caseNumber = 1;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const maxRow = await db
      .prepare("SELECT COALESCE(MAX(case_number), 0) AS max_num FROM moderation_cases WHERE guild_id = ?")
      .bind(input.guildId)
      .first<{ max_num: number }>();
    caseNumber = (maxRow?.max_num ?? 0) + 1;
    try {
      await db
        .prepare(
          `INSERT INTO moderation_cases (
             id, case_number, guild_id, action, target_id, target_tag,
             moderator_id, moderator_tag, reason, duration_minutes, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          caseNumber,
          input.guildId,
          input.action,
          input.targetId,
          input.targetTag ?? null,
          input.moderatorId,
          input.moderatorTag ?? null,
          reason,
          input.durationMinutes ?? null,
          createdAt,
        )
        .run();
      break;
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }

  // Enforce rolling 100-case window per guild immediately on write
  await db
    .prepare(
      `DELETE FROM moderation_cases
       WHERE guild_id = ? AND id NOT IN (
         SELECT id FROM moderation_cases
         WHERE guild_id = ?
         ORDER BY case_number DESC
         LIMIT ?
       )`,
    )
    .bind(input.guildId, input.guildId, MAX_MOD_CASES_PER_GUILD)
    .run();

  return {
    id,
    caseNumber,
    guildId: input.guildId,
    action: input.action,
    targetId: input.targetId,
    targetTag: input.targetTag ?? null,
    moderatorId: input.moderatorId,
    moderatorTag: input.moderatorTag ?? null,
    reason,
    durationMinutes: input.durationMinutes ?? null,
    createdAt,
  };
}

export async function deleteModerationCase(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM moderation_cases WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}
