-- Hybrid OCI Always Free Gateway Companion config (1 column, 0 new tables, 0 KV).
ALTER TABLE guild_configs ADD COLUMN companion_json TEXT NOT NULL DEFAULT '{}';
