import { MAX_FAQS_PER_GUILD } from "../../shared/discord-constants";
import type { FaqItem } from "../../shared/types";

interface FaqRow {
  id: string;
  guild_id: string;
  slug: string;
  question: string;
  answer: string;
  category: string;
  updated_at: number;
}

function mapRow(row: FaqRow): FaqItem {
  return {
    id: row.id,
    guildId: row.guild_id,
    slug: row.slug,
    question: row.question,
    answer: row.answer,
    category: row.category,
    updatedAt: row.updated_at,
  };
}

export function slugifyFaq(question: string): string {
  const slug = question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || `faq-${crypto.randomUUID().slice(0, 8)}`;
}

export async function listFaqs(
  db: D1Database,
  guildId: string,
): Promise<FaqItem[]> {
  const { results } = await db
    .prepare("SELECT * FROM faqs WHERE guild_id = ? ORDER BY category ASC, question ASC")
    .bind(guildId)
    .all<FaqRow>();
  return (results ?? []).map(mapRow);
}

export async function searchFaqs(
  db: D1Database,
  guildId: string,
  query: string,
  limit = 25,
): Promise<FaqItem[]> {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    const { results } = await db
      .prepare("SELECT * FROM faqs WHERE guild_id = ? ORDER BY category ASC, question ASC LIMIT ?")
      .bind(guildId, limit)
      .all<FaqRow>();
    return (results ?? []).map(mapRow);
  }
  const pattern = `%${trimmed}%`;
  const { results } = await db
    .prepare(
      `SELECT * FROM faqs
       WHERE guild_id = ? AND (LOWER(question) LIKE ? OR LOWER(answer) LIKE ? OR LOWER(category) LIKE ? OR LOWER(slug) LIKE ?)
       ORDER BY question ASC LIMIT ?`,
    )
    .bind(guildId, pattern, pattern, pattern, pattern, limit)
    .all<FaqRow>();
  return (results ?? []).map(mapRow);
}

export async function getFaqById(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<FaqItem | null> {
  const row = await db
    .prepare("SELECT * FROM faqs WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .first<FaqRow>();
  return row ? mapRow(row) : null;
}

export async function getFaqBySlug(
  db: D1Database,
  guildId: string,
  slug: string,
): Promise<FaqItem | null> {
  const row = await db
    .prepare("SELECT * FROM faqs WHERE guild_id = ? AND slug = ?")
    .bind(guildId, slug)
    .first<FaqRow>();
  return row ? mapRow(row) : null;
}

export async function createFaq(
  db: D1Database,
  input: {
    guildId: string;
    question: string;
    answer: string;
    category: string;
    slug?: string;
  },
): Promise<FaqItem> {
  const countRow = await db
    .prepare("SELECT COUNT(*) AS c FROM faqs WHERE guild_id = ?")
    .bind(input.guildId)
    .first<{ c: number }>();
  if ((countRow?.c ?? 0) >= MAX_FAQS_PER_GUILD) {
    throw new Error(`Maximum of ${MAX_FAQS_PER_GUILD} FAQs reached for this server.`);
  }

  const id = crypto.randomUUID();
  const slug = input.slug?.trim() || slugifyFaq(input.question);
  const updatedAt = Date.now();
  await db
    .prepare(
      `INSERT INTO faqs (id, guild_id, slug, question, answer, category, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, input.guildId, slug, input.question, input.answer, input.category, updatedAt)
    .run();

  return {
    id,
    guildId: input.guildId,
    slug,
    question: input.question,
    answer: input.answer,
    category: input.category,
    updatedAt,
  };
}

export async function updateFaq(
  db: D1Database,
  guildId: string,
  id: string,
  input: {
    question: string;
    answer: string;
    category: string;
    slug?: string;
  },
): Promise<FaqItem | null> {
  const existing = await getFaqById(db, guildId, id);
  if (!existing) return null;
  const slug = input.slug?.trim() || existing.slug;
  const updatedAt = Date.now();
  await db
    .prepare(
      `UPDATE faqs SET slug = ?, question = ?, answer = ?, category = ?, updated_at = ?
       WHERE guild_id = ? AND id = ?`,
    )
    .bind(slug, input.question, input.answer, input.category, updatedAt, guildId, id)
    .run();
  return getFaqById(db, guildId, id);
}

export async function deleteFaq(
  db: D1Database,
  guildId: string,
  id: string,
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM faqs WHERE guild_id = ? AND id = ?")
    .bind(guildId, id)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}
