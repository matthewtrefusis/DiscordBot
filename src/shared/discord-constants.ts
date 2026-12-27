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
  CONNECT: 1n << 20n,
  MOVE_MEMBERS: 1n << 24n,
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
  DISCORD_PERMISSIONS.CONNECT |
  DISCORD_PERMISSIONS.MOVE_MEMBERS |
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

export const DEFAULT_COMPANION_PRESENCE = {
  status: "online" as const,
  activityType: "watching" as const,
  activityText: "streams · /help",
};

export const DEFAULT_COMPANION_GUILD_CONFIG = {
  welcome: {
    enabled: false,
    channelId: null as string | null,
    message: "Welcome {user} to **{server}**! You are member #{memberCount}.",
    useEmbed: true,
    embedColor: 0x6366f1,
    autoRoleIds: [] as string[],
    goodbyeEnabled: false,
    goodbyeChannelId: null as string | null,
    goodbyeMessage: "**{username}** left **{server}**.",
  },
  automod: {
    enabled: false,
    antiSpamEnabled: true,
    spamMaxMessages: 5,
    spamIntervalSeconds: 6,
    spamTimeoutSeconds: 60,
    blockInvites: true,
    blockLinks: false,
    allowedDomains: ["youtube.com", "youtu.be", "twitch.tv"],
    exemptRoleIds: [] as string[],
    exemptChannelIds: [] as string[],
    logViolations: true,
  },
  tempVoice: {
    enabled: false,
    lobbyChannelId: null as string | null,
    categoryId: null as string | null,
    nameTemplate: "🔊 {username}'s VC",
    defaultUserLimit: 0,
  },
};

const VALID_PRESENCE_STATUSES = new Set(["online", "idle", "dnd"]);
const VALID_ACTIVITY_TYPES = new Set([
  "none",
  "playing",
  "watching",
  "listening",
  "competing",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asSnowflakeList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && /^\d{17,20}$/.test(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
      if (out.length >= max) break;
    }
  }
  return out;
}

function asDomainList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      const clean = item.trim().toLowerCase().replace(/^www\./, "");
      if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean) && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
        if (out.length >= 20) break;
      }
    }
  }
  return out;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function normalizeCompanionPresence(raw: unknown): {
  status: "online" | "idle" | "dnd";
  activityType: "none" | "playing" | "watching" | "listening" | "competing";
  activityText: string;
} {
  const obj = isPlainObject(raw) ? raw : {};
  const status =
    typeof obj.status === "string" && VALID_PRESENCE_STATUSES.has(obj.status)
      ? (obj.status as "online" | "idle" | "dnd")
      : DEFAULT_COMPANION_PRESENCE.status;
  const activityType =
    typeof obj.activityType === "string" && VALID_ACTIVITY_TYPES.has(obj.activityType)
      ? (obj.activityType as "none" | "playing" | "watching" | "listening" | "competing")
      : DEFAULT_COMPANION_PRESENCE.activityType;
  const activityText =
    typeof obj.activityText === "string"
      ? obj.activityText.trim().slice(0, 128)
      : DEFAULT_COMPANION_PRESENCE.activityText;
  return { status, activityType, activityText };
}

