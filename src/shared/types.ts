export interface ModuleToggles {
  streams: boolean;
  tickets: boolean;
  reports: boolean;
  moderation: boolean;
  embeds: boolean;
  rolePanels: boolean;
  faqs: boolean;
  customCommands: boolean;
  polls: boolean;
}

export type ModuleKey = keyof ModuleToggles;

export interface GuildConfig {
  guildId: string;
  modLogChannelId: string | null;
  reportsChannelId: string | null;
  ticketCategoryId: string | null;
  ticketStaffRoleId: string | null;
  ticketLogChannelId: string | null;
  streamDefaultChannelId: string | null;
  streamDefaultRoleId: string | null;
  streamDefaultTemplate: string | null;
  modDmEnabled: boolean;
  modAppealUrl: string | null;
  companion: CompanionGuildConfig;
  appeals: AppealFormConfig;
  modules: ModuleToggles;
  updatedAt: number;
}

export type StreamPlatform = "youtube" | "twitch";

export interface StreamSource {
  id: string;
  guildId: string;
  platform: StreamPlatform;
  externalId: string;
  handle: string;
  displayName: string;
  channelUrl: string;
  uploadsPlaylistId: string | null;
  targetChannelId: string | null;
  mentionRoleId: string | null;
  customTemplate: string | null;
  notifyLive: boolean;
  notifyVideos: boolean;
  excludeShorts: boolean;
  editOnOffline: boolean;
  paused: boolean;
  lastLiveId: string | null;
  lastVideoId: string | null;
  lastAlertChannelId: string | null;
  lastAlertMessageId: string | null;
  lastCheckedAt: number | null;
  createdAt: number;
}

export type TicketStatus = "open" | "claimed" | "closed";

export interface Ticket {
  id: string;
  guildId: string;
  channelId: string;
  openerId: string;
  openerTag: string;
  claimedById: string | null;
  claimedByTag: string | null;
  subject: string;
  status: TicketStatus;
  createdAt: number;
  closedAt: number | null;
}

export type ReportStatus = "open" | "reviewing" | "resolved" | "dismissed";

export interface Report {
  id: string;
  guildId: string;
  reporterId: string;
  reporterTag: string;
  targetUserId: string | null;
  targetUserTag: string | null;
  messageLink: string | null;
  reason: string;
  status: ReportStatus;
  moderatorId: string | null;
  moderatorNote: string | null;
  alertChannelId: string | null;
  alertMessageId: string | null;
  createdAt: number;
  updatedAt: number;
}

export type ModerationAction =
  | "warn"
  | "timeout"
  | "untimeout"
  | "kick"
  | "ban"
  | "unban"
  | "purge";

export interface ModerationCase {
  id: string;
  caseNumber: number;
  guildId: string;
  action: ModerationAction;
  targetId: string;
  targetTag: string | null;
  moderatorId: string;
  moderatorTag: string | null;
  reason: string;
  durationMinutes: number | null;
  createdAt: number;
}

export interface EmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface EmbedDraft {
  authorName?: string;
  authorIconUrl?: string;
  title?: string;
  url?: string;
  description?: string;
  color?: number;
  fields?: EmbedField[];
  thumbnailUrl?: string;
  imageUrl?: string;
  footerText?: string;
  timestamp?: boolean;
  buttonLabel?: string;
  buttonUrl?: string;
}

export type AnnouncementStatus = "pending" | "failed";

export interface ScheduledAnnouncement {
  id: string;
  guildId: string;
  channelId: string;
  title: string;
  content: string;
  embed: EmbedDraft;
  scheduledFor: number;
  status: AnnouncementStatus;
  errorMessage: string | null;
  createdBy: string;
  createdAt: number;
}

export type RoleButtonStyle = 1 | 2 | 3 | 4;

export interface RolePanelItem {
  roleId: string;
  label: string;
  emoji?: string;
  style: RoleButtonStyle;
}

export interface RolePanel {
  id: string;
  guildId: string;
  channelId: string;
  messageId: string | null;
  title: string;
  description: string;
  color: number;
  roles: RolePanelItem[];
  createdAt: number;
  updatedAt: number;
}

export interface FaqItem {
  id: string;
  guildId: string;
  slug: string;
  question: string;
  answer: string;
  category: string;
  updatedAt: number;
}

