import type { EmbedDraft } from "../../shared/types";
import { getCustomCommandByName } from "../db/custom-commands";
import { getGuildConfig } from "../db/guilds";
import type { AppEnv } from "../env";
import { verifyDiscordSignature } from "../lib/crypto";
import { buildDiscordEmbed } from "../lib/discord-format";
import { errorMessage, logError } from "../lib/logger";
import { handleFaqAutocomplete, handleFaqCommand } from "./commands/faq";
import { handleHelpCommand } from "./commands/help";
import { handleModCommand } from "./commands/mod";
import { handlePingCommand } from "./commands/ping";
import { handlePollCommand } from "./commands/poll";
import {
  handleReportCommand,
  handleReportMessageContextMenu,
} from "./commands/report";
import {
  handleStreamAutocomplete,
  handleStreamCommand,
} from "./commands/stream";
import { handleTicketCommand } from "./commands/ticket";
import { handleComponentInteraction } from "./components";
import {
  autocompleteReply,
  ephemeralMessage,
  isRecord,
  type InteractionContext,
  type JsonRecord,
} from "./interaction-helpers";
import { handleModalSubmit } from "./modals";

function interpolateCommandVariables(
  text: string,
  ctx: InteractionContext,
): string {
  const guildName =
    isRecord(ctx.interaction.guild) && typeof ctx.interaction.guild.name === "string"
      ? ctx.interaction.guild.name
      : "this server";
  const channelMention = ctx.channelId ? `<#${ctx.channelId}>` : "this channel";
  return text
    .replaceAll("{user}", `<@${ctx.userId}>`)
    .replaceAll("{username}", ctx.userTag)
    .replaceAll("{channel}", channelMention)
    .replaceAll("{server}", guildName);
}

function interpolateEmbedDraft(
  embed: EmbedDraft,
  ctx: InteractionContext,
): EmbedDraft {
  return {
    ...embed,
    ...(embed.authorName ? { authorName: interpolateCommandVariables(embed.authorName, ctx) } : {}),
    ...(embed.title ? { title: interpolateCommandVariables(embed.title, ctx) } : {}),
    ...(embed.description ? { description: interpolateCommandVariables(embed.description, ctx) } : {}),
    ...(embed.footerText ? { footerText: interpolateCommandVariables(embed.footerText, ctx) } : {}),
    ...(embed.fields
      ? {
          fields: embed.fields.map((field) => ({
            ...field,
            name: interpolateCommandVariables(field.name, ctx),
            value: interpolateCommandVariables(field.value, ctx),
          })),
        }
      : {}),
  };
}

function buildInteractionContext(
  env: AppEnv,
  ctx: Pick<ExecutionContext, "waitUntil">,
  interaction: JsonRecord,
  requestUrl: string,
): InteractionContext {
  const member = isRecord(interaction.member) ? interaction.member : null;
  const userObj =
    member && isRecord(member.user)
      ? member.user
      : isRecord(interaction.user)
        ? interaction.user
        : null;

  const userId = userObj && typeof userObj.id === "string" ? userObj.id : "0";
  const userTag =
    userObj && typeof userObj.global_name === "string" && userObj.global_name.length > 0
      ? userObj.global_name
      : userObj && typeof userObj.username === "string"
        ? userObj.username
        : "Unknown";

  const guildId =
    typeof interaction.guild_id === "string" ? interaction.guild_id : null;
  const channelId =
    typeof interaction.channel_id === "string" ? interaction.channel_id : null;
  const memberPermissions =
    member && typeof member.permissions === "string" ? member.permissions : "0";
  const memberRoles =
    member && Array.isArray(member.roles)
      ? member.roles.filter((r): r is string => typeof r === "string")
      : [];

  return {
    env,
    ctx,
    interaction,
    requestUrl,
    guildId,
    channelId,
    userId,
    userTag,
    memberPermissions,
    memberRoles,
  };
}

