export async function getAppState(
  db: D1Database,
  key: string,
  now = Date.now(),
): Promise<string | null> {
  const row = await db
    .prepare("SELECT value, expires_at FROM app_state WHERE key = ?")
    .bind(key)
    .first<{ value: string; expires_at: number | null }>();
  if (!row) return null;
  if (row.expires_at !== null && row.expires_at <= now) {
    return null;
  }
  return row.value;
}

export async function setAppState(
  db: D1Database,
  key: string,
  value: string,
  expiresAt: number | null = null,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO app_state (key, value, expires_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         expires_at = excluded.expires_at`,
    )
    .bind(key, value, expiresAt)
    .run();
}
