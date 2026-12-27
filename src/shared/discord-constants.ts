export const DISCORD_PERMISSIONS = {
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MANAGE_ROLES: 1n << 28n,
  MODERATE_MEMBERS: 1n << 40n,
} as const;

export const BOT_INVITE_PERMISSIONS = (
  DISCORD_PERMISSIONS.KICK_MEMBERS |
  DISCORD_PERMISSIONS.BAN_MEMBERS |
  DISCORD_PERMISSIONS.MANAGE_CHANNELS |
  DISCORD_PERMISSIONS.VIEW_CHANNEL |
  DISCORD_PERMISSIONS.SEND_MESSAGES |
  DISCORD_PERMISSIONS.MANAGE_MESSAGES |
  DISCORD_PERMISSIONS.EMBED_LINKS |
  DISCORD_PERMISSIONS.ATTACH_FILES |
  DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY |
  DISCORD_PERMISSIONS.MANAGE_ROLES |
  DISCORD_PERMISSIONS.MODERATE_MEMBERS
).toString();

export const RESERVED_COMMAND_NAMES = new Set([
  "ping",
  "help",
  "stream",
  "ticket",
  "report",
  "mod",
  "faq",
  "poll",
]);

export const DEFAULT_STREAM_ALERT_TEMPLATE =
  "🔴 **{creator}** is live on {platform}!\n**{title}**\n{url}";

export const DEFAULT_STREAM_VIDEO_TEMPLATE =
  "🎬 **{creator}** posted a new {type} on {platform}!\n**{title}**\n{url}";

export const DEFAULT_MODULES = {
  streams: true,
  tickets: true,
  reports: true,
  moderation: true,
  embeds: true,
  rolePanels: true,
  faqs: true,
  customCommands: true,
  polls: true,
} as const;

export const MODULE_METADATA = [
  {
    key: "streams",
    label: "Stream & Video Alerts",
    description: "YouTube & Twitch live notifications, Shorts filter & offline edits.",
  },
  {
    key: "tickets",
    label: "Support Tickets",
    description: "Multi-category stateless panels, private channels & Discord .md transcripts.",
  },
  {
    key: "reports",
    label: "Member Reports",
    description: "Slash command & message context-menu reports triaged in Discord.",
  },
  {
    key: "moderation",
    label: "Moderation & Cases",
    description: "Warn, timeout, kick, ban, unban, purge, optional DMs & 30-day case log.",
  },
  {
    key: "embeds",
    label: "Embed Composer",
    description: "Rich embed builder with templates, instant send & auto-cleaned queue.",
  },
  {
    key: "rolePanels",
    label: "Role Panels",
    description: "Deploy interactive self-assignable role button panels.",
  },
  {
    key: "faqs",
    label: "Server FAQs",
    description: "Compact searchable knowledge base via /faq autocomplete.",
  },
  {
    key: "customCommands",
    label: "Custom Commands",
    description: "Native per-server slash commands with dynamic variables.",
  },
  {
    key: "polls",
    label: "Native Polls",
    description: "Create native Discord polls via /poll (0 bytes stored in Cloudflare).",
  },
] as const;

export const EMBED_COLOR_PRESETS = [
  { name: "Indigo", hex: "#6366F1", value: 0x6366f1 },
  { name: "Violet", hex: "#8B5CF6", value: 0x8b5cf6 },
  { name: "Discord Blurple", hex: "#5865F2", value: 0x5865f2 },
  { name: "Twitch Purple", hex: "#9146FF", value: 0x9146ff },
  { name: "YouTube Red", hex: "#FF3D3D", value: 0xff3d3d },
  { name: "Emerald", hex: "#22C55E", value: 0x22c55e },
  { name: "Amber", hex: "#F59E0B", value: 0xf59e0b },
  { name: "Crimson", hex: "#EF4444", value: 0xef4444 },
  { name: "Cyan", hex: "#06B6D4", value: 0x06b6d4 },
] as const;

export const DISCORD_BUTTON_STYLES = {
  PRIMARY: 1,
  SECONDARY: 2,
  SUCCESS: 3,
  DANGER: 4,
  LINK: 5,
} as const;

// Per-guild storage caps
export const MAX_STREAM_SOURCES_PER_GUILD = 10;
export const MAX_ROLE_PANELS_PER_GUILD = 10;
export const MAX_ROLE_PANEL_BUTTONS = 25;
export const MAX_FAQS_PER_GUILD = 50;
export const MAX_CUSTOM_COMMANDS_PER_GUILD = 25;
export const MAX_PENDING_ANNOUNCEMENTS_PER_GUILD = 25;
export const MAX_REPORTS_PER_GUILD = 100;
export const MAX_MOD_CASES_PER_GUILD = 100;
export const MAX_EMBED_FIELDS = 25;

// Automatic daily pruning retention windows (days)
export const CLOSED_TICKET_RETENTION_DAYS = 7;
export const CLOSED_REPORT_RETENTION_DAYS = 14;
export const MOD_CASE_RETENTION_DAYS = 30;
export const FAILED_ANNOUNCEMENT_RETENTION_DAYS = 3;
