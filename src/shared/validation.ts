import { z } from "zod";
import {
  MAX_EMBED_FIELDS,
  MAX_ROLE_PANEL_BUTTONS,
  RESERVED_COMMAND_NAMES,
} from "./discord-constants";

export const snowflakeSchema = z
  .string()
  .regex(/^\d{17,20}$/, "Must be a valid Discord snowflake ID (17-20 digits).");

export const nullableSnowflakeSchema = snowflakeSchema.nullable().optional();

const httpsUrlSchema = z
  .string()
  .trim()
  .url("Must be a valid URL.")
  .refine(
    (value) => value.startsWith("https://"),
    "Only https:// URLs are allowed.",
  );

const optionalHttpsUrlSchema = httpsUrlSchema.or(z.literal("")).optional();

export const moduleTogglesSchema = z.object({
  streams: z.boolean().optional(),
  tickets: z.boolean().optional(),
  reports: z.boolean().optional(),
  moderation: z.boolean().optional(),
  embeds: z.boolean().optional(),
  rolePanels: z.boolean().optional(),
  faqs: z.boolean().optional(),
  customCommands: z.boolean().optional(),
  polls: z.boolean().optional(),
});

export const companionPresenceSchema = z.object({
  status: z.enum(["online", "idle", "dnd"]),
  activityType: z.enum(["none", "playing", "watching", "listening", "competing"]),
  activityText: z.string().trim().max(128),
});

export const companionWelcomeSchema = z.object({
  enabled: z.boolean(),
  channelId: snowflakeSchema.nullable(),
  message: z.string().trim().min(1, "Welcome message is required.").max(1000),
  useEmbed: z.boolean(),
  embedColor: z.number().int().min(0).max(0xffffff),
  autoRoleIds: z
    .array(snowflakeSchema)
    .max(5, "Up to 5 auto-roles are supported.")
    .transform((ids) => [...new Set(ids)]),
  goodbyeEnabled: z.boolean(),
  goodbyeChannelId: snowflakeSchema.nullable(),
  goodbyeMessage: z.string().trim().min(1, "Goodbye message is required.").max(1000),
});

const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((d) => d.replace(/^www\./, ""))
  .refine(
    (d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d),
    "Allowed domains must be valid hostnames like youtube.com.",
  );

export const companionAutoModSchema = z.object({
  enabled: z.boolean(),
  antiSpamEnabled: z.boolean(),
  spamMaxMessages: z.number().int().min(3).max(20),
  spamIntervalSeconds: z.number().int().min(3).max(60),
  spamTimeoutSeconds: z.number().int().min(0).max(3600),
  blockInvites: z.boolean(),
  blockLinks: z.boolean(),
  allowedDomains: z
    .array(domainSchema)
    .max(20)
    .transform((list) => [...new Set(list)]),
  exemptRoleIds: z
    .array(snowflakeSchema)
    .max(10)
    .transform((ids) => [...new Set(ids)]),
  exemptChannelIds: z
    .array(snowflakeSchema)
    .max(10)
    .transform((ids) => [...new Set(ids)]),
  logViolations: z.boolean(),
});

export const companionTempVoiceSchema = z.object({
  enabled: z.boolean(),
  lobbyChannelId: snowflakeSchema.nullable(),
  categoryId: snowflakeSchema.nullable(),
  nameTemplate: z.string().trim().min(1, "Name template is required.").max(80),
  defaultUserLimit: z.number().int().min(0).max(99),
});

export const companionGuildConfigSchema = z.object({
  welcome: companionWelcomeSchema,
  automod: companionAutoModSchema,
  tempVoice: companionTempVoiceSchema.default({
    enabled: false,
    lobbyChannelId: null,
    categoryId: null,
    nameTemplate: "🔊 {username}'s VC",
    defaultUserLimit: 0,
  }),
});

export const companionHeartbeatSchema = z.object({
  hostname: z.string().trim().min(1).max(120),
  arch: z.string().trim().min(1).max(40),
  guildsCount: z.number().int().min(0).max(100000),
  pingMs: z.number().int().min(-1).max(60000),
  uptimeSec: z.number().int().min(0),
  memoryMb: z.number().min(0).max(65536),
  version: z.string().trim().min(1).max(40),
});

export const appealQuestionSchema = z.object({
  label: z
    .string()
    .trim()
    .min(3, "Question label must be at least 3 characters.")
    .max(140),
  required: z.boolean(),
});