export async function handleDiscordInteractionRequest(
  request: Request,
  env: AppEnv,
  executionCtx: Pick<ExecutionContext, "waitUntil">,
): Promise<Response> {
  if (!env.DISCORD_PUBLIC_KEY) {
    logError("DISCORD_PUBLIC_KEY secret is not configured");
    return Response.json({ error: "Bot is not configured." }, { status: 500 });
  }

  const rawBody = await request.text();
  const valid = await verifyDiscordSignature(
    request,
    rawBody,
    env.DISCORD_PUBLIC_KEY,
  );
  if (!valid) {
    return Response.json(
      { error: "Invalid request signature." },
      { status: 401 },
    );
  }

  let interaction: unknown;
  try {
    interaction = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  if (!isRecord(interaction)) {
    return Response.json({ error: "Invalid interaction payload." }, { status: 400 });
  }

  // PING
  if (interaction.type === 1) {
    return Response.json({ type: 1 });
  }

  const ictx = buildInteractionContext(env, executionCtx, interaction, request.url);

  try {
    // Message component button clicks
    if (interaction.type === 3) {
      return await handleComponentInteraction(ictx);
    }

    // Modal form submissions
    if (interaction.type === 5) {
      return await handleModalSubmit(ictx);
    }

    // Autocomplete
    if (interaction.type === 4) {
      const data = isRecord(interaction.data) ? interaction.data : null;
      const name = data && typeof data.name === "string" ? data.name : "";
      if (name === "stream") return await handleStreamAutocomplete(ictx);
      if (name === "faq") return await handleFaqAutocomplete(ictx);
      return autocompleteReply([]);
    }

    // Application commands (slash + context menu)
    if (interaction.type === 2) {
      const data = isRecord(interaction.data) ? interaction.data : null;
      const name = data && typeof data.name === "string" ? data.name : "";
      const cmdType = data?.type;

      if (cmdType === 3 && name === "Report Message") {
        return handleReportMessageContextMenu(ictx);
      }

      switch (name) {
        case "ping":
          return await handlePingCommand(ictx);
        case "help":
          return await handleHelpCommand(ictx);
        case "stream":
          return await handleStreamCommand(ictx);
        case "ticket":
          return await handleTicketCommand(ictx);
        case "report":
          return await handleReportCommand(ictx);
        case "mod":
          return await handleModCommand(ictx);
        case "faq":
          return await handleFaqCommand(ictx);
        case "poll":
          return await handlePollCommand(ictx);
        default: {
          if (ictx.guildId && name) {
            const config = await getGuildConfig(env.DB, ictx.guildId);
            if (config.modules.customCommands) {
              const custom = await getCustomCommandByName(
                env.DB,
                ictx.guildId,
                name,
              );
              if (custom) {
                const usesUserMention =
                  custom.responseContent.includes("{user}") ||
                  (custom.embed?.description?.includes("{user}") ?? false) ||
                  (custom.embed?.fields?.some((f) => f.value.includes("{user}")) ?? false);
                const allowedMentions = usesUserMention
                  ? { parse: [], users: [ictx.userId] }
                  : { parse: [] };
                const content = custom.responseContent
                  ? interpolateCommandVariables(custom.responseContent, ictx)
                  : "";

                if (custom.responseType === "embed" && custom.embed) {
                  const { embeds, components } = buildDiscordEmbed(
                    interpolateEmbedDraft(custom.embed, ictx),
                  );
                  return Response.json({
                    type: 4,
                    data: {
                      ...(content ? { content } : {}),
                      ...(embeds.length > 0 ? { embeds } : {}),
                      ...(components.length > 0 ? { components } : {}),
                      ...(custom.ephemeral ? { flags: 64 } : {}),
                      allowed_mentions: allowedMentions,
                    },
                  });
                }
                return Response.json({
                  type: 4,
                  data: {
                    content,
                    ...(custom.ephemeral ? { flags: 64 } : {}),
                    allowed_mentions: allowedMentions,
                  },
                });
              }
            }
          }
          return ephemeralMessage(`Unknown command: \`${name}\`.`);
        }
      }
    }

    return Response.json(
      { error: "Unsupported interaction type." },
      { status: 400 },
    );
  } catch (error) {
    logError("Discord interaction handler failed", {
      type: interaction.type,
      error: errorMessage(error),
    });
    return ephemeralMessage("Something went wrong while handling that interaction.");
  }
}
