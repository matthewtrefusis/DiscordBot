export interface ApplicationCommandOption {
  type: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  name: string;
  description: string;
  required?: boolean;
  autocomplete?: boolean;
  min_value?: number;
  max_value?: number;
  min_length?: number;
  max_length?: number;
  choices?: Array<{ name: string; value: string | number }>;
  options?: ApplicationCommandOption[];
}

export interface ApplicationCommandDefinition {
  type?: 1 | 2 | 3;
  name: string;
  description?: string;
  default_member_permissions?: string;
  options?: ApplicationCommandOption[];
}

export const BUILT_IN_COMMANDS: ApplicationCommandDefinition[] = [
  {
    type: 1,
    name: "ping",
    description: "Check bot responsiveness and Cloudflare Worker status.",
  },
  {
    type: 1,
    name: "help",
    description: "View enabled commands and open the Web Dashboard.",
  },
  {
    type: 1,
    name: "stream",
    description: "Manage YouTube and Twitch stream alerts.",
    default_member_permissions: "32",
    options: [
      {
        type: 1,
        name: "list",
        description: "List configured stream and video alert sources.",
      },
      {
        type: 1,
        name: "test",
        description: "Send a test stream alert to the announcement channel.",
      },
      {
        type: 1,
        name: "pause",
        description: "Pause alerts for a configured channel.",
        options: [
          {
            type: 3,
            name: "source",
            description: "The stream source to pause.",
            required: true,
            autocomplete: true,
          },
        ],
      },
      {
        type: 1,
        name: "resume",
        description: "Resume alerts for a paused channel.",
        options: [
          {
            type: 3,
            name: "source",
            description: "The stream source to resume.",
            required: true,
            autocomplete: true,
          },
        ],
      },
    ],
  },
  {
    type: 1,
    name: "ticket",
    description: "Open or manage a private support ticket.",
    options: [
      {
        type: 1,
        name: "open",
        description: "Open a new private support ticket.",
        options: [
          {
            type: 3,
            name: "subject",
            description: "Short topic for your ticket.",
            max_length: 100,
          },
        ],
      },
      {
        type: 1,
        name: "close",
        description: "Close this ticket and upload a transcript to Discord.",
      },
      {
        type: 1,
        name: "add",
        description: "Add a member to the current ticket channel.",
        options: [
          {
            type: 6,
            name: "user",
            description: "Member to grant access to this ticket.",
            required: true,
          },
        ],
      },
      {
        type: 1,
        name: "remove",
        description: "Remove a member from the current ticket channel.",
        options: [
          {
            type: 6,
            name: "user",
            description: "Member to remove from this ticket.",
            required: true,
          },
        ],
      },
    ],
  },
  {
    type: 1,
    name: "report",
    description: "Submit a report to this server's moderation team.",
    options: [
      {
        type: 3,
        name: "reason",
        description: "Explain what happened.",
        required: true,
        min_length: 3,
        max_length: 1000,
      },
      {
        type: 6,
        name: "user",
        description: "Optional user you are reporting.",
      },
      {
        type: 3,
        name: "message_link",
        description: "Optional link to the offending message.",
        max_length: 300,
      },
    ],
  },
  {
    type: 3,
    name: "Report Message",
  },
  {
    type: 1,
    name: "mod",
    description: "Server moderation actions and case history.",
    default_member_permissions: "1099511627776",
    options: [
      {
        type: 1,
        name: "warn",
        description: "Record a warning against a member.",
        options: [
          { type: 6, name: "user", description: "Member to warn.", required: true },
          { type: 3, name: "reason", description: "Reason for warning.", required: true, max_length: 400 },
        ],
      },
      {
        type: 1,
        name: "timeout",
        description: "Temporarily time out a member.",
        options: [
          { type: 6, name: "user", description: "Member to time out.", required: true },
          { type: 4, name: "minutes", description: "Duration in minutes (1-40320).", required: true, min_value: 1, max_value: 40320 },
          { type: 3, name: "reason", description: "Reason for timeout.", max_length: 400 },
        ],
      },
      {
        type: 1,
        name: "untimeout",
        description: "Remove a member's active timeout.",
        options: [
          { type: 6, name: "user", description: "Member to untimeout.", required: true },
          { type: 3, name: "reason", description: "Reason.", max_length: 400 },
        ],
      },
      {
        type: 1,
        name: "kick",
        description: "Kick a member from the server.",
        options: [
          { type: 6, name: "user", description: "Member to kick.", required: true },
          { type: 3, name: "reason", description: "Reason.", max_length: 400 },
        ],
      },
      {
        type: 1,
        name: "ban",
        description: "Ban a member from the server.",
        options: [
          { type: 6, name: "user", description: "Member to ban.", required: true },
          { type: 3, name: "reason", description: "Reason.", max_length: 400 },
        ],
      },
      {
        type: 1,
        name: "unban",
        description: "Unban a user by Discord ID.",
        options: [
          { type: 3, name: "user_id", description: "Discord user ID to unban.", required: true },
          { type: 3, name: "reason", description: "Reason.", max_length: 400 },
        ],
      },
      {
        type: 1,
        name: "purge",
        description: "Delete recent messages from this channel.",
        options: [
          { type: 4, name: "count", description: "Number of messages (1-100).", required: true, min_value: 1, max_value: 100 },
          { type: 3, name: "reason", description: "Reason.", max_length: 400 },
        ],
      },
      {
        type: 1,
        name: "cases",
        description: "View recent moderation cases for a member.",
        options: [
          { type: 6, name: "user", description: "Member to inspect.", required: true },
        ],
      },
    ],
  },
  {
    type: 1,
    name: "faq",
    description: "Search and view server FAQs.",
    options: [
      {
        type: 3,
        name: "query",
        description: "Search term or FAQ slug.",
        autocomplete: true,
        max_length: 100,
      },
    ],
  },
  {
    type: 1,
    name: "poll",
    description: "Create a native Discord poll (zero Cloudflare storage).",
    options: [
      {
        type: 3,
        name: "question",
        description: "The question to ask.",
        required: true,
        max_length: 300,
      },
      {
        type: 3,
        name: "options",
        description: "Comma-separated choices (2-10, max 55 chars each).",
        required: true,
        max_length: 600,
      },
      {
        type: 4,
        name: "hours",
        description: "Poll duration in hours (default 24).",
        min_value: 1,
        max_value: 168,
      },
      {
        type: 5,
        name: "multiselect",
        description: "Allow members to select multiple choices.",
      },
    ],
  },
];