export const appealFormConfigSchema = z.object({
  enabled: z.boolean(),
  channelId: snowflakeSchema.nullable(),
  requireBan: z.boolean(),
  cooldownHours: z.number().int().min(1).max(168),
  introText: z.string().trim().min(1, "Intro text is required.").max(800),
  questions: z
    .array(appealQuestionSchema)
    .min(1, "Add at least one question.")
    .max(5, "Up to 5 questions are supported."),
});

export const appealSubmitSchema = z.object({
  appealType: z.enum(["ban", "timeout", "warn", "kick", "other"]).default("ban"),
  answers: z.array(z.string().trim().max(1000)).min(1).max(5),
});

export const guildConfigUpdateSchema = z.object({
  modLogChannelId: nullableSnowflakeSchema,
  reportsChannelId: nullableSnowflakeSchema,
  ticketCategoryId: nullableSnowflakeSchema,
  ticketStaffRoleId: nullableSnowflakeSchema,
  ticketLogChannelId: nullableSnowflakeSchema,
  streamDefaultChannelId: nullableSnowflakeSchema,
  streamDefaultRoleId: nullableSnowflakeSchema,
  streamDefaultTemplate: z.string().trim().max(1000).nullable().optional(),
  modDmEnabled: z.boolean().optional(),
  modAppealUrl: httpsUrlSchema.or(z.literal("")).nullable().optional(),
  companion: companionGuildConfigSchema.optional(),
  appeals: appealFormConfigSchema.optional(),
  modules: moduleTogglesSchema.optional(),
});

export const streamPlatformSchema = z.enum(["youtube", "twitch"]);

export const streamSourceCreateSchema = z.object({
  input: z.string().trim().min(2, "Enter a channel URL or handle.").max(250),
  platformHint: streamPlatformSchema.optional(),
  targetChannelId: nullableSnowflakeSchema,
  mentionRoleId: nullableSnowflakeSchema,
  customTemplate: z.string().trim().max(1000).nullable().optional(),
  notifyLive: z.boolean().optional().default(true),
  notifyVideos: z.boolean().optional().default(true),
  excludeShorts: z.boolean().optional().default(false),
  editOnOffline: z.boolean().optional().default(true),
});

export const streamSourceUpdateSchema = z.object({
  targetChannelId: nullableSnowflakeSchema,
  mentionRoleId: nullableSnowflakeSchema,
  customTemplate: z.string().trim().max(1000).nullable().optional(),
  notifyLive: z.boolean().optional(),
  notifyVideos: z.boolean().optional(),
  excludeShorts: z.boolean().optional(),
  editOnOffline: z.boolean().optional(),
  paused: z.boolean().optional(),
});

export const embedFieldSchema = z.object({
  name: z.string().trim().min(1, "Field name is required.").max(256),
  value: z.string().trim().min(1, "Field value is required.").max(1024),
  inline: z.boolean().optional(),
});

export const embedDraftSchema = z
  .object({
    authorName: z.string().trim().max(256).optional(),
    authorIconUrl: optionalHttpsUrlSchema,
    title: z.string().trim().max(256).optional(),
    url: optionalHttpsUrlSchema,
    description: z.string().trim().max(4096).optional(),
    color: z.number().int().min(0).max(0xffffff).optional(),
    fields: z.array(embedFieldSchema).max(MAX_EMBED_FIELDS).optional(),
    thumbnailUrl: optionalHttpsUrlSchema,
    imageUrl: optionalHttpsUrlSchema,
    footerText: z.string().trim().max(2048).optional(),
    timestamp: z.boolean().optional(),
    buttonLabel: z.string().trim().max(80).optional(),
    buttonUrl: optionalHttpsUrlSchema,
  })
  .refine(
    (data) => {
      if (data.buttonLabel && data.buttonLabel.length > 0) {
        return Boolean(data.buttonUrl && data.buttonUrl.startsWith("https://"));
      }
      return true;
    },
    {
      message: "CTA link button requires a valid https:// URL.",
      path: ["buttonUrl"],
    },
  );

export const sendAnnouncementSchema = z
  .object({
    channelId: snowflakeSchema,
    content: z.string().trim().max(2000).optional().default(""),
    embed: embedDraftSchema,
  })
  .refine(
    (data) =>
      data.content.length > 0 ||
      Boolean(data.embed.title) ||
      Boolean(data.embed.description) ||
      Boolean(data.embed.imageUrl) ||
      Boolean(data.embed.fields && data.embed.fields.length > 0),
    {
      message: "Provide message text or at least one embed element.",
      path: ["embed"],
    },
  );

