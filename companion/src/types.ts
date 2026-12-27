export type CompanionPresenceStatus = "online" | "idle" | "dnd";

export type CompanionActivityType =
  | "none"
  | "playing"
  | "watching"
  | "listening"
  | "competing";

export interface CompanionPresenceConfig {
  status: CompanionPresenceStatus;
  activityType: CompanionActivityType;
  activityText: string;
}

export interface CompanionWelcomeConfig {
  enabled: boolean;
  channelId: string | null;
  message: string;
  useEmbed: boolean;
  embedColor: number;
  autoRoleIds: string[];
  goodbyeEnabled: boolean;
  goodbyeChannelId: string | null;
  goodbyeMessage: string;
}

export interface CompanionAutoModConfig {
  enabled: boolean;
  antiSpamEnabled: boolean;
  spamMaxMessages: number;
  spamIntervalSeconds: number;
  spamTimeoutSeconds: number;
  blockInvites: boolean;
  blockLinks: boolean;
  allowedDomains: string[];
  exemptRoleIds: string[];
  exemptChannelIds: string[];
  logViolations: boolean;
}

export interface CompanionTempVoiceConfig {
  enabled: boolean;
  lobbyChannelId: string | null;
  categoryId: string | null;
  nameTemplate: string;
  defaultUserLimit: number;
}

export interface CompanionGuildConfig {
  welcome: CompanionWelcomeConfig;
  automod: CompanionAutoModConfig;
  tempVoice: CompanionTempVoiceConfig;
}

export interface CompanionGuildSyncEntry {
  modLogChannelId: string | null;
  companion: CompanionGuildConfig;
}

export interface CompanionSyncPayload {
  presence: CompanionPresenceConfig;
  guilds: Record<string, CompanionGuildSyncEntry>;
}

export interface CompanionHeartbeatPayload {
  hostname: string;
  arch: string;
  guildsCount: number;
  pingMs: number;
  uptimeSec: number;
  memoryMb: number;
  version: string;
}

export const DEFAULT_PRESENCE: CompanionPresenceConfig = {
  status: "online",
  activityType: "watching",
  activityText: "streams · /help",
};

export const DEFAULT_GUILD_CONFIG: CompanionGuildConfig = {
  welcome: {
    enabled: false,
    channelId: null,
    message: "Welcome {user} to **{server}**! You are member #{memberCount}.",
    useEmbed: true,
    embedColor: 0x6366f1,
    autoRoleIds: [],
    goodbyeEnabled: false,
    goodbyeChannelId: null,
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
    exemptRoleIds: [],
    exemptChannelIds: [],
    logViolations: true,
  },
  tempVoice: {
    enabled: false,
    lobbyChannelId: null,
    categoryId: null,
    nameTemplate: "🔊 {username}'s VC",
    defaultUserLimit: 0,
  },
};

export function logInfo(message: string, extra?: Record<string, unknown>): void {
  console.log(
    JSON.stringify({
      level: "info",
      message,
      ...(extra ?? {}),
      ts: new Date().toISOString(),
    }),
  );
}

export function logWarn(message: string, extra?: Record<string, unknown>): void {
  console.warn(
    JSON.stringify({
      level: "warn",
      message,
      ...(extra ?? {}),
      ts: new Date().toISOString(),
    }),
  );
}

export function logError(message: string, extra?: Record<string, unknown>): void {
  console.error(
    JSON.stringify({
      level: "error",
      message,
      ...(extra ?? {}),
      ts: new Date().toISOString(),
    }),
  );
}
