import { DISCORD_BUTTON_STYLES } from "../../shared/discord-constants";
import type {
  EmbedDraft,
  Report,
  RolePanel,
  Ticket,
} from "../../shared/types";

export type DiscordMessagePayload = {
  content?: string;
  embeds?: Record<string, unknown>[];
  components?: Record<string, unknown>[];
  allowed_mentions?: Record<string, unknown>;
  flags?: number;
};

export function buildDiscordEmbed(draft: EmbedDraft): {
  embeds: Record<string, unknown>[];
  components: Record<string, unknown>[];
} {
  const embed: Record<string, unknown> = {};
  if (draft.authorName) {
    embed.author = {
      name: draft.authorName,
      ...(draft.authorIconUrl ? { icon_url: draft.authorIconUrl } : {}),
    };
  }
  if (draft.title) embed.title = draft.title;
  if (draft.url) embed.url = draft.url;
  if (draft.description) embed.description = draft.description;
  if (draft.color !== undefined) embed.color = draft.color;
  if (draft.fields && draft.fields.length > 0) {
    embed.fields = draft.fields.map((field) => ({
      name: field.name,
      value: field.value,
      inline: Boolean(field.inline),
    }));
  }
  if (draft.thumbnailUrl) {
    embed.thumbnail = { url: draft.thumbnailUrl };
  }
  if (draft.imageUrl) {
    embed.image = { url: draft.imageUrl };
  }
  if (draft.footerText) {
    embed.footer = { text: draft.footerText };
  }
  if (draft.timestamp) {
    embed.timestamp = new Date().toISOString();
  }

  const embeds = Object.keys(embed).length > 0 ? [embed] : [];
  const components: Record<string, unknown>[] = [];
  if (draft.buttonLabel && draft.buttonUrl) {
    components.push({
      type: 1,
      components: [
        {
          type: 2,
          style: DISCORD_BUTTON_STYLES.LINK,
          label: draft.buttonLabel,
          url: draft.buttonUrl,
        },
      ],
    });
  }

  return { embeds, components };
}

export function renderStreamAlertTemplate(
  template: string,
  vars: {
    creator: string;
    title: string;
    url: string;
    platform: string;
    type: string;
  },
): string {
  return template.replace(
    /\{(creator|title|url|platform|type)\}/g,
    (_, key: keyof typeof vars) => vars[key] ?? "",
  );
}

function formatButtonEmoji(emoji: string | undefined): Record<string, unknown> | undefined {
  if (!emoji || emoji.trim().length === 0) return undefined;
  const trimmed = emoji.trim();
  const customMatch = /^<(a?):([a-zA-Z0-9_]+):(\d{17,20})>$/.exec(trimmed);
  if (customMatch) {
    return {
      id: customMatch[3],
      name: customMatch[2],
      ...(customMatch[1] === "a" ? { animated: true } : {}),
    };
  }
  return { name: trimmed };
}

export function formatTicketPanelMessage(panel: {
  title: string;
  description: string;
  buttonLabel?: string;
  buttons?: Array<{
    label: string;
    category: string;
    emoji?: string;
    style: 1 | 2 | 3 | 4;
  }>;
  color: number;
}): DiscordMessagePayload {
  const buttons =
    panel.buttons && panel.buttons.length > 0
      ? panel.buttons.slice(0, 5)
      : [
          {
            label: panel.buttonLabel ?? "Open Support Ticket",
            category: "general",
            style: DISCORD_BUTTON_STYLES.PRIMARY as 1,
          },
        ];

  return {
    embeds: [
      {
        title: panel.title,
        description: panel.description,
        color: panel.color,
        footer: {
          text:
            buttons.length > 1
              ? "Choose a category below to open a private ticket."
              : "Click the button below to open a private ticket.",
        },
      },
    ],
    components: [
      {
        type: 1,
        components: buttons.map((btn) => {
          const emojiObj = formatButtonEmoji(btn.emoji);
          return {
            type: 2,
            style: btn.style,
            label: btn.label,
            custom_id: `ticket:open:${btn.category}`,
            ...(emojiObj ? { emoji: emojiObj } : {}),
          };
        }),
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

export function formatTicketControlsMessage(
  ticket: Ticket,
  details?: string,
): DiscordMessagePayload {
  const isClosed = ticket.status === "closed";
  const statusLabel =
    ticket.status === "open"
      ? "Open"
      : ticket.status === "claimed"
        ? `Claimed by ${ticket.claimedByTag ?? "staff"}`
        : "Closed";

  const color =
    ticket.status === "open"
      ? 0x6366f1
      : ticket.status === "claimed"
        ? 0xf59e0b
        : 0x64748b;

  const embed: Record<string, unknown> = {
    title: `Support Ticket · ${ticket.subject}`,
    description:
      details && details.trim().length > 0
        ? details.trim().slice(0, 1500)
        : isClosed
          ? "This ticket is closed and its transcript has been archived. Moderators can delete this channel below."
          : "A staff member will respond shortly. Use the controls below to claim or close this ticket.",
    color,
    fields: [
      { name: "Opened by", value: `<@${ticket.openerId}>`, inline: true },
      { name: "Status", value: statusLabel, inline: true },
    ],
    timestamp: new Date(ticket.createdAt).toISOString(),
  };

  return {
    content: isClosed ? undefined : `<@${ticket.openerId}>`,
    embeds: [embed],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: DISCORD_BUTTON_STYLES.PRIMARY,
            label: ticket.status === "claimed" ? "Claimed" : "Claim",
            custom_id: `ticket:claim:${ticket.id}`,
            disabled: isClosed || ticket.status === "claimed",
          },
          {
            type: 2,
            style: isClosed ? DISCORD_BUTTON_STYLES.SECONDARY : DISCORD_BUTTON_STYLES.DANGER,
            label: isClosed ? "Closed" : "Close & Transcript",
            custom_id: `ticket:close:${ticket.id}`,
            disabled: isClosed,
          },
          ...(isClosed
            ? [
                {
                  type: 2,
                  style: DISCORD_BUTTON_STYLES.DANGER,
                  label: "Delete Ticket",
                  emoji: { name: "🗑️" },
                  custom_id: `ticket:delete:${ticket.id}`,
                },
              ]
            : []),
        ],
      },
    ],
    allowed_mentions: isClosed ? { parse: [] } : { parse: [], users: [ticket.openerId] },
  };
}

