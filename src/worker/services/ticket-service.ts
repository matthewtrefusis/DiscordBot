import { DISCORD_PERMISSIONS } from "../../shared/discord-constants";
import type { Ticket } from "../../shared/types";
import { getGuildConfig } from "../db/guilds";
import {
  claimTicket,
  closeTicket,
  createTicket,
  deleteTicket,
  findOpenTicketForUser,
} from "../db/tickets";
import type { AppEnv } from "../env";
import {
  DiscordApiError,
  createGuildChannel,
  deleteChannel,
  editChannelMessage,
  getBotUser,
  getChannel,
  getChannelMessages,
  putChannelPermission,
  sendChannelMessage,
  sendChannelMessageWithFile,
} from "../lib/discord-api";
import { formatTicketControlsMessage } from "../lib/discord-format";
import { errorMessage, logError } from "../lib/logger";

const OWNER_ALLOW = (
  DISCORD_PERMISSIONS.VIEW_CHANNEL |
  DISCORD_PERMISSIONS.SEND_MESSAGES |
  DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY |
  DISCORD_PERMISSIONS.ATTACH_FILES
).toString();

const STAFF_ALLOW = (
  DISCORD_PERMISSIONS.VIEW_CHANNEL |
  DISCORD_PERMISSIONS.SEND_MESSAGES |
  DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY |
  DISCORD_PERMISSIONS.ATTACH_FILES |
  DISCORD_PERMISSIONS.MANAGE_MESSAGES
).toString();

const BOT_ALLOW = (
  DISCORD_PERMISSIONS.VIEW_CHANNEL |
  DISCORD_PERMISSIONS.SEND_MESSAGES |
  DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY |
  DISCORD_PERMISSIONS.MANAGE_CHANNELS |
  DISCORD_PERMISSIONS.EMBED_LINKS |
  DISCORD_PERMISSIONS.ATTACH_FILES
).toString();

function sanitizeChannelSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "member"
  );
}

