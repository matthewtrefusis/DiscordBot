import type { Ticket, TicketStatus } from "../../shared/types";

interface TicketRow {
  id: string;
  guild_id: string;
  channel_id: string;
  opener_id: string;
  opener_tag: string;
  claimed_by_id: string | null;
  claimed_by_tag: string | null;
  subject: string;
  status: TicketStatus;
  created_at: number;
  closed_at: number | null;
}

function mapRow(row: TicketRow): Ticket {
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    openerId: row.opener_id,
    openerTag: row.opener_tag,
    claimedById: row.claimed_by_id,
    claimedByTag: row.claimed_by_tag,
    subject: row.subject,
    status: row.status,
    createdAt: row.created_at,
    closedAt: row.closed_at,
  };
}

export async function listTickets(
  db: D1Database,
  guildId: string,
  status?: TicketStatus,
): Promise<Ticket[]> {
  const stmt = status
    ? db
        .prepare(
          "SELECT * FROM tickets WHERE guild_id = ? AND status = ? ORDER BY created_at DESC LIMIT 100",
        )
        .bind(guildId, status)
    : db
        .prepare(
          "SELECT * FROM tickets WHERE guild_id = ? ORDER BY created_at DESC LIMIT 100",
        )
        .bind(guildId);
  const { results } = await stmt.all<TicketRow>();
  return (results ?? []).map(mapRow);
}

export async function getTicketById(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<Ticket | null> {
  const row = await db
    .prepare("SELECT * FROM tickets WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .first<TicketRow>();
  return row ? mapRow(row) : null;
}

export async function getTicketByChannel(
  db: D1Database,
  channelId: string,
): Promise<Ticket | null> {
  const row = await db
    .prepare("SELECT * FROM tickets WHERE channel_id = ?")
    .bind(channelId)
    .first<TicketRow>();
  return row ? mapRow(row) : null;
}

export async function findOpenTicketForUser(
  db: D1Database,
  guildId: string,
  openerId: string,
): Promise<Ticket | null> {
  const row = await db
    .prepare(
      "SELECT * FROM tickets WHERE guild_id = ? AND opener_id = ? AND status IN ('open', 'claimed') LIMIT 1",
    )
    .bind(guildId, openerId)
    .first<TicketRow>();
  return row ? mapRow(row) : null;
}

export async function createTicket(
  db: D1Database,
  input: {
    guildId: string;
    channelId: string;
    openerId: string;
    openerTag: string;
    subject: string;
  },
): Promise<Ticket> {
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  await db
    .prepare(
      `INSERT INTO tickets (id, guild_id, channel_id, opener_id, opener_tag, subject, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
    )
    .bind(
      id,
      input.guildId,
      input.channelId,
      input.openerId,
      input.openerTag,
      input.subject,
      createdAt,
    )
    .run();

  return {
    id,
    guildId: input.guildId,
    channelId: input.channelId,
    openerId: input.openerId,
    openerTag: input.openerTag,
    claimedById: null,
    claimedByTag: null,
    subject: input.subject,
    status: "open",
    createdAt,
    closedAt: null,
  };
}

export async function claimTicket(
  db: D1Database,
  guildId: string,
  id: string,
  staffId: string,
  staffTag: string,
): Promise<Ticket | null> {
  await db
    .prepare(
      `UPDATE tickets
       SET status = 'claimed', claimed_by_id = ?, claimed_by_tag = ?
       WHERE guild_id = ? AND id = ? AND status = 'open'`,
    )
    .bind(staffId, staffTag, guildId, id)
    .run();
  return getTicketById(db, guildId, id);
}

export async function closeTicket(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<Ticket | null> {
  const closedAt = Date.now();
  await db
    .prepare(
      `UPDATE tickets
       SET status = 'closed', closed_at = ?
       WHERE guild_id = ? AND id = ? AND status != 'closed'`,
    )
    .bind(closedAt, guildId, id)
    .run();
  return getTicketById(db, guildId, id);
}

export async function deleteTicket(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<boolean> {
  const result = await db
    .prepare("DELETE FROM tickets WHERE guild_id = ? AND id = ? AND status = 'closed'")
    .bind(guildId, id)
    .run();
  return (result.meta?.changes ?? 0) > 0;
}
