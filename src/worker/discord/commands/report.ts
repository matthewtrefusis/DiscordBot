import { getGuildConfig } from "../../db/guilds";
import { createReport, updateReportAlertMessage } from "../../db/reports";
import { sendChannelMessage } from "../../lib/discord-api";
import { formatReportEmbed } from "../../lib/discord-format";
import { errorMessage, logError } from "../../lib/logger";
import {
  ephemeralMessage,
  getInteractionOptions,
  getResolvedUser,
  isRecord,
  readOption,
  type InteractionContext,
} from "../interaction-helpers";

export async function submitReportRecord(
  ctx: InteractionContext,
  input: {
    reason: string;
    targetUserId?: string | null;
    targetUserTag?: string | null;
    messageLink?: string | null;
  },
): Promise<Response> {
  if (!ctx.guildId) {
    return ephemeralMessage("Reports can only be submitted inside a server.");
  }
  const config = await getGuildConfig(ctx.env.DB, ctx.guildId);
  if (!config.modules.reports) {
    return ephemeralMessage("Member reports are currently disabled on this server.");
  }

  const report = await createReport(ctx.env.DB, {
    guildId: ctx.guildId,
    reporterId: ctx.userId,
    reporterTag: ctx.userTag,
    targetUserId: input.targetUserId ?? null,
    targetUserTag: input.targetUserTag ?? null,
    messageLink: input.messageLink ?? null,
    reason: input.reason.slice(0, 1000),
  });

  if (config.reportsChannelId && ctx.env.DISCORD_BOT_TOKEN) {
    try {
      const posted = await sendChannelMessage(
        ctx.env.DISCORD_BOT_TOKEN,
        config.reportsChannelId,
        formatReportEmbed(report),
      );
      await updateReportAlertMessage(
        ctx.env.DB,
        ctx.guildId,
        report.id,
        config.reportsChannelId,
        posted.id,
      );
    } catch (error) {
      logError("Could not post report alert to Discord", {
        guildId: ctx.guildId,
        reportId: report.id,
        error: errorMessage(error),
      });
    }
  }

  return ephemeralMessage(
    `Your report (\`${report.id.slice(0, 8)}\`) has been sent to the moderation team.`,
  );
}

export async function handleReportCommand(ctx: InteractionContext): Promise<Response> {
  const options = getInteractionOptions(ctx.interaction);
  const reasonRaw = readOption(options, "reason");
  const targetUserRaw = readOption(options, "user");
  const messageLinkRaw = readOption(options, "message_link");

  if (typeof reasonRaw !== "string" || reasonRaw.trim().length < 3) {
    return ephemeralMessage("Provide a clear reason (at least 3 characters).");
  }

  const targetUserId = typeof targetUserRaw === "string" ? targetUserRaw : null;
  const targetUser = targetUserId ? getResolvedUser(ctx.interaction, targetUserId) : null;
  const messageLink =
    typeof messageLinkRaw === "string" && messageLinkRaw.trim().length > 0
      ? messageLinkRaw.trim().slice(0, 300)
      : null;

  return submitReportRecord(ctx, {
    reason: reasonRaw.trim(),
    targetUserId,
    targetUserTag: targetUser ? (targetUser.global_name ?? targetUser.username) : null,
    messageLink,
  });
}

export function handleReportMessageContextMenu(
  ctx: InteractionContext,
): Response {
  const data = isRecord(ctx.interaction.data) ? ctx.interaction.data : null;
  const targetMessageId =
    data && typeof data.target_id === "string" ? data.target_id : "";
  const resolved = data && isRecord(data.resolved) ? data.resolved : null;
  const messages = resolved && isRecord(resolved.messages) ? resolved.messages : null;
  const targetMsg =
    messages && targetMessageId && isRecord(messages[targetMessageId])
      ? messages[targetMessageId]
      : null;
  const author = targetMsg && isRecord(targetMsg.author) ? targetMsg.author : null;
  const targetUserId =
    author && typeof author.id === "string" ? author.id : "0";
  const channelId = ctx.channelId ?? "0";

  return Response.json({
    type: 9,
    data: {
      custom_id: `report:modal:${channelId}:${targetMessageId}:${targetUserId}`,
      title: "Report Message to Moderators",
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: "reason",
              style: 2,
              label: "Why are you reporting this message?",
              min_length: 3,
              max_length: 1000,
              required: true,
              placeholder: "Harassment, spam, scam link, etc.",
            },
          ],
        },
      ],
    },
  });
}
