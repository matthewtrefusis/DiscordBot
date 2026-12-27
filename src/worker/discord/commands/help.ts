import { DISCORD_BUTTON_STYLES, DISCORD_PERMISSIONS } from "../../../shared/discord-constants";
import { getGuildConfig } from "../../db/guilds";
import { listCustomCommands } from "../../db/custom-commands";
import { hasGuildPermission } from "../../lib/discord-api";
import { embedMessage, type InteractionContext } from "../interaction-helpers";

export async function handleHelpCommand(ctx: InteractionContext): Promise<Response> {
  const origin = new URL(ctx.requestUrl).origin;
  const config = ctx.guildId ? await getGuildConfig(ctx.env.DB, ctx.guildId) : null;
  const customCommands =
    ctx.guildId && config?.modules.customCommands !== false
      ? await listCustomCommands(ctx.env.DB, ctx.guildId)
      : [];

  const isManager = hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MANAGE_GUILD);
  const isMod =
    isManager ||
    hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MODERATE_MEMBERS);

  const fields: Record<string, unknown>[] = [
    { name: "General", value: "`/ping` `/help`", inline: false },
  ];

  if (isManager && (!config || config.modules.streams)) {
    fields.push({
      name: "Stream & Video Alerts",
      value: "`/stream list` `/stream test` `/stream pause` `/stream resume`",
      inline: false,
    });
  }
  if (!config || config.modules.tickets) {
    fields.push({
      name: "Support Tickets",
      value: isMod
        ? "`/ticket open` `/ticket close` `/ticket add` `/ticket remove`"
        : "`/ticket open` `/ticket close`",
      inline: false,
    });
  }
  if (!config || config.modules.reports) {
    fields.push({
      name: "Reports",
      value: "`/report` · Right-click any message → **Report Message**",
      inline: false,
    });
  }
  if (isMod && (!config || config.modules.moderation)) {
    fields.push({
      name: "Moderation",
      value: "`/mod warn` `/mod timeout` `/mod untimeout` `/mod kick` `/mod ban` `/mod unban` `/mod purge` `/mod cases`",
      inline: false,
    });
  }
  if (config?.companion.tempVoice.enabled && config.companion.tempVoice.lobbyChannelId) {
    fields.push({
      name: "Voice Rooms",
      value: `Join <#${config.companion.tempVoice.lobbyChannelId}> to create your own temporary voice channel.`,
      inline: false,
    });
  }
  if (!config || config.modules.faqs) {
    fields.push({ name: "FAQs", value: "`/faq`", inline: false });
  }
  if (!config || config.modules.polls) {
    fields.push({ name: "Polls", value: "`/poll`", inline: false });
  }
  if (customCommands.length > 0) {
    fields.push({
      name: `Custom Commands (${customCommands.length})`,
      value: customCommands.map((c) => `\`/${c.name}\``).join(" "),
      inline: false,
    });
  }

  return embedMessage(
    {
      title: "Matthew's Bot · Help",
      description: "Here are the commands available to you in this server.",
      color: 0x6366f1,
      fields,
      footer: {
        text: isManager
          ? "Showing all member, moderator, and server manager commands."
          : isMod
            ? "Showing member and moderator commands."
            : "Need help? Open a ticket or use /faq.",
      },
    },
    {
      ephemeral: true,
      ...(isManager
        ? {
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 2,
                    style: DISCORD_BUTTON_STYLES.LINK,
                    label: "Open Web Dashboard",
                    url: origin,
                  },
                ],
              },
            ],
          }
        : {}),
    },
  );
}