export const scheduleAnnouncementSchema = z
  .object({
    channelId: snowflakeSchema,
    title: z.string().trim().min(1, "Label is required.").max(100),
    content: z.string().trim().max(2000).optional().default(""),
    embed: embedDraftSchema,
    scheduledFor: z
      .number()
      .int()
      .refine((ts) => ts > Date.now() - 60_000, {
        message: "Scheduled time must be in the future.",
      }),
  })
  .refine(
    (data) =>
      data.content.length > 0 ||
      Boolean(data.embed.title) ||
      Boolean(data.embed.description) ||
      Boolean(data.embed.imageUrl) ||
      Boolean(data.embed.fields && data.embed.fields.length > 0),
    {
      message: "Provide message text or at least one embed element.",
      path: ["embed"],
    },
  );

export const ticketPanelButtonSchema = z.object({
  label: z.string().trim().min(1, "Button label is required.").max(80),
  category: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{1,24}$/, "Category must be lowercase letters, numbers, or hyphens."),
  emoji: z.string().trim().max(32).optional(),
  style: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).default(1),
});

export const ticketPanelDeploySchema = z
  .object({
    channelId: snowflakeSchema,
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(2000),
    buttonLabel: z.string().trim().min(1).max(80).optional(),
    buttons: z.array(ticketPanelButtonSchema).min(1).max(5).optional(),
    color: z.number().int().min(0).max(0xffffff).default(0x6366f1),
  })
  .refine(
    (panel) => Boolean((panel.buttons && panel.buttons.length > 0) || panel.buttonLabel),
    { message: "Provide at least one ticket button.", path: ["buttons"] },
  );

export const reportStatusSchema = z.enum([
  "open",
  "reviewing",
  "resolved",
  "dismissed",
]);

export const reportUpdateSchema = z.object({
  status: reportStatusSchema,
  moderatorNote: z.string().trim().max(1000).nullable().optional(),
});

export const rolePanelItemSchema = z.object({
  roleId: snowflakeSchema,
  label: z.string().trim().min(1, "Button label is required.").max(80),
  emoji: z.string().trim().max(32).optional(),
  style: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
});

export const rolePanelCreateSchema = z
  .object({
    channelId: snowflakeSchema,
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(2000),
    color: z.number().int().min(0).max(0xffffff).default(0x6366f1),
    roles: z
      .array(rolePanelItemSchema)
      .min(1, "Add at least one role button.")
      .max(MAX_ROLE_PANEL_BUTTONS),
  })
  .refine(
    (panel) =>
      new Set(panel.roles.map((role) => role.roleId)).size === panel.roles.length,
    {
      message: "Each role can only appear once per panel.",
      path: ["roles"],
    },
  );

export const rolePanelUpdateSchema = rolePanelCreateSchema;

export const faqUpsertSchema = z.object({
  question: z.string().trim().min(2).max(150),
  answer: z.string().trim().min(2).max(1000),
  category: z.string().trim().min(1).max(50).default("General"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug can only contain lowercase letters, numbers, and hyphens.")
    .max(80)
    .optional(),
});

export const customCommandUpsertSchema = z
  .object({
    name: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9_-]{1,32}$/,
        "Command name must be 1-32 lowercase letters, numbers, hyphens, or underscores.",
      )
      .refine((name) => !RESERVED_COMMAND_NAMES.has(name), {
        message: "That command name is reserved by a built-in command.",
      }),
    description: z
      .string()
      .trim()
      .min(1, "Description is required.")
      .max(100),
    responseType: z.enum(["text", "embed"]).default("text"),
    responseContent: z.string().trim().max(2000).optional().default(""),
    embed: embedDraftSchema.nullable().optional(),
    ephemeral: z.boolean().optional().default(false),
  })
  .refine(
    (cmd) => {
      if (cmd.responseType === "text") {
        return cmd.responseContent.length > 0;
      }
      return Boolean(
        cmd.embed &&
          (cmd.embed.title ||
            cmd.embed.description ||
            cmd.embed.imageUrl ||
            (cmd.embed.fields && cmd.embed.fields.length > 0)),
      );
    },
    {
      message: "Provide response content matching the selected response type.",
      path: ["responseContent"],
    },
  );

export const guildBackupImportSchema = z.object({
  version: z.literal(2),
  exportedAt: z.string().optional(),
  config: guildConfigUpdateSchema.optional(),
  faqs: z.array(faqUpsertSchema).max(50).optional(),
  rolePanels: z.array(rolePanelCreateSchema).max(10).optional(),
  customCommands: z.array(customCommandUpsertSchema).max(25).optional(),
});
