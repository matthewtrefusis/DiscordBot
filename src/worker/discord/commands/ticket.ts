import { DISCORD_PERMISSIONS } from "../../../shared/discord-constants";
import { getGuildConfig } from "../../db/guilds";
import { getTicketByChannel } from "../../db/tickets";
import {
  deleteChannelPermission,
  putChannelPermission,
  sendInteractionFollowup,
} from "../../lib/discord-api";
import { errorMessage } from "../../lib/logger";
import { closeTicketChannel, openTicketChannel } from "../../services/ticket-service";
import {
  deferredEphemeral,
  ephemeralMessage,
  getSubcommand,
  isTicketStaff,
  readOption,
  type InteractionContext,
} from "../interaction-helpers";

const MEMBER_ALLOW = (
  DISCORD_PERMISSIONS.VIEW_CHANNEL |
  DISCORD_PERMISSIONS.SEND_MESSAGES |
  DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY |
  DISCORD_PERMISSIONS.ATTACH_FILES
).toString();

export async function handleTicketCommand(ctx: InteractionContext): Promise<Response> {
  if (!ctx.guildId || !ctx.channelId) {
    return ephemeralMessage("Tickets can only be used inside a server.");
  }
  const config = await getGuildConfig(ctx.env.DB, ctx.guildId);
  if (!config.modules.tickets) {
    return ephemeralMessage("Support tickets are disabled on this server.");
  }
  const sub = getSubcommand(ctx.interaction);
  if (!sub) {
    return ephemeralMessage("Choose a subcommand: `open`, `close`, `add`, or `remove`.");
  }

  const appId =
    typeof ctx.interaction.application_id === "string"
      ? ctx.interaction.application_id
      : null;
  const token =
    typeof ctx.interaction.token === "string" ? ctx.interaction.token : null;

  if (sub.name === "open") {
    if (!appId || !token) return ephemeralMessage("Missing follow-up token.");
    const subjectRaw = readOption(sub.options, "subject");
    const subject = typeof subjectRaw === "string" ? subjectRaw : undefined;

    ctx.ctx.waitUntil(
      (async () => {
        try {
          const result = await openTicketChannel(ctx.env, {
            guildId: ctx.guildId!,
            openerId: ctx.userId,
            openerTag: ctx.userTag,
            subject,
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
            content: `Could not create ticket: ${errorMessage(error)}`,
            flags: 64,
            allowed_mentions: { parse: [] },
          });
        }
      })(),
    );
    return deferredEphemeral();
  }

  const ticket = await getTicketByChannel(ctx.env.DB, ctx.channelId);
  if (!ticket || ticket.guildId !== ctx.guildId) {
    return ephemeralMessage("This command can only be used inside an active ticket channel.");
  }

  if (sub.name === "close") {
    if (ticket.status === "closed") {
      return ephemeralMessage("This ticket is already closed.");
    }
    if (ticket.openerId !== ctx.userId && !isTicketStaff(ctx, config.ticketStaffRoleId)) {
      return ephemeralMessage("Only the ticket creator or support staff can close this ticket.");
    }
    if (!appId || !token) return ephemeralMessage("Missing follow-up token.");

    ctx.ctx.waitUntil(
      (async () => {
        try {
          await closeTicketChannel(ctx.env, ticket, ctx.userTag);
          await sendInteractionFollowup(appId, token, {
            content: "Ticket closed. A Markdown transcript was uploaded directly to Discord.",
            flags: 64,
            allowed_mentions: { parse: [] },
          });
        } catch (error) {
          await sendInteractionFollowup(appId, token, {
            content: `Could not close ticket: ${errorMessage(error)}`,
            flags: 64,
            allowed_mentions: { parse: [] },
          });
        }
      })(),
    );
    return deferredEphemeral();
  }

  if (sub.name === "add" || sub.name === "remove") {
    if (!isTicketStaff(ctx, config.ticketStaffRoleId)) {
      return ephemeralMessage("Only support staff or server managers can modify ticket members.");
    }
    if (!ctx.env.DISCORD_BOT_TOKEN) {
      return ephemeralMessage("Bot token is not configured.");
    }
    const targetId = readOption(sub.options, "user");
    if (typeof targetId !== "string" || !/^\d{17,20}$/.test(targetId)) {
      return ephemeralMessage("Select a valid member.");
    }
    if (sub.name === "add") {
      await putChannelPermission(
        ctx.env.DISCORD_BOT_TOKEN,
        ticket.channelId,
        targetId,
        { type: 1, allow: MEMBER_ALLOW, deny: "0" },
      );
      return ephemeralMessage(`Added <@${targetId}> to this ticket.`);
    }
    await deleteChannelPermission(
      ctx.env.DISCORD_BOT_TOKEN,
      ticket.channelId,
      targetId,
    );
    return ephemeralMessage(`Removed <@${targetId}> from this ticket.`);
  }

  return ephemeralMessage("Unknown ticket subcommand.");
}
