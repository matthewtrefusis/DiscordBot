-- Ultra-lean v2 relational schema (keeps 0001_scheduled_items.sql intact for remote migration history)
-- Zero KV storage; Discord channels act as permanent archives for transcripts, logs, and alerts.
DROP TABLE IF EXISTS scheduled_items;

-- Single-row key/value cache (e.g., Twitch app access token ~100 bytes)
CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER
);

CREATE TABLE IF NOT EXISTS guild_configs (
  guild_id TEXT PRIMARY KEY,
  mod_log_channel_id TEXT,
  reports_channel_id TEXT,
  ticket_category_id TEXT,
  ticket_staff_role_id TEXT,
  ticket_log_channel_id TEXT,
  stream_default_channel_id TEXT,
  stream_default_role_id TEXT,
  stream_default_template TEXT,
  modules_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

-- Max 10 sources per guild
CREATE TABLE IF NOT EXISTS stream_sources (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('youtube', 'twitch')),
  external_id TEXT NOT NULL,
  handle TEXT NOT NULL,
  display_name TEXT NOT NULL,
  channel_url TEXT NOT NULL,
  uploads_playlist_id TEXT,
  target_channel_id TEXT,
  mention_role_id TEXT,
  custom_template TEXT,
  notify_live INTEGER NOT NULL DEFAULT 1,
  notify_videos INTEGER NOT NULL DEFAULT 1,
  paused INTEGER NOT NULL DEFAULT 0,
  last_live_id TEXT,
  last_video_id TEXT,
  last_checked_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (guild_id, platform, external_id)
);

CREATE INDEX IF NOT EXISTS stream_sources_guild_idx
  ON stream_sources (guild_id);

CREATE INDEX IF NOT EXISTS stream_sources_poll_idx
  ON stream_sources (paused, platform);

-- No transcript column: transcripts upload directly to Discord as .md attachments.
-- Closed rows auto-pruned after 7 days.
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL UNIQUE,
  opener_id TEXT NOT NULL,
  opener_tag TEXT NOT NULL,
  claimed_by_id TEXT,
  claimed_by_tag TEXT,
  subject TEXT NOT NULL DEFAULT 'Support Request',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'closed')),
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);

CREATE INDEX IF NOT EXISTS tickets_guild_status_idx
  ON tickets (guild_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS tickets_guild_opener_status_idx
  ON tickets (guild_id, opener_id, status);

CREATE INDEX IF NOT EXISTS tickets_prune_idx
  ON tickets (status, closed_at);

-- Active triage queue (max 100/guild); resolved/dismissed auto-pruned after 14 days.
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  reporter_id TEXT NOT NULL,
  reporter_tag TEXT NOT NULL,
  target_user_id TEXT,
  target_user_tag TEXT,
  message_link TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  moderator_id TEXT,
  moderator_note TEXT,
  alert_channel_id TEXT,
  alert_message_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS reports_guild_status_idx
  ON reports (guild_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS reports_prune_idx
  ON reports (status, updated_at);

-- Compact rolling window (max 100/guild, auto-pruned after 30 days).
CREATE TABLE IF NOT EXISTS moderation_cases (
  id TEXT PRIMARY KEY,
  case_number INTEGER NOT NULL,
  guild_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban', 'purge')),
  target_id TEXT NOT NULL,
  target_tag TEXT,
  moderator_id TEXT NOT NULL,
  moderator_tag TEXT,
  reason TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (guild_id, case_number)
);

CREATE INDEX IF NOT EXISTS moderation_cases_guild_created_idx
  ON moderation_cases (guild_id, created_at DESC);

CREATE INDEX IF NOT EXISTS moderation_cases_guild_target_idx
  ON moderation_cases (guild_id, target_id);

CREATE INDEX IF NOT EXISTS moderation_cases_prune_idx
  ON moderation_cases (created_at);

-- Ephemeral pending queue ONLY (max 25 pending/guild). Deleted immediately on send or cancel; failed pruned after 3 days.
CREATE TABLE IF NOT EXISTS scheduled_announcements (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  embed_json TEXT NOT NULL,
  scheduled_for INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'failed')),
  error_message TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS scheduled_announcements_due_idx
  ON scheduled_announcements (status, scheduled_for);

CREATE INDEX IF NOT EXISTS scheduled_announcements_guild_idx
  ON scheduled_announcements (guild_id, scheduled_for ASC);

-- Max 10 role panels per guild
CREATE TABLE IF NOT EXISTS role_panels (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  color INTEGER NOT NULL DEFAULT 6514417,
  roles_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS role_panels_guild_idx
  ON role_panels (guild_id);

-- Max 50 FAQs per guild
CREATE TABLE IF NOT EXISTS faqs (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  updated_at INTEGER NOT NULL,
  UNIQUE (guild_id, slug)
);

CREATE INDEX IF NOT EXISTS faqs_guild_category_idx
  ON faqs (guild_id, category);

-- Max 25 custom commands per guild
CREATE TABLE IF NOT EXISTS custom_commands (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  response_type TEXT NOT NULL DEFAULT 'text' CHECK (response_type IN ('text', 'embed')),
  response_content TEXT NOT NULL DEFAULT '',
  embed_json TEXT,
  ephemeral INTEGER NOT NULL DEFAULT 0,
  discord_command_id TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE (guild_id, name)
);

CREATE INDEX IF NOT EXISTS custom_commands_guild_idx
  ON custom_commands (guild_id);
