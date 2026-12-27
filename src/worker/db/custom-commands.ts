import { MAX_CUSTOM_COMMANDS_PER_GUILD } from "../../shared/discord-constants";
import type { CustomCommand, EmbedDraft } from "../../shared/types";

interface CustomCommandRow {
  id: string;
  guild_id: string;
  name: string;
  description: string;
  response_type: "text" | "embed";
  response_content: string;
  embed_json: string | null;
  ephemeral: number;
  discord_command_id: string | null;
  updated_at: number;
}

function mapRow(row: CustomCommandRow): CustomCommand {
  let embed: EmbedDraft | null = null;
  if (row.embed_json) {
    try {
      embed = JSON.parse(row.embed_json) as EmbedDraft;
    } catch {
      embed = null;
    }
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    description: row.description,
    responseType: row.response_type,
    responseContent: row.response_content,
    embed,
    ephemeral: row.ephemeral === 1,
    discordCommandId: row.discord_command_id,
    updatedAt: row.updated_at,
  };
}

export async function listCustomCommands(
  db: D1Database,
  guildId: string,
): Promise<CustomCommand[]> {
  const { results } = await db
    .prepare("SELECT * FROM custom_commands WHERE guild_id = ? ORDER BY name ASC")
    .bind(guildId)
    .all<CustomCommandRow>();
  return (results ?? []).map(mapRow);
}

export async function getCustomCommandById(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<CustomCommand | null> {
  const row = await db
    .prepare("SELECT * FROM custom_commands WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .first<CustomCommandRow>();
  return row ? mapRow(row) : null;
}

export async function getCustomCommandByName(
  db: D1Database,
  guildId: string,
  name: string,
): Promise<CustomCommand | null> {
  const row = await db
    .prepare("SELECT * FROM custom_commands WHERE guild_id = ? AND name = ?")
    .bind(guildId, name.toLowerCase())
    .first<CustomCommandRow>();
  return row ? mapRow(row) : null;
}

export async function createCustomCommand(
  db: D1Database,
  input: {
    guildId: string;
    name: string;
    description: string;
    responseType: "text" | "embed";
    responseContent: string;
    embed: EmbedDraft | null;
    ephemeral: boolean;
    discordCommandId: string | null;
  },
): Promise<CustomCommand> {
  const countRow = await db
    .prepare("SELECT COUNT(*) AS c FROM custom_commands WHERE guild_id = ?")
    .bind(input.guildId)
    .first<{ c: number }>();
  if ((countRow?.c ?? 0) >= MAX_CUSTOM_COMMANDS_PER_GUILD) {
    throw new Error(
      `Maximum of ${MAX_CUSTOM_COMMANDS_PER_GUILD} custom commands reached for this server.`,
    );
  }

  const id = crypto.randomUUID();
  const updatedAt = Date.now();
  await db
    .prepare(
      `INSERT INTO custom_commands (
         id, guild_id, name, description, response_type, response_content,
         embed_json, ephemeral, discord_command_id, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.guildId,
      input.name.toLowerCase(),
      input.description,
      input.responseType,
      input.responseContent,
      input.embed ? JSON.stringify(input.embed) : null,
      input.ephemeral ? 1 : 0,
      input.discordCommandId,
      updatedAt,
    )
    .run();

  return {
    id,
    guildId: input.guildId,
    name: input.name.toLowerCase(),
    description: input.description,
    responseType: input.responseType,
    responseContent: input.responseContent,
    embed: input.embed,
    ephemeral: input.ephemeral,
    discordCommandId: input.discordCommandId,
    updatedAt,
  };
}

export async function updateCustomCommand(
  db: D1Database,
  guildId: string,
  id: string,
  input: {
    name: string;
    description: string;
    responseType: "text" | "embed";
    responseContent: string;
    embed: EmbedDraft | null;
    ephemeral: boolean;
    discordCommandId?: string | null;
  },
): Promise<CustomCommand | null> {
  const existing = await getCustomCommandById(db, guildId, id);
  if (!existing) return null;

  const updatedAt = Date.now();
  await db
    .prepare(
      `UPDATE custom_commands
       SET name = ?, description = ?, response_type = ?, response_content = ?,
           embed_json = ?, ephemeral = ?, discord_command_id = ?, updated_at = ?
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(
      input.name.toLowerCase(),
      input.description,
      input.responseType,
      input.responseContent,
      input.embed ? JSON.stringify(input.embed) : null,
      input.ephemeral ? 1 : 0,
      input.discordCommandId !== undefined
        ? input.discordCommandId
        : existing.discordCommandId,
      updatedAt,
      guildId,
      id,
    )
    .run();
  return getCustomCommandById(db, guildId, id);
}

export async function deleteCustomCommand(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM custom_commands WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}
