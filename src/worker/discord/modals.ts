import { DISCORD_PERMISSIONS } from "../../shared/discord-constants";
import {
  editChannel,
  getChannel,
  hasGuildPermission,
  sendInteractionFollowup,
} from "../lib/discord-api";
import { errorMessage } from "../lib/logger";
import { openTicketChannel } from "../services/ticket-service";
import { submitReportRecord } from "./commands/report";
import {
  deferredEphemeral,
  ephemeralMessage,
  getModalFieldValue,
  isRecord,
  type InteractionContext,
} from "./interaction-helpers";

export async function handleModalSubmit(
  ctx: InteractionContext,
): Promise<Response> {
  const data = isRecord(ctx.interaction.data) ? ctx.interaction.data : null;
  const customId = data && typeof data.custom_id === "string" ? data.custom_id : "";

  if (!ctx.guildId) {
    return ephemeralMessage("This form can only be submitted inside a server.");
  }

  const ticketModalMatch =
    customId === "ticket:modal"
      ? ["ticket:modal", "general"]
      : /^ticket:modal:([a-z0-9-]{1,24})$/.exec(customId);
  if (ticketModalMatch) {
    const category = ticketModalMatch[1] ?? "general";
    const subject = getModalFieldValue(ctx.interaction, "subject");
    const details = getModalFieldValue(ctx.interaction, "details");
    const appId =
      typeof ctx.interaction.application_id === "string"
        ? ctx.interaction.application_id
        : null;
    const token =
      typeof ctx.interaction.token === "string" ? ctx.interaction.token : null;
    if (!appId || !token) return ephemeralMessage("Missing follow-up token.");

    ctx.ctx.waitUntil(
      (async () => {
        try {
          const result = await openTicketChannel(ctx.env, {
            guildId: ctx.guildId!,
            openerId: ctx.userId,
            openerTag: ctx.userTag,
            subject: subject || "Support Request",
            details: details || undefined,
            category,
          });
          await sendInteractionFollowup(appId, token, {
            content: result.ok
              ? `Created your private support ticket: <#${result.ticket.channelId}>`
              : result.error,
            flags: 64,
            allowed_mentions: { parse: [] },
          });
        } catch (error) {
          await sendInteractionFollowup(appId, token, {
            content: `Could not open ticket: ${errorMessage(error)}`,
            flags: 64,
            allowed_mentions: { parse: [] },
          });
        }
      })(),
    );
    return deferredEphemeral();
  }

  const reportMatch = /^report:modal:(\d{1,20}):(\d{1,20}):(\d{1,20})$/.exec(
    customId,
  );
  if (reportMatch) {
    const [, channelId, messageId, targetUserId] = reportMatch;
    const reason = getModalFieldValue(ctx.interaction, "reason");
    if (reason.length < 3) {
      return ephemeralMessage("Provide a clear reason (at least 3 characters).");
    }
    const messageLink =
      channelId !== "0" && messageId !== "0"
        ? `https://discord.com/channels/${ctx.guildId}/${channelId}/${messageId}`
        : null;
    return submitReportRecord(ctx, {
      reason,
      targetUserId: targetUserId !== "0" ? targetUserId : null,
      messageLink,
    });
  }

  const tvcModalMatch = /^tvc:modal:(rename|limit):(\d{17,20})$/.exec(customId);
  if (tvcModalMatch) {
    const [, action, ownerId] = tvcModalMatch;
    const isAllowed =
      ctx.userId === ownerId ||
      hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MANAGE_CHANNELS) ||
      hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MANAGE_GUILD);
    if (!isAllowed) {
      return ephemeralMessage("Only the voice room owner or a moderator can update this channel.");
    }
    if (!ctx.channelId || !ctx.env.DISCORD_BOT_TOKEN) {
      return ephemeralMessage("Voice channel controls are unavailable right now.");
    }
    try {
      const ch = await getChannel(ctx.env.DISCORD_BOT_TOKEN, ctx.channelId);
      if (ch.type !== 2) {
        return ephemeralMessage("This control can only be used inside a voice channel.");
      }
      if (action === "rename") {
        const name = getModalFieldValue(ctx.interaction, "name").slice(0, 80);
        if (!name) return ephemeralMessage("Enter a valid voice channel name.");
        await editChannel(
          ctx.env.DISCORD_BOT_TOKEN,
          ctx.channelId,
          { name },
          `Renamed by ${ctx.userTag}`,
        );
        return ephemeralMessage(`Renamed your voice channel to **${name}**.`);
      }

      const rawLimit = getModalFieldValue(ctx.interaction, "limit");
      const limit = Number(rawLimit);
      if (!/^\d{1,2}$/.test(rawLimit) || !Number.isInteger(limit) || limit < 0 || limit > 99) {
        return ephemeralMessage("Enter a whole number between **0** (unlimited) and **99**.");
      }
      await editChannel(
        ctx.env.DISCORD_BOT_TOKEN,
        ctx.channelId,
        { user_limit: limit },
        `User limit updated by ${ctx.userTag}`,
      );
      return ephemeralMessage(
        limit === 0
          ? "Removed the user limit (**unlimited**)."
          : `Set the voice user limit to **${limit}**.`,
      );
    } catch (error) {
      return ephemeralMessage(`Could not update voice channel: ${errorMessage(error)}`);
    }
  }

  return ephemeralMessage("This form submission is not supported.");
}
