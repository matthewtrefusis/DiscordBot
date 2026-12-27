import { MAX_ROLE_PANELS_PER_GUILD } from "../../shared/discord-constants";
import type { RolePanel, RolePanelItem } from "../../shared/types";

interface RolePanelRow {
  id: string;
  guild_id: string;
  channel_id: string;
  message_id: string | null;
  title: string;
  description: string;
  color: number;
  roles_json: string;
  created_at: number;
  updated_at: number;
}

function mapRow(row: RolePanelRow): RolePanel {
  let roles: RolePanelItem[] = [];
  try {
    roles = JSON.parse(row.roles_json) as RolePanelItem[];
  } catch {
    roles = [];
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    messageId: row.message_id,
    title: row.title,
    description: row.description,
    color: row.color,
    roles,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listRolePanels(
  db: D1Database,
  guildId: string,
): Promise<RolePanel[]> {
  const { results } = await db
    .prepare("SELECT * FROM role_panels WHERE guild_id = ? ORDER BY created_at DESC")
    .bind(guildId)
    .all<RolePanelRow>();
  return (results ?? []).map(mapRow);
}

export async function getRolePanel(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<RolePanel | null> {
  const row = await db
    .prepare("SELECT * FROM role_panels WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .first<RolePanelRow>();
  return row ? mapRow(row) : null;
}

export async function createRolePanel(
  db: D1Database,
  input: {
    guildId: string;
    channelId: string;
    title: string;
    description: string;
    color: number;
    roles: RolePanelItem[];
  },
): Promise<RolePanel> {
  const countRow = await db
    .prepare("SELECT COUNT(*) AS c FROM role_panels WHERE guild_id = ?")
    .bind(input.guildId)
    .first<{ c: number }>();
  if ((countRow?.c ?? 0) >= MAX_ROLE_PANELS_PER_GUILD) {
    throw new Error(`Maximum of ${MAX_ROLE_PANELS_PER_GUILD} role panels reached for this server.`);
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO role_panels (
         id, guild_id, channel_id, title, description, color, roles_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.guildId,
      input.channelId,
      input.title,
      input.description,
      input.color,
      JSON.stringify(input.roles),
      now,
      now,
    )
    .run();

  return {
    id,
    guildId: input.guildId,
    channelId: input.channelId,
    messageId: null,
    title: input.title,
    description: input.description,
    color: input.color,
    roles: input.roles,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateRolePanel(
  db: D1Database,
  guildId: string,
  id: string,
  input: {
    channelId: string;
    title: string;
    description: string;
    color: number;
    roles: RolePanelItem[];
  },
): Promise<RolePanel | null> {
  const existing = await getRolePanel(db, guildId, id);
  if (!existing) return null;

  const updatedAt = Date.now();
  const resetMessageId = existing.channelId !== input.channelId;
  await db
    .prepare(
      `UPDATE role_panels
       SET channel_id = ?, title = ?, description = ?, color = ?, roles_json = ?,
           message_id = ?, updated_at = ?
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(
      input.channelId,
      input.title,
      input.description,
      input.color,
      JSON.stringify(input.roles),
      resetMessageId ? null : existing.messageId,
      updatedAt,
      guildId,
      id,
    )
    .run();
  return getRolePanel(db, guildId, id);
}

export async function setRolePanelMessage(
  db: D1Database,
  guildId: string,
  id: string,
  messageId: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE role_panels SET message_id = ?, updated_at = ? WHERE guild_id = ? AND id = ?",
    )
    .bind(messageId, Date.now(), guildId, id)
    .run();
}

export async function deleteRolePanel(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM role_panels WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}