export function formatReportEmbed(report: Report): DiscordMessagePayload {
  const statusColors: Record<Report["status"], number> = {
    open: 0xef4444,
    reviewing: 0xf59e0b,
    resolved: 0x22c55e,
    dismissed: 0x64748b,
  };

  const fields: Record<string, unknown>[] = [
    { name: "Reporter", value: `<@${report.reporterId}> (${report.reporterTag})`, inline: true },
    { name: "Status", value: report.status.toUpperCase(), inline: true },
  ];
  if (report.targetUserId) {
    fields.push({
      name: "Reported User",
      value: `<@${report.targetUserId}>${report.targetUserTag ? ` (${report.targetUserTag})` : ""}`,
      inline: true,
    });
  }
  if (report.messageLink) {
    fields.push({
      name: "Message Link",
      value: report.messageLink,
      inline: false,
    });
  }
  if (report.moderatorNote) {
    fields.push({
      name: "Moderator Note",
      value: report.moderatorNote.slice(0, 1024),
      inline: false,
    });
  }

  return {
    embeds: [
      {
        title: `Member Report · ${report.id.slice(0, 8)}`,
        description: report.reason.slice(0, 2000),
        color: statusColors[report.status],
        fields,
        timestamp: new Date(report.createdAt).toISOString(),
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: DISCORD_BUTTON_STYLES.PRIMARY,
            label: "Reviewing",
            custom_id: `report:status:${report.id}:reviewing`,
            disabled: report.status === "reviewing",
          },
          {
            type: 2,
            style: DISCORD_BUTTON_STYLES.SUCCESS,
            label: "Resolve",
            custom_id: `report:status:${report.id}:resolved`,
            disabled: report.status === "resolved",
          },
          {
            type: 2,
            style: DISCORD_BUTTON_STYLES.SECONDARY,
            label: "Dismiss",
            custom_id: `report:status:${report.id}:dismissed`,
            disabled: report.status === "dismissed",
          },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

export function formatRolePanelMessage(panel: RolePanel): DiscordMessagePayload {
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < panel.roles.length; i += 5) {
    const slice = panel.roles.slice(i, i + 5);
    rows.push({
      type: 1,
      components: slice.map((item) => {
        const button: Record<string, unknown> = {
          type: 2,
          style: item.style,
          label: item.label,
          custom_id: `role:${panel.id}:${item.roleId}`,
        };
        if (item.emoji && item.emoji.trim().length > 0) {
          const customMatch = /^<(a?):([a-zA-Z0-9_]+):(\d{17,20})>$/.exec(
            item.emoji.trim(),
          );
          if (customMatch) {
            button.emoji = {
              id: customMatch[3],
              name: customMatch[2],
              ...(customMatch[1] === "a" ? { animated: true } : {}),
            };
          } else {
            button.emoji = { name: item.emoji.trim() };
          }
        }
        return button;
      }),
    });
  }

  return {
    embeds: [
      {
        title: panel.title,
        description: panel.description,
        color: panel.color,
        footer: { text: "Click a button to toggle the role on or off." },
      },
    ],
    components: rows,
    allowed_mentions: { parse: [] },
  };
}

export function formatTempVoiceControlsMessage(
  ownerId: string,
  locked: boolean,
  userLimit: number,
): DiscordMessagePayload {
  const statusText = locked ? "Locked" : "Open";
  const limitText = userLimit > 0 ? String(userLimit) : "Unlimited";

  return {
    embeds: [
      {
        title: "Voice Channel Controls",
        description: `Room owner: <@${ownerId}> · Status: **${statusText}** · Limit: **${limitText}**`,
        color: locked ? 0xf59e0b : 0x6366f1,
        footer: { text: "Controls are restricted to the room owner and moderators." },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: locked ? DISCORD_BUTTON_STYLES.SUCCESS : DISCORD_BUTTON_STYLES.SECONDARY,
            label: locked ? "Unlock" : "Lock",
            emoji: { name: locked ? "🔓" : "🔒" },
            custom_id: `tvc:lock:${ownerId}`,
          },
          {
            type: 2,
            style: DISCORD_BUTTON_STYLES.PRIMARY,
            label: "Rename",
            emoji: { name: "✏️" },
            custom_id: `tvc:rename:${ownerId}`,
          },
          {
            type: 2,
            style: DISCORD_BUTTON_STYLES.SECONDARY,
            label: "User Limit",
            emoji: { name: "👥" },
            custom_id: `tvc:limit:${ownerId}`,
          },
          {
            type: 2,
            style: DISCORD_BUTTON_STYLES.DANGER,
            label: "Kick Member",
            emoji: { name: "👢" },
            custom_id: `tvc:kick:${ownerId}`,
          },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}
