import {
  EmbedBuilder,
  PermissionFlagsBits,
  type Message,
} from "discord.js";
import {
  evaluateAutoModMessage,
  type SlidingWindowSpamTracker,
} from "../automod-logic.js";
import { logWarn, type CompanionGuildSyncEntry } from "../types.js";

export async function handleAutoModMessage(
  message: Message,
  entry: CompanionGuildSyncEntry | null,
  spamTracker: SlidingWindowSpamTracker,
): Promise<void> {
  if (
    !entry ||
    !message.guild ||
    !message.member ||
    message.author.bot ||
    message.webhookId
  ) {
    return;
  }

  const config = entry.companion.automod;
  if (!config.enabled) return;

  // Exempt moderators, admins, configured roles, and configured channels
  const perms = message.member.permissions;
  if (
    perms.has(PermissionFlagsBits.Administrator) ||
    perms.has(PermissionFlagsBits.ManageMessages) ||
    perms.has(PermissionFlagsBits.ModerateMembers)
  ) {
    return;
  }
  if (config.exemptChannelIds.includes(message.channelId)) return;
  if (
    config.exemptRoleIds.length > 0 &&
    message.member.roles.cache.some((role) => config.exemptRoleIds.includes(role.id))
  ) {
    return;
  }

  const decision = evaluateAutoModMessage({
    guildId: message.guild.id,
    userId: message.author.id,
    content: message.content ?? "",
    now: Date.now(),
    config,
    spamTracker,
  });

  if (!decision.triggered) return;

  // Delete offending message
  if (message.deletable) {
    await message.delete().catch((err) => {
      logWarn("AutoMod could not delete message", {
        guildId: message.guildId,
        channelId: message.channelId,
        rule: decision.rule,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  // Timeout on spam violations when enabled and permitted
  let timedOutSeconds = 0;
  if (
    decision.rule === "spam" &&
    config.spamTimeoutSeconds > 0 &&
    message.member.moderatable
  ) {
    await message.member
      .timeout(config.spamTimeoutSeconds * 1000, `AutoMod: ${decision.reason}`)
      .then(() => {
        timedOutSeconds = config.spamTimeoutSeconds;
      })
      .catch((err) => {
        logWarn("AutoMod could not timeout member", {
          guildId: message.guildId,
          userId: message.author.id,
          error: err instanceof Error ? err.message : String(err),
        });
      });
  }

  // Post brief auto-deleting warning in channel
  if ("send" in message.channel) {
    const suffix =
      timedOutSeconds > 0 ? ` You have been timed out for ${timedOutSeconds}s.` : "";
    await message.channel
      .send({
        content: `<@${message.author.id}> ${decision.reason}${suffix}`,
        allowedMentions: { parse: [], users: [message.author.id] },
      })
      .then((warningMsg) => {
        setTimeout(() => {
          void warningMsg.delete().catch(() => {});
        }, 8_000).unref();
      })
      .catch(() => {});
  }

  // Log directly to Discord mod-log channel (zero D1 writes!)
  if (config.logViolations && entry.modLogChannelId) {
    const logChannel = message.guild.channels.cache.get(entry.modLogChannelId);
    if (logChannel && logChannel.isTextBased() && "send" in logChannel) {
      const embed = new EmbedBuilder()
        .setTitle(`AutoMod · ${decision.rule.toUpperCase()}`)
        .setColor(0xf59e0b)
        .addFields(
          { name: "Member", value: `<@${message.author.id}> (${message.author.tag})`, inline: true },
          { name: "Channel", value: `<#${message.channelId}>`, inline: true },
          { name: "Reason", value: decision.reason, inline: false },
          ...(timedOutSeconds > 0
            ? [{ name: "Action", value: `Deleted + ${timedOutSeconds}s timeout`, inline: true }]
            : [{ name: "Action", value: "Message deleted", inline: true }]),
          ...(message.content
            ? [{ name: "Excerpt", value: message.content.slice(0, 300), inline: false }]
            : []),
        )
        .setTimestamp();

      await logChannel
        .send({ embeds: [embed], allowedMentions: { parse: [] } })
        .catch(() => {});
    }
  }
}
