import { DISCORD_PERMISSIONS } from "../../shared/discord-constants";
import type { ReportStatus } from "../../shared/types";
import { getGuildConfig } from "../db/guilds";
import { updateReportStatus } from "../db/reports";
import { getRolePanel } from "../db/role-panels";
import { getTicketById } from "../db/tickets";
import {
  addMemberRole,
  hasGuildPermission,
  removeMemberRole,
  sendInteractionFollowup,
} from "../lib/discord-api";
import {
  formatReportEmbed,
  formatTicketControlsMessage,
} from "../lib/discord-format";
import { errorMessage } from "../lib/logger";
import {
  claimTicketRecord,
  closeTicketChannel,
  deleteTicketChannel,
} from "../services/ticket-service";
import {
  deferredEphemeral,
  ephemeralMessage,
  isRecord,
  isTicketModerator,
  isTicketStaff,
  updateMessageReply,
  type InteractionContext,
} from "./interaction-helpers";

export async function handleComponentInteraction(
  ctx: InteractionContext,
): Promise<Response> {
  const data = isRecord(ctx.interaction.data) ? ctx.interaction.data : null;
  const customId = data && typeof data.custom_id === "string" ? data.custom_id : "";

  if (!ctx.guildId) {
    return ephemeralMessage("This button can only be used in a server.");
  }

  // Stateless ticket panel opener -> launches modal (supports optional category slug)
  const openMatch =
    customId === "ticket:open"
      ? ["ticket:open", "general"]
      : /^ticket:open:([a-z0-9-]{1,24})$/.exec(customId);
  if (openMatch) {
    const category = openMatch[1] ?? "general";
    const config = await getGuildConfig(ctx.env.DB, ctx.guildId);
    if (!config.modules.tickets) {
      return ephemeralMessage("Support tickets are currently disabled.");
    }
    const categoryTitle =
      category === "general"
        ? "Support"
        : category
            .split("-")
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(" ");
    return Response.json({
      type: 9,
      data: {
        custom_id: `ticket:modal:${category}`,
        title: `Open ${categoryTitle} Ticket`.slice(0, 45),
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "subject",
                style: 1,
                label: "Subject",
                min_length: 2,
                max_length: 100,
                required: true,
                placeholder: "Short summary of your issue",
              },
            ],
          },
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: "details",
                style: 2,
                label: "Details",
                min_length: 5,
                max_length: 1000,
                required: false,
                placeholder: "Share any helpful context for staff.",
              },
            ],
          },
        ],
      },
    });
  }

  // Ticket claim / close / delete
  const ticketMatch = /^ticket:(claim|close|delete):([0-9a-f-]{36})$/.exec(customId);
  if (ticketMatch) {
    const [, action, ticketId] = ticketMatch;
    const config = await getGuildConfig(ctx.env.DB, ctx.guildId);
    if (!config.modules.tickets) {
      return ephemeralMessage("Support tickets are disabled.");
    }
    const ticket = await getTicketById(ctx.env.DB, ctx.guildId, ticketId);
    if (!ticket) {
      return ephemeralMessage("This ticket could not be found.");
    }

    if (action === "delete") {
      if (!isTicketModerator(ctx, config.ticketStaffRoleId)) {
        return ephemeralMessage(
          "Only moderators or ticket staff can delete closed tickets.",
        );
      }
      if (ticket.status !== "closed") {
        return ephemeralMessage(
          "Only closed tickets can be deleted. Close the ticket first so its transcript is saved.",
        );
      }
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
            await deleteTicketChannel(ctx.env, ticket, ctx.userTag);
            await sendInteractionFollowup(appId, token, {
              content: "Closed ticket channel and record deleted.",
              flags: 64,
              allowed_mentions: { parse: [] },
            }).catch(() => {});
          } catch (error) {
            await sendInteractionFollowup(appId, token, {
              content: `Could not delete ticket: ${errorMessage(error)}`,
              flags: 64,
              allowed_mentions: { parse: [] },
            }).catch(() => {});
          }
        })(),
      );
      return deferredEphemeral();
    }

    if (ticket.status === "closed") {
      return ephemeralMessage("This ticket is already closed.");
    }

    if (action === "claim") {
      if (!isTicketStaff(ctx, config.ticketStaffRoleId)) {
        return ephemeralMessage("Only support staff or server managers can claim tickets.");
      }
      const updated = await claimTicketRecord(
        ctx.env,
        ctx.guildId,
        ticket.id,
        ctx.userId,
        ctx.userTag,
      );
      if (!updated) return ephemeralMessage("Ticket could not be claimed.");
      return updateMessageReply(
        formatTicketControlsMessage(updated) as unknown as Record<string, unknown>,
      );
    }

    if (ticket.openerId !== ctx.userId && !isTicketStaff(ctx, config.ticketStaffRoleId)) {
      return ephemeralMessage("Only the ticket creator or support staff can close this ticket.");
    }
    const appId =
      typeof ctx.interaction.application_id === "string"
        ? ctx.interaction.application_id
        : null;
    const token =
      typeof ctx.interaction.token === "string" ? ctx.interaction.token : null;
    const msg = isRecord(ctx.interaction.message) ? ctx.interaction.message : null;
    const msgId = msg && typeof msg.id === "string" ? msg.id : undefined;

    if (!appId || !token) return ephemeralMessage("Missing follow-up token.");
    ctx.ctx.waitUntil(
      (async () => {
        try {
          await closeTicketChannel(ctx.env, ticket, ctx.userTag, msgId);
          await sendInteractionFollowup(appId, token, {
            content: "Ticket closed. Transcript uploaded directly to Discord as a Markdown file.",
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

  // Report status triage buttons
  const reportMatch = /^report:status:([0-9a-f-]{36}):(reviewing|resolved|dismissed)$/.exec(
    customId,
  );
  if (reportMatch) {
    const [, reportId, status] = reportMatch;
    if (
      !hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MODERATE_MEMBERS) &&
      !hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MANAGE_GUILD)
    ) {
      return ephemeralMessage("You need Moderate Members or Manage Server permission.");
    }
    const updated = await updateReportStatus(ctx.env.DB, ctx.guildId, reportId, {
      status: status as ReportStatus,
      moderatorId: ctx.userId,
    });
    if (!updated) {
      return ephemeralMessage("This report is no longer in the active queue.");
    }
    return updateMessageReply(
      formatReportEmbed(updated) as unknown as Record<string, unknown>,
    );
  }

  // Self-assignable role button (strictly validated against D1 panel allowlist!)
  const roleMatch = /^role:([0-9a-f-]{36}):(\d{17,20})$/.exec(customId);
  if (roleMatch) {
    const [, panelId, roleId] = roleMatch;
    const config = await getGuildConfig(ctx.env.DB, ctx.guildId);
    if (!config.modules.rolePanels) {
      return ephemeralMessage("Role panels are currently disabled.");
    }
    const panel = await getRolePanel(ctx.env.DB, ctx.guildId, panelId);
    if (!panel) {
      return ephemeralMessage("This role panel is no longer active.");
    }
    const allowed = panel.roles.find((r) => r.roleId === roleId);
    if (!allowed) {
      return ephemeralMessage("That role is not configured on this panel.");
    }
    if (!ctx.env.DISCORD_BOT_TOKEN) {
      return ephemeralMessage("Bot token is not configured.");
    }

    const hasRole = ctx.memberRoles.includes(roleId);
    try {
      if (hasRole) {
        await removeMemberRole(
          ctx.env.DISCORD_BOT_TOKEN,
          ctx.guildId,
          ctx.userId,
          roleId,
        );
        return ephemeralMessage(`Removed the **${allowed.label}** role (<@&${roleId}>).`);
      }
      await addMemberRole(
        ctx.env.DISCORD_BOT_TOKEN,
        ctx.guildId,
        ctx.userId,
        roleId,
      );
      return ephemeralMessage(`Added the **${allowed.label}** role (<@&${roleId}>).`);
    } catch (error) {
      return ephemeralMessage(
        `Could not update your role. Ensure the bot has **Manage Roles** above <@&${roleId}>. (${errorMessage(error)})`,
      );
    }
  }

  return ephemeralMessage("This button interaction is not supported.");
}