export interface CustomCommand {
  id: string;
  guildId: string;
  name: string;
  description: string;
  responseType: "text" | "embed";
  responseContent: string;
  embed: EmbedDraft | null;
  ephemeral: boolean;
  discordCommandId: string | null;
  updatedAt: number;
}

export interface DiscordChannelSummary {
  id: string;
  name: string;
  type: number;
  parentId: string | null;
  position: number;
}

export interface DiscordRoleSummary {
  id: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
}

export interface DiscordGuildMeta {
  channels: DiscordChannelSummary[];
  voiceChannels: DiscordChannelSummary[];
  categories: DiscordChannelSummary[];
  roles: DiscordRoleSummary[];
}

export interface AuthSessionUser {
  id: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: AuthSessionUser | null;
  oauthConfigured: boolean;
  botClientId: string | null;
}

export interface ManageableGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
  botInstalled: boolean;
  inviteUrl: string | null;
}

export interface GuildOverviewStats {
  streamSources: number;
  openTickets: number;
  pendingReports: number;
  scheduledPosts: number;
  moderationCases: number;
  faqs: number;
  customCommands: number;
  rolePanels: number;
}

export interface StorageFootprint {
  totalRows: number;
  breakdown: Record<string, number>;
  kvBindings: 0;
  retentionDays: {
    tickets: number;
    reports: number;
    modCases: number;
    failedAnnouncements: number;
  };
}

export interface ActivityEvent {
  id: string;
  kind: "ticket" | "report" | "moderation";
  title: string;
  subtitle: string;
  timestamp: number;
}

export interface GuildOverviewResponse {
  config: GuildConfig;
  stats: GuildOverviewStats;
  storageFootprint: StorageFootprint;
  recentActivity: ActivityEvent[];
}

export interface PruneResult {
  tickets: number;
  reports: number;
  modCases: number;
  announcements: number;
}

export interface TicketPanelButton {
  label: string;
  category: string;
  emoji?: string;
  style: RoleButtonStyle;
}

export interface HealthCheckItem {
  id: string;
  area: string;
  label: string;
  status: "ok" | "warn" | "error";
  detail: string;
}

export interface GuildHealthResponse {
  checkedAt: number;
  botUserId: string;
  checks: HealthCheckItem[];
}

export interface GuildBackupPayload {
  version: 2;
  exportedAt: string;
  config: Partial<GuildConfig>;
  faqs: Array<{
    question: string;
    answer: string;
    category: string;
    slug: string;
  }>;
  rolePanels: Array<{
    channelId: string;
    title: string;
    description: string;
    color: number;
    roles: RolePanelItem[];
  }>;
  customCommands: Array<{
    name: string;
    description: string;
    responseType: "text" | "embed";
    responseContent: string;
    embed: EmbedDraft | null;
    ephemeral: boolean;
  }>;
}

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

export interface CompanionHeartbeat {
  hostname: string;
  arch: string;
  guildsCount: number;
  pingMs: number;
  uptimeSec: number;
  memoryMb: number;
  version: string;
  lastSeenAt: number;
}

export interface CompanionGuildStatusResponse {
  syncConfigured: boolean;
  status: CompanionHeartbeat | null;
  presence: CompanionPresenceConfig;
  config: CompanionGuildConfig;
}

export type AppealType = "ban" | "timeout" | "warn" | "kick" | "other";

export interface AppealQuestion {
  label: string;
  required: boolean;
}

export interface AppealFormConfig {
  enabled: boolean;
  channelId: string | null;
  requireBan: boolean;
  cooldownHours: number;
  introText: string;
  questions: AppealQuestion[];
}

export interface PublicAppealCaseSummary {
  caseNumber: number;
  action: ModerationAction;
  reason: string;
  createdAt: number;
}

export interface PublicAppealEligibility {
  isBanned: boolean;
  banReason: string | null;
  banCheckUnavailable: boolean;
  isTimedOut: boolean;
  timeoutUntil: string | null;
  recentCases: PublicAppealCaseSummary[];
  cooldownUntil: number | null;
  canSubmit: boolean;
}

export interface PublicAppealPageResponse {
  enabled: boolean;
  guild: { id: string; name: string; icon: string | null };
  requireBan: boolean;
  cooldownHours: number;
  introText: string;
  questions: AppealQuestion[];
  authenticated: boolean;
  oauthConfigured: boolean;
  user: AuthSessionUser | null;
  eligibility: PublicAppealEligibility | null;
}
