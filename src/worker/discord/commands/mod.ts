import { DISCORD_BUTTON_STYLES, DISCORD_PERMISSIONS } from "../../../shared/discord-constants";
import type { GuildConfig, ModerationAction } from "../../../shared/types";
import { getGuildConfig } from "../../db/guilds";
import { createModerationCase, listCasesForUser } from "../../db/moderation";
import {
  banMember,
  bulkDeleteMessages,
  deleteChannelMessage,
  getChannelMessages,
  hasGuildPermission,
  kickMember,
  sendChannelMessage,
  sendDirectMessage,
  sendInteractionFollowup,
  timeoutMember,
  unbanMember,
} from "../../lib/discord-api";
import { errorMessage, logError } from "../../lib/logger";
import {
  deferredEphemeral,
  embedMessage,
  ephemeralMessage,
  getResolvedUser,
  getSubcommand,
  readOption,
  type InteractionContext,
} from "../interaction-helpers";

const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

async function maybeDmModeratedUser(
  ctx: InteractionContext,
  config: GuildConfig,
  params: {
    targetId: string;
    action: "warn" | "timeout" | "kick" | "ban";
    reason: string;
    durationMinutes?: number;
  },
): Promise<void> {
  if (!config.modDmEnabled || !ctx.env.DISCORD_BOT_TOKEN) return;
  const actionLabels = {
    warn: "Warning",
    timeout: "Timeout",
    kick: "Kick",
    ban: "Ban",
  } as const;
  const guildName =
    typeof ctx.interaction.guild === "object" &&
    ctx.interaction.guild !== null &&
    "name" in ctx.interaction.guild &&
    typeof (ctx.interaction.guild as { name?: unknown }).name === "string"
      ? (ctx.interaction.guild as { name: string }).name
      : "a server";

  const effectiveAppealUrl =
    config.modAppealUrl ||
    (config.appeals.enabled && config.appeals.channelId && ctx.guildId
      ? `${new URL(ctx.requestUrl).origin}/appeal/${ctx.guildId}`
      : null);

  const payload: Record<string, unknown> = {
    embeds: [
      {
        title: `Moderation Notice · ${actionLabels[params.action]}`,
        description: `You received a **${actionLabels[params.action].toLowerCase()}** in **${guildName}**.`,
        color: params.action === "warn" ? 0xf59e0b : 0xef4444,
        fields: [
          ...(params.durationMinutes
            ? [{ name: "Duration", value: `${params.durationMinutes} minute(s)`, inline: true }]
            : []),
          { name: "Reason", value: params.reason || "No reason provided.", inline: false },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
    ...(effectiveAppealUrl
      ? {
          components: [
            {
              type: 1,
              components: [
                {
                  type: 2,
                  style: DISCORD_BUTTON_STYLES.LINK,
                  label: "Submit Appeal",
                  url: effectiveAppealUrl,
                },
              ],
            },
          ],
        }
      : {}),
    allowed_mentions: { parse: [] },
  };

  await sendDirectMessage(ctx.env.DISCORD_BOT_TOKEN, params.targetId, payload).catch(
    (err) => {
      logError("Could not DM moderated member (DMs may be closed)", {
        guildId: ctx.guildId,
        targetId: params.targetId,
        action: params.action,
        error: errorMessage(err),
      });
    },
  );
}

async function recordAndLogCase(
  ctx: InteractionContext,
  modLogChannelId: string | null,
  params: {
    action: ModerationAction;
    targetId: string;
    targetTag?: string | null;
    reason: string;
    durationMinutes?: number | null;
  },
): Promise<number> {
  const c = await createModerationCase(ctx.env.DB, {
    guildId: ctx.guildId!,
    action: params.action,
    targetId: params.targetId,
    targetTag: params.targetTag ?? null,
    moderatorId: ctx.userId,
    moderatorTag: ctx.userTag,
    reason: params.reason,
    durationMinutes: params.durationMinutes ?? null,
  });

  if (modLogChannelId && ctx.env.DISCORD_BOT_TOKEN) {
    await sendChannelMessage(ctx.env.DISCORD_BOT_TOKEN, modLogChannelId, {
      embeds: [
        {
          title: `Case #${c.caseNumber} · ${params.action.toUpperCase()}`,
          color: params.action === "warn" ? 0xf59e0b : 0xef4444,
          fields: [
            { name: "Target", value: params.action === "purge" ? `<#${params.targetId}>` : `<@${params.targetId}>`, inline: true },
            { name: "Moderator", value: `<@${ctx.userId}>`, inline: true },
            ...(params.durationMinutes
              ? [{ name: "Duration", value: `${params.durationMinutes} min`, inline: true }]
              : []),
            { name: "Reason", value: params.reason || "No reason provided", inline: false },
          ],
          timestamp: new Date(c.createdAt).toISOString(),
        },
      ],
      allowed_mentions: { parse: [] },
    }).catch((err) => {
      logError("Failed to post mod case log to Discord", {
        guildId: ctx.guildId,
        caseNumber: c.caseNumber,
        error: errorMessage(err),
      });
    });
  }

  return c.caseNumber;
}

export async function handleModCommand(ctx: InteractionContext): Promise<Response> {
  if (!ctx.guildId || !ctx.channelId) {
    return ephemeralMessage("Moderation commands can only be used in a server.");
  }
  const config = await getGuildConfig(ctx.env.DB, ctx.guildId);
  if (!config.modules.moderation) {
    return ephemeralMessage("Moderation module is disabled on this server.");
  }
  const sub = getSubcommand(ctx.interaction);
  if (!sub) {
    return ephemeralMessage("Choose a moderation subcommand.");
  }

  const requiredPermissions: Record<string, { bit: bigint; label: string }> = {
    warn: { bit: DISCORD_PERMISSIONS.MODERATE_MEMBERS, label: "Moderate Members" },
    timeout: { bit: DISCORD_PERMISSIONS.MODERATE_MEMBERS, label: "Moderate Members" },
    untimeout: { bit: DISCORD_PERMISSIONS.MODERATE_MEMBERS, label: "Moderate Members" },
    kick: { bit: DISCORD_PERMISSIONS.KICK_MEMBERS, label: "Kick Members" },
    ban: { bit: DISCORD_PERMISSIONS.BAN_MEMBERS, label: "Ban Members" },
    unban: { bit: DISCORD_PERMISSIONS.BAN_MEMBERS, label: "Ban Members" },
    purge: { bit: DISCORD_PERMISSIONS.MANAGE_MESSAGES, label: "Manage Messages" },
    cases: { bit: DISCORD_PERMISSIONS.MODERATE_MEMBERS, label: "Moderate Members" },
  };

  const req = requiredPermissions[sub.name];
  if (!req) {
    return ephemeralMessage("Unknown moderation subcommand.");
  }
  if (!hasGuildPermission(ctx.memberPermissions, req.bit)) {
    return ephemeralMessage(`You need the **${req.label}** permission for \`/mod ${sub.name}\`.`);
  }

  if (sub.name === "cases") {
    const targetId = readOption(sub.options, "user");
    if (typeof targetId !== "string" || !/^\d{17,20}$/.test(targetId)) {
      return ephemeralMessage("Select a valid member.");
    }
    const cases = await listCasesForUser(ctx.env.DB, ctx.guildId, targetId, 10);
    if (cases.length === 0) {
      return ephemeralMessage(`No recent moderation cases found for <@${targetId}>.`);
    }
    return embedMessage(
      {
        title: `Moderation Cases · ${cases.length} recent`,
        color: 0x6366f1,
        description: cases
          .map(
            (c) =>
              `**#${c.caseNumber} ${c.action.toUpperCase()}** · <t:${Math.floor(c.createdAt / 1000)}:R>\n${c.reason || "_No reason_"}`,
          )
          .join("\n\n"),
      },
      { ephemeral: true },
    );
  }

  const reasonRaw = readOption(sub.options, "reason");
  const reason = typeof reasonRaw === "string" ? reasonRaw.trim().slice(0, 400) : "";

  if (sub.name === "warn") {
    const targetId = readOption(sub.options, "user");
    if (typeof targetId !== "string" || !/^\d{17,20}$/.test(targetId)) {
      return ephemeralMessage("Select a valid member.");
    }
    const target = getResolvedUser(ctx.interaction, targetId);
    const caseNum = await recordAndLogCase(ctx, config.modLogChannelId, {
      action: "warn",
      targetId,
      targetTag: target ? (target.global_name ?? target.username) : null,
      reason,
    });
    await maybeDmModeratedUser(ctx, config, {
      targetId,
      action: "warn",
      reason,
    });
    return ephemeralMessage(`Recorded warning **Case #${caseNum}** for <@${targetId}>.`);
  }

  if (!ctx.env.DISCORD_BOT_TOKEN) {
    return ephemeralMessage("DISCORD_BOT_TOKEN is not configured.");
  }
  const appId =
    typeof ctx.interaction.application_id === "string"
      ? ctx.interaction.application_id
      : null;
  const token =
    typeof ctx.interaction.token === "string" ? ctx.interaction.token : null;
  if (!appId || !token) return ephemeralMessage("Missing follow-up token.");

  const botToken = ctx.env.DISCORD_BOT_TOKEN;

  ctx.ctx.waitUntil(
    (async () => {
      try {
        let reply = "";
        if (sub.name === "timeout") {
          const targetId = String(readOption(sub.options, "user") ?? "");
          const minutes = Number(readOption(sub.options, "minutes") ?? 0);
          if (!/^\d{17,20}$/.test(targetId) || !Number.isFinite(minutes) || minutes < 1 || minutes > 40320) {
            throw new Error("Provide a valid user and duration (1-40,320 minutes).");
          }
          const untilIso = new Date(Date.now() + minutes * 60_000).toISOString();
          await timeoutMember(botToken, ctx.guildId!, targetId, untilIso, reason);
          const target = getResolvedUser(ctx.interaction, targetId);
          const caseNum = await recordAndLogCase(ctx, config.modLogChannelId, {
            action: "timeout",
            targetId,
            targetTag: target ? (target.global_name ?? target.username) : null,
            reason,
            durationMinutes: minutes,
          });
          await maybeDmModeratedUser(ctx, config, {
            targetId,
            action: "timeout",
            reason,
            durationMinutes: minutes,
          });
          reply = `Timed out <@${targetId}> for ${minutes} min (**Case #${caseNum}**).`;
        } else if (sub.name === "untimeout") {
          const targetId = String(readOption(sub.options, "user") ?? "");
          if (!/^\d{17,20}$/.test(targetId)) throw new Error("Provide a valid user.");
          await timeoutMember(botToken, ctx.guildId!, targetId, null, reason);
          const target = getResolvedUser(ctx.interaction, targetId);
          const caseNum = await recordAndLogCase(ctx, config.modLogChannelId, {
            action: "untimeout",
            targetId,
            targetTag: target ? (target.global_name ?? target.username) : null,
            reason,
          });
          reply = `Removed timeout for <@${targetId}> (**Case #${caseNum}**).`;
        } else if (sub.name === "kick") {
          const targetId = String(readOption(sub.options, "user") ?? "");
          if (!/^\d{17,20}$/.test(targetId)) throw new Error("Provide a valid user.");
          // Send DM before kicking while the member still shares a guild with the bot
          await maybeDmModeratedUser(ctx, config, {
            targetId,
            action: "kick",
            reason,
          });
          await kickMember(botToken, ctx.guildId!, targetId, reason);
          const target = getResolvedUser(ctx.interaction, targetId);
          const caseNum = await recordAndLogCase(ctx, config.modLogChannelId, {
            action: "kick",
            targetId,
            targetTag: target ? (target.global_name ?? target.username) : null,
            reason,
          });
          reply = `Kicked <@${targetId}> (**Case #${caseNum}**).`;
        } else if (sub.name === "ban") {
          const targetId = String(readOption(sub.options, "user") ?? "");
          if (!/^\d{17,20}$/.test(targetId)) throw new Error("Provide a valid user.");
          await maybeDmModeratedUser(ctx, config, {
            targetId,
            action: "ban",
            reason,
          });
          await banMember(botToken, ctx.guildId!, targetId, reason);
          const target = getResolvedUser(ctx.interaction, targetId);
          const caseNum = await recordAndLogCase(ctx, config.modLogChannelId, {
            action: "ban",
            targetId,
            targetTag: target ? (target.global_name ?? target.username) : null,
            reason,
          });
          reply = `Banned <@${targetId}> (**Case #${caseNum}**).`;
        } else if (sub.name === "unban") {
          const targetId = String(readOption(sub.options, "user_id") ?? "").trim();
          if (!/^\d{17,20}$/.test(targetId)) throw new Error("Provide a valid 17-20 digit user ID.");
          await unbanMember(botToken, ctx.guildId!, targetId, reason);
          const caseNum = await recordAndLogCase(ctx, config.modLogChannelId, {
            action: "unban",
            targetId,
            reason,
          });
          reply = `Unbanned \`${targetId}\` (**Case #${caseNum}**).`;
        } else if (sub.name === "purge") {
          const count = Number(readOption(sub.options, "count") ?? 0);
          if (!Number.isInteger(count) || count < 1 || count > 100) {
            throw new Error("Count must be between 1 and 100.");
          }
          const messages = await getChannelMessages(botToken, ctx.channelId!, count);
          const cutoff = Date.now() - TWO_WEEKS_MS;
          const ids = messages
            .filter((m) => Date.parse(m.timestamp) >= cutoff)
            .map((m) => m.id);
          if (ids.length === 0) {
            reply = "No messages newer than 14 days were found to delete.";
          } else {
            if (ids.length === 1) {
              await deleteChannelMessage(botToken, ctx.channelId!, ids[0], reason);
            } else {
              await bulkDeleteMessages(botToken, ctx.channelId!, ids, reason);
            }
            const caseNum = await recordAndLogCase(ctx, config.modLogChannelId, {
              action: "purge",
              targetId: ctx.channelId!,
              reason: reason || `Deleted ${ids.length} message(s)`,
            });
            reply = `Deleted ${ids.length} message${ids.length === 1 ? "" : "s"} (**Case #${caseNum}**).`;
          }
        }

        await sendInteractionFollowup(appId, token, {
          content: reply,
          flags: 64,
          allowed_mentions: { parse: [] },
        });
      } catch (error) {
        await sendInteractionFollowup(appId, token, {
          content: `Moderation action failed: ${errorMessage(error)}`,
          flags: 64,
          allowed_mentions: { parse: [] },
        });
      }
    })(),
  );

  return deferredEphemeral();
}