export async function openTicketChannel(
  env: AppEnv,
  input: {
    guildId: string;
    openerId: string;
    openerTag: string;
    subject?: string;
    details?: string;
    category?: string;
  },
): Promise<{ ok: true; ticket: Ticket } | { ok: false; error: string }> {
  if (!env.DISCORD_BOT_TOKEN) {
    return { ok: false, error: "Bot token is not configured." };
  }
  const config = await getGuildConfig(env.DB, input.guildId);
  if (!config.modules.tickets) {
    return { ok: false, error: "Support tickets are disabled on this server." };
  }
  if (!config.ticketCategoryId) {
    return {
      ok: false,
      error: "Tickets are not configured yet. Ask an admin to pick a ticket category in the dashboard.",
    };
  }

  const existing = await findOpenTicketForUser(
    env.DB,
    input.guildId,
    input.openerId,
  );
  if (existing) {
    return {
      ok: false,
      error: `You already have an open ticket: <#${existing.channelId}>`,
    };
  }

  const [botUser, categoryChannel] = await Promise.all([
    getBotUser(env.DISCORD_BOT_TOKEN),
    getChannel(env.DISCORD_BOT_TOKEN, config.ticketCategoryId),
  ]);

  const existingOverwrites = categoryChannel.permission_overwrites ?? [];
  const everyone = existingOverwrites.find(
    (ow) => ow.id === input.guildId && ow.type === 0,
  );
  const everyoneAllow = everyone ? BigInt(everyone.allow) : 0n;
  const everyoneDeny = everyone ? BigInt(everyone.deny) : 0n;

  const overwrites = [
    ...existingOverwrites.filter(
      (ow) =>
        !(ow.id === input.guildId && ow.type === 0) &&
        ow.id !== input.openerId &&
        ow.id !== botUser.id &&
        ow.id !== config.ticketStaffRoleId,
    ),
    {
      id: input.guildId,
      type: 0,
      allow: (everyoneAllow & ~DISCORD_PERMISSIONS.VIEW_CHANNEL).toString(),
      deny: (everyoneDeny | DISCORD_PERMISSIONS.VIEW_CHANNEL).toString(),
    },
    ...(config.ticketStaffRoleId
      ? [
          {
            id: config.ticketStaffRoleId,
            type: 0,
            allow: STAFF_ALLOW,
            deny: "0",
          },
        ]
      : []),
    { id: input.openerId, type: 1, allow: OWNER_ALLOW, deny: "0" },
    { id: botUser.id, type: 1, allow: BOT_ALLOW, deny: "0" },
  ];

  const cleanCategory =
    input.category && input.category !== "general"
      ? sanitizeChannelSlug(input.category).slice(0, 20)
      : null;
  const categoryLabel = cleanCategory
    ? cleanCategory
        .split("-")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ")
    : null;
  const rawSubject = input.subject?.trim() || "Support Request";
  const subject = (
    categoryLabel ? `[${categoryLabel}] ${rawSubject}` : rawSubject
  ).slice(0, 100);
  const channelName = cleanCategory
    ? `ticket-${cleanCategory}-${sanitizeChannelSlug(input.openerTag)}`
    : `ticket-${sanitizeChannelSlug(input.openerTag)}`;

  const channel = await createGuildChannel(env.DISCORD_BOT_TOKEN, input.guildId, {
    name: channelName.slice(0, 100),
    type: 0,
    parent_id: config.ticketCategoryId,
    permission_overwrites: overwrites,
  });

  let ticket: Ticket;
  try {
    ticket = await createTicket(env.DB, {
      guildId: input.guildId,
      channelId: channel.id,
      openerId: input.openerId,
      openerTag: input.openerTag,
      subject,
    });
  } catch (error) {
    // Roll back channel if D1 insert fails
    await deleteChannel(env.DISCORD_BOT_TOKEN, channel.id).catch((delErr) => {
      logError("Failed to roll back ticket channel", {
        channelId: channel.id,
        error: errorMessage(delErr),
      });
    });
    throw error;
  }

  await sendChannelMessage(
    env.DISCORD_BOT_TOKEN,
    channel.id,
    formatTicketControlsMessage(ticket, input.details),
  );

  return { ok: true, ticket };
}

export async function claimTicketRecord(
  env: AppEnv,
  guildId: string,
  ticketId: string,
  staffId: string,
  staffTag: string,
): Promise<Ticket | null> {
  return claimTicket(env.DB, guildId, ticketId, staffId, staffTag);
}

