-- v2.1 enhancements: 6 compact columns, zero new tables, zero KV usage.
ALTER TABLE guild_configs ADD COLUMN mod_dm_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE guild_configs ADD COLUMN mod_appeal_url TEXT;

ALTER TABLE stream_sources ADD COLUMN exclude_shorts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stream_sources ADD COLUMN edit_on_offline INTEGER NOT NULL DEFAULT 1;
ALTER TABLE stream_sources ADD COLUMN last_alert_channel_id TEXT;
ALTER TABLE stream_sources ADD COLUMN last_alert_message_id TEXT;
