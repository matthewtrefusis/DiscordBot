import {
  EmbedBuilder,
  PermissionFlagsBits,
  type GuildMember,
  type PartialGuildMember,
} from "discord.js";
import { formatWelcomeText } from "../automod-logic.js";
import { logWarn, type CompanionGuildSyncEntry } from "../types.js";

export async function handleGuildMemberAdd(
  member: GuildMember,
  entry: CompanionGuildSyncEntry | null,
): Promise<void> {
  if (member.user.bot || !entry) return;
  const welcome = entry.companion.welcome;

  // Assign configured auto-roles (up to 5, respecting bot hierarchy & Manage Roles)
  if (welcome.autoRoleIds.length > 0) {
    const me = member.guild.members.me;
    if (me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
      const botHighest = me.roles.highest.position;
      const assignable = welcome.autoRoleIds
        .slice(0, 5)
        .map((id) => member.guild.roles.cache.get(id))
        .filter(
          (role): role is NonNullable<typeof role> =>
            role !== undefined && !role.managed && role.position < botHighest,
        );

      for (const role of assignable) {
        await member.roles.add(role, "Matthew's Bot auto-role on join").catch((err) => {
          logWarn("Failed to assign auto-role", {
            guildId: member.guild.id,
            userId: member.id,
            roleId: role.id,
            error: err instanceof Error ? err.message : String(err),
          });
        });
      }
    }
  }

  // Send welcome message
  if (!welcome.enabled || !welcome.channelId) return;
  const channel = member.guild.channels.cache.get(welcome.channelId);
  if (!channel || !channel.isTextBased() || !("send" in channel)) return;

  const rendered = formatWelcomeText(welcome.message, {
    userId: member.id,
    username: member.displayName || member.user.username,
    serverName: member.guild.name,
    memberCount: member.guild.memberCount,
  });

  try {
    if (welcome.useEmbed) {
      const embed = new EmbedBuilder()
        .setTitle(`Welcome to ${member.guild.name}!`)
        .setDescription(rendered)
        .setColor(welcome.embedColor)
        .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
        .setFooter({ text: `Member #${member.guild.memberCount}` })
        .setTimestamp();

      await channel.send({
        content: `<@${member.id}>`,
        embeds: [embed],
        allowedMentions: { parse: [], users: [member.id] },
      });
    } else {
      await channel.send({
        content: rendered,
        allowedMentions: { parse: [], users: [member.id] },
      });
    }
  } catch (error) {
    logWarn("Failed to send welcome message", {
      guildId: member.guild.id,
      channelId: welcome.channelId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function handleGuildMemberRemove(
  member: GuildMember | PartialGuildMember,
  entry: CompanionGuildSyncEntry | null,
): Promise<void> {
  if (member.user?.bot || !entry) return;
  const welcome = entry.companion.welcome;
  if (!welcome.goodbyeEnabled || !welcome.goodbyeChannelId) return;

  const channel = member.guild.channels.cache.get(welcome.goodbyeChannelId);
  if (!channel || !channel.isTextBased() || !("send" in channel)) return;

  const rendered = formatWelcomeText(welcome.goodbyeMessage, {
    userId: member.id,
    username:
      member.displayName ??
      member.user?.globalName ??
      member.user?.username ??
      "A member",
    serverName: member.guild.name,
    memberCount: member.guild.memberCount,
  });

  try {
    await channel.send({
      content: rendered,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logWarn("Failed to send goodbye message", {
      guildId: member.guild.id,
      channelId: welcome.goodbyeChannelId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
