import { DISCORD_BUTTON_STYLES } from "../../../shared/discord-constants";
import { getGuildConfig } from "../../db/guilds";
import { listCustomCommands } from "../../db/custom-commands";
import { embedMessage, type InteractionContext } from "../interaction-helpers";

export async function handleHelpCommand(ctx: InteractionContext): Promise<Response> {
  const origin = new URL(ctx.requestUrl).origin;
  const config = ctx.guildId ? await getGuildConfig(ctx.env.DB, ctx.guildId) : null;
  const customCommands =
    ctx.guildId && config?.modules.customCommands !== false
      ? await listCustomCommands(ctx.env.DB, ctx.guildId)
      : [];

  const fields: Record<string, unknown>[] = [
    { name: "General", value: "`/ping` `/help`", inline: false },
  ];

  if (!config || config.modules.streams) {
    fields.push({
      name: "Stream & Video Alerts",
      value: "`/stream list` `/stream test` `/stream pause` `/stream resume`",
      inline: false,
    });
  }
  if (!config || config.modules.tickets) {
    fields.push({
      name: "Support Tickets",
      value: "`/ticket open` `/ticket close` `/ticket add` `/ticket remove`",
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
  if (!config || config.modules.moderation) {
    fields.push({
      name: "Moderation",
      value: "`/mod warn` `/mod timeout` `/mod untimeout` `/mod kick` `/mod ban` `/mod unban` `/mod purge` `/mod cases`",
      inline: false,
    });
  }
  if (!config || config.modules.faqs) {
    fields.push({ name: "Knowledge Base", value: "`/faq`", inline: false });
  }
  if (!config || config.modules.polls) {
    fields.push({ name: "Polls", value: "`/poll` (native Discord poll)", inline: false });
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
      title: "Matthew's Bot · Control Deck",
      description:
        "Manage stream alerts, multi-category ticket panels, embeds, role panels, FAQs, and custom slash commands from the web dashboard.",
      color: 0x6366f1,
      fields,
      footer: { text: "Modules disabled in the dashboard are hidden here." },
    },
    {
      ephemeral: true,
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
    },
  );
}