function renderTranscriptMarkdown(
  ticket: Ticket,
  closedByTag: string,
  messages: Awaited<ReturnType<typeof getChannelMessages>>,
): string {
  const ordered = Array.isArray(messages) ? [...messages].reverse() : [];
  const lines = [
    `# Ticket Transcript · ${ticket.subject}`,
    "",
    `- **Ticket ID:** \`${ticket.id}\``,
    `- **Channel ID:** \`${ticket.channelId}\``,
    `- **Opened by:** ${ticket.openerTag} (\`${ticket.openerId}\`)`,
    `- **Claimed by:** ${ticket.claimedByTag ?? "Unclaimed"}`,
    `- **Closed by:** ${closedByTag}`,
    `- **Opened at:** ${new Date(ticket.createdAt).toISOString()}`,
    `- **Closed at:** ${new Date().toISOString()}`,
    `- **Messages captured:** ${ordered.length} (most recent 100)`,
    "",
    "---",
    "",
  ];

  for (const msg of ordered) {
    const author = msg.author?.global_name ?? msg.author?.username ?? "Unknown";
    const ts = msg.timestamp ? new Date(msg.timestamp).toISOString() : "";
    lines.push(`### ${author} · ${ts}`);
    if (msg.content) {
      lines.push(msg.content);
    }
    if (msg.attachments && msg.attachments.length > 0) {
      for (const att of msg.attachments) {
        lines.push(`- Attachment: ${att.filename ?? "file"} (${att.url})`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

export async function closeTicketChannel(
  env: AppEnv,
  ticket: Ticket,
  closedByTag: string,
  controlMessageId?: string,
): Promise<Ticket> {
  if (!env.DISCORD_BOT_TOKEN) {
    throw new Error("DISCORD_BOT_TOKEN is not configured.");
  }

  const config = await getGuildConfig(env.DB, ticket.guildId);
  const messages = await getChannelMessages(
    env.DISCORD_BOT_TOKEN,
    ticket.channelId,
    100,
  ).catch((err) => {
    logError("Could not read ticket messages for transcript", {
      ticketId: ticket.id,
      error: errorMessage(err),
    });
    return [];
  });

  const markdown = renderTranscriptMarkdown(ticket, closedByTag, messages);
  const filename = `ticket-${sanitizeChannelSlug(ticket.subject)}-${ticket.id.slice(0, 8)}.md`;

  // Upload transcript directly to Discord — zero transcript bytes stored in Cloudflare!
  const targetLogChannelId = config.ticketLogChannelId ?? ticket.channelId;
  await sendChannelMessageWithFile(
    env.DISCORD_BOT_TOKEN,
    targetLogChannelId,
    {
      embeds: [
        {
          title: `Ticket Closed · ${ticket.subject}`,
          description: `Transcript uploaded directly to Discord (${messages.length} messages).`,
          color: 0x64748b,
          fields: [
            { name: "Opened by", value: `<@${ticket.openerId}>`, inline: true },
            { name: "Closed by", value: closedByTag, inline: true },
            { name: "Channel", value: `<#${ticket.channelId}>`, inline: true },
          ],
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: [] },
    },
    {
      filename,
      content: markdown,
      contentType: "text/markdown; charset=utf-8",
    },
  ).catch((err) => {
    logError("Failed to upload ticket transcript to Discord", {
      ticketId: ticket.id,
      targetLogChannelId,
      error: errorMessage(err),
    });
  });

  await putChannelPermission(
    env.DISCORD_BOT_TOKEN,
    ticket.channelId,
    ticket.openerId,
    {
      type: 1,
      allow: (
        DISCORD_PERMISSIONS.VIEW_CHANNEL | DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY
      ).toString(),
      deny: DISCORD_PERMISSIONS.SEND_MESSAGES.toString(),
    },
  ).catch((err) => {
    logError("Failed to lock ticket channel permissions", {
      ticketId: ticket.id,
      error: errorMessage(err),
    });
  });

  const updated = (await closeTicket(env.DB, ticket.guildId, ticket.id)) ?? {
    ...ticket,
    status: "closed" as const,
    closedAt: Date.now(),
  };

  if (controlMessageId) {
    await editChannelMessage(
      env.DISCORD_BOT_TOKEN,
      ticket.channelId,
      controlMessageId,
      formatTicketControlsMessage(updated),
    ).catch(() => {});
  } else {
    await sendChannelMessage(
      env.DISCORD_BOT_TOKEN,
      ticket.channelId,
      formatTicketControlsMessage(updated),
    ).catch(() => {});
  }

  return updated;
}

export async function deleteTicketChannel(
  env: AppEnv,
  ticket: Ticket,
  deletedByTag?: string,
): Promise<void> {
  if (!env.DISCORD_BOT_TOKEN) {
    throw new Error("DISCORD_BOT_TOKEN is not configured.");
  }
  if (ticket.status !== "closed") {
    throw new Error("Only closed tickets can be deleted.");
  }

  const reason = deletedByTag
    ? `Closed ticket deleted by ${deletedByTag}`
    : "Closed ticket deleted";

  try {
    await deleteChannel(env.DISCORD_BOT_TOKEN, ticket.channelId, reason);
  } catch (error) {
    if (error instanceof DiscordApiError && error.status === 404) {
      // Channel was already deleted manually in Discord; still clean up D1 row.
    } else {
      throw error;
    }
  }

  await deleteTicket(env.DB, ticket.guildId, ticket.id);
}
