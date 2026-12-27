import { DISCORD_PERMISSIONS } from "../../shared/discord-constants";
import { createModerationCase } from "../db/moderation";
import {
  DiscordApiError,
  editChannel,
  editChannelMessage,
  getChannel,
  getGuild,
  hasGuildPermission,
  sendDirectMessage,
  sendInteractionFollowup,
  timeoutMember,
  unbanMember,
} from "../lib/discord-api";
import {
  formatAppealDecisionDm,
  formatAppealResolvedMessage,
} from "../lib/discord-format";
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

  const appealReviewMatch =
    /^appeal:review:(unban|untimeout|approve|deny):(\d{17,20}):([A-Z0-9]{6,12}):(\d{1,20})$/.exec(
      customId,
    );
  if (appealReviewMatch) {
    const [, rawAction, targetUserId, appealId, msgId] = appealReviewMatch;
    const action = rawAction as "unban" | "untimeout" | "approve" | "deny";
    const allowed =
      action === "unban"
        ? hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.BAN_MEMBERS)
        : action === "untimeout"
          ? hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MODERATE_MEMBERS)
          : hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MODERATE_MEMBERS) ||
            hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.BAN_MEMBERS) ||
            hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MANAGE_GUILD);
    if (!allowed) {
      return ephemeralMessage("You no longer have permission to review this appeal.");
    }

    const botToken = ctx.env.DISCORD_BOT_TOKEN;
    const appId =
      typeof ctx.interaction.application_id === "string"
        ? ctx.interaction.application_id
        : null;
    const token =
      typeof ctx.interaction.token === "string" ? ctx.interaction.token : null;
    if (!botToken || !appId || !token) {
      return ephemeralMessage("Bot configuration or follow-up token is missing.");
    }

    const note = getModalFieldValue(ctx.interaction, "note").slice(0, 500);
    const msg = isRecord(ctx.interaction.message) ? ctx.interaction.message : null;
    const existingEmbed =
      msg && Array.isArray(msg.embeds) && isRecord(msg.embeds[0])
        ? msg.embeds[0]
        : undefined;
    const interactionGuildName =
      isRecord(ctx.interaction.guild) && typeof ctx.interaction.guild.name === "string"
        ? ctx.interaction.guild.name
        : null;

    ctx.ctx.waitUntil(
      (async () => {
        try {
          let actionNote = "";
          let caseNumber: number | null = null;

          if (action === "unban") {
            let alreadyUnbanned = false;
            try {
              await unbanMember(
                botToken,
                ctx.guildId!,
                targetUserId,
                `Appeal #${appealId} approved by ${ctx.userTag}`,
              );
            } catch (error) {
              if (error instanceof DiscordApiError && error.status === 404) {
                alreadyUnbanned = true;
                actionNote = " User was already unbanned.";
              } else {
                throw error;
              }
            }
            if (!alreadyUnbanned) {
              const c = await createModerationCase(ctx.env.DB, {
                guildId: ctx.guildId!,
                action: "unban",
                targetId: targetUserId,
                moderatorId: ctx.userId,
                moderatorTag: ctx.userTag,
                reason: note
                  ? `Appeal #${appealId} approved: ${note.slice(0, 350)}`
                  : `Appeal #${appealId} approved`,
              });
              caseNumber = c.caseNumber;
            }
          } else if (action === "untimeout") {
            let notInServer = false;
            try {
              await timeoutMember(
                botToken,
                ctx.guildId!,
                targetUserId,
                null,
                `Appeal #${appealId} approved by ${ctx.userTag}`,
              );
            } catch (error) {
              if (error instanceof DiscordApiError && error.status === 404) {
                notInServer = true;
                actionNote = " User is no longer in the server.";
              } else {
                throw error;
              }
            }
            if (!notInServer) {
              const c = await createModerationCase(ctx.env.DB, {
                guildId: ctx.guildId!,
                action: "untimeout",
                targetId: targetUserId,
                moderatorId: ctx.userId,
                moderatorTag: ctx.userTag,
                reason: note
                  ? `Appeal #${appealId} approved: ${note.slice(0, 350)}`
                  : `Appeal #${appealId} approved`,
              });
              caseNumber = c.caseNumber;
            }
          }

          const resolvedGuildName =
            interactionGuildName ??
            (await getGuild(botToken, ctx.guildId!).catch(() => null))?.name ??
            "this server";

          let dmSent = true;
          await sendDirectMessage(
            botToken,
            targetUserId,
            formatAppealDecisionDm({
              guildName: resolvedGuildName,
              appealId,
              action,
              note,
            }) as unknown as Record<string, unknown>,
          ).catch(() => {
            dmSent = false;
          });

          if (msgId !== "0" && ctx.channelId) {
            await editChannelMessage(
              botToken,
              ctx.channelId,
              msgId,
              formatAppealResolvedMessage({
                existingEmbed,
                appealId,
                targetUserId,
                action,
                moderatorId: ctx.userId,
                moderatorTag: ctx.userTag,
                note,
              }) as unknown as Record<string, unknown>,
            ).catch(() => {});
          }

          const verbMap = {
            unban: "Approved & unbanned",
            untimeout: "Approved & removed timeout for",
            approve: "Approved appeal for",
            deny: "Denied appeal for",
          } as const;
          const caseSuffix = caseNumber ? ` (**Case #${caseNumber}**)` : "";
          const dmSuffix = dmSent
            ? " Decision DM sent."
            : " Could not DM user (DMs may be closed).";

          await sendInteractionFollowup(appId, token, {
            content: `${verbMap[action]} <@${targetUserId}> (**#${appealId}**)${caseSuffix}.${actionNote}${dmSuffix}`,
            flags: 64,
            allowed_mentions: { parse: [] },
          });
        } catch (error) {
          await sendInteractionFollowup(appId, token, {
            content: `Could not complete appeal review: ${errorMessage(error)}`,
            flags: 64,
            allowed_mentions: { parse: [] },
          }).catch(() => {});
        }
      })(),
    );
    return deferredEphemeral();
  }

  return ephemeralMessage("This form submission is not supported.");
}