export function normalizeCompanionGuildConfig(raw: unknown) {
  const obj = isPlainObject(raw) ? raw : {};
  const w = isPlainObject(obj.welcome) ? obj.welcome : {};
  const a = isPlainObject(obj.automod) ? obj.automod : {};
  const tv = isPlainObject(obj.tempVoice) ? obj.tempVoice : {};
  const dw = DEFAULT_COMPANION_GUILD_CONFIG.welcome;
  const da = DEFAULT_COMPANION_GUILD_CONFIG.automod;
  const dtv = DEFAULT_COMPANION_GUILD_CONFIG.tempVoice;

  const welcomeChannelId =
    typeof w.channelId === "string" && /^\d{17,20}$/.test(w.channelId)
      ? w.channelId
      : null;
  const goodbyeChannelId =
    typeof w.goodbyeChannelId === "string" && /^\d{17,20}$/.test(w.goodbyeChannelId)
      ? w.goodbyeChannelId
      : null;
  const lobbyChannelId =
    typeof tv.lobbyChannelId === "string" && /^\d{17,20}$/.test(tv.lobbyChannelId)
      ? tv.lobbyChannelId
      : null;
  const categoryId =
    typeof tv.categoryId === "string" && /^\d{17,20}$/.test(tv.categoryId)
      ? tv.categoryId
      : null;

  return {
    welcome: {
      enabled: typeof w.enabled === "boolean" ? w.enabled : dw.enabled,
      channelId: welcomeChannelId,
      message:
        typeof w.message === "string" && w.message.trim().length > 0
          ? w.message.trim().slice(0, 1000)
          : dw.message,
      useEmbed: typeof w.useEmbed === "boolean" ? w.useEmbed : dw.useEmbed,
      embedColor: clampInt(w.embedColor, 0, 0xffffff, dw.embedColor),
      autoRoleIds: asSnowflakeList(w.autoRoleIds, 5),
      goodbyeEnabled:
        typeof w.goodbyeEnabled === "boolean" ? w.goodbyeEnabled : dw.goodbyeEnabled,
      goodbyeChannelId,
      goodbyeMessage:
        typeof w.goodbyeMessage === "string" && w.goodbyeMessage.trim().length > 0
          ? w.goodbyeMessage.trim().slice(0, 1000)
          : dw.goodbyeMessage,
    },
    automod: {
      enabled: typeof a.enabled === "boolean" ? a.enabled : da.enabled,
      antiSpamEnabled:
        typeof a.antiSpamEnabled === "boolean" ? a.antiSpamEnabled : da.antiSpamEnabled,
      spamMaxMessages: clampInt(a.spamMaxMessages, 3, 20, da.spamMaxMessages),
      spamIntervalSeconds: clampInt(a.spamIntervalSeconds, 3, 60, da.spamIntervalSeconds),
      spamTimeoutSeconds: clampInt(a.spamTimeoutSeconds, 0, 3600, da.spamTimeoutSeconds),
      blockInvites: typeof a.blockInvites === "boolean" ? a.blockInvites : da.blockInvites,
      blockLinks: typeof a.blockLinks === "boolean" ? a.blockLinks : da.blockLinks,
      allowedDomains: asDomainList(a.allowedDomains, da.allowedDomains),
      exemptRoleIds: asSnowflakeList(a.exemptRoleIds, 10),
      exemptChannelIds: asSnowflakeList(a.exemptChannelIds, 10),
      logViolations: typeof a.logViolations === "boolean" ? a.logViolations : da.logViolations,
    },
    tempVoice: {
      enabled: typeof tv.enabled === "boolean" ? tv.enabled : dtv.enabled,
      lobbyChannelId,
      categoryId,
      nameTemplate:
        typeof tv.nameTemplate === "string" && tv.nameTemplate.trim().length > 0
          ? tv.nameTemplate.trim().slice(0, 80)
          : dtv.nameTemplate,
      defaultUserLimit: clampInt(tv.defaultUserLimit, 0, 99, dtv.defaultUserLimit),
    },
  };
}

export const DEFAULT_APPEAL_FORM_CONFIG = {
  enabled: false,
  channelId: null as string | null,
  requireBan: false,
  cooldownHours: 24,
  introText:
    "If you believe a moderation action was a mistake or you are ready to return and follow the server rules, complete the form below. Staff review every appeal carefully.",
  questions: [
    { label: "What happened and why were you moderated?", required: true },
    { label: "Why should your appeal be accepted?", required: true },
    { label: "Anything else you would like staff to know?", required: false },
  ],
};

export function normalizeAppealFormConfig(raw: unknown) {
  const obj = isPlainObject(raw) ? raw : {};
  const d = DEFAULT_APPEAL_FORM_CONFIG;

  const channelId =
    typeof obj.channelId === "string" && /^\d{17,20}$/.test(obj.channelId)
      ? obj.channelId
      : null;

  const introText =
    typeof obj.introText === "string" && obj.introText.trim().length > 0
      ? obj.introText.trim().slice(0, 800)
      : d.introText;

  const questions: Array<{ label: string; required: boolean }> = [];
  if (Array.isArray(obj.questions)) {
    for (const item of obj.questions) {
      if (!isPlainObject(item)) continue;
      const label = typeof item.label === "string" ? item.label.trim().slice(0, 140) : "";
      if (label.length === 0) continue;
      questions.push({ label, required: Boolean(item.required) });
      if (questions.length >= 5) break;
    }
  }

  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : d.enabled,
    channelId,
    requireBan: typeof obj.requireBan === "boolean" ? obj.requireBan : d.requireBan,
    cooldownHours: clampInt(obj.cooldownHours, 1, 168, d.cooldownHours),
    introText,
    questions: questions.length > 0 ? questions : d.questions.map((q) => ({ ...q })),
  };
}
