import { DISCORD_PERMISSIONS } from "../../../shared/discord-constants";
import { getGuildConfig } from "../../db/guilds";
import { listStreamSources, updateStreamSource } from "../../db/streams";
import { hasGuildPermission, sendInteractionFollowup } from "../../lib/discord-api";
import { errorMessage } from "../../lib/logger";
import { sendStreamTestAlert } from "../../services/stream-poller";
import {
  autocompleteReply,
  deferredEphemeral,
  embedMessage,
  ephemeralMessage,
  getFocusedOption,
  getSubcommand,
  readOption,
  type InteractionContext,
} from "../interaction-helpers";

export async function handleStreamAutocomplete(
  ctx: InteractionContext,
): Promise<Response> {
  if (!ctx.guildId) return autocompleteReply([]);
  const focused = getFocusedOption(ctx.interaction);
  const sub = getSubcommand(ctx.interaction);
  const sources = await listStreamSources(ctx.env.DB, ctx.guildId);
  const query = (focused?.value ?? "").toLowerCase();

  const filtered = sources
    .filter((s) => {
      if (sub?.name === "pause" && s.paused) return false;
      if (sub?.name === "resume" && !s.paused) return false;
      if (!query) return true;
      return (
        s.displayName.toLowerCase().includes(query) ||
        s.handle.toLowerCase().includes(query) ||
        s.platform.includes(query)
      );
    })
    .map((s) => ({
      name: `${s.platform === "youtube" ? "YouTube" : "Twitch"} · ${s.displayName}`.slice(0, 100),
      value: s.id,
    }));

  return autocompleteReply(filtered);
}

export async function handleStreamCommand(ctx: InteractionContext): Promise<Response> {
  if (!ctx.guildId) {
    return ephemeralMessage("This command can only be used in a server.");
  }
  if (!hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MANAGE_GUILD)) {
    return ephemeralMessage("You need the **Manage Server** permission to manage stream alerts.");
  }
  const config = await getGuildConfig(ctx.env.DB, ctx.guildId);
  if (!config.modules.streams) {
    return ephemeralMessage("Stream & Video Alerts are disabled on this server.");
  }

  const sub = getSubcommand(ctx.interaction);
  if (!sub) {
    return ephemeralMessage("Choose a subcommand: `list`, `test`, `pause`, or `resume`.");
  }

  if (sub.name === "list") {
    const sources = await listStreamSources(ctx.env.DB, ctx.guildId);
    if (sources.length === 0) {
      return ephemeralMessage(
        "No stream sources configured yet. Add YouTube or Twitch channels from the Web Dashboard.",
      );
    }
    return embedMessage(
      {
        title: `Stream & Video Alerts (${sources.length}/10)`,
        color: 0x9146ff,
        description: sources
          .map((s) => {
            const state = s.paused ? "Paused" : "Active";
            const ch = s.targetChannelId ?? config.streamDefaultChannelId;
            return `• **${s.displayName}** (${s.platform}) — **${state}** ${ch ? `→ <#${ch}>` : "*(no channel set)*"}`;
          })
          .join("\n"),
      },
      { ephemeral: true },
    );
  }

  if (sub.name === "test") {
    const appId =
      typeof ctx.interaction.application_id === "string"
        ? ctx.interaction.application_id
        : null;
    const token =
      typeof ctx.interaction.token === "string" ? ctx.interaction.token : null;
    if (!appId || !token) {
      return ephemeralMessage("Interaction missing follow-up credentials.");
    }

    ctx.ctx.waitUntil(
      (async () => {
        try {
          const sources = await listStreamSources(ctx.env.DB, ctx.guildId!);
          const channelId = await sendStreamTestAlert(
            ctx.env,
            ctx.guildId!,
            sources[0] ?? null,
          );
          await sendInteractionFollowup(appId, token, {
            content: `Sent a test alert to <#${channelId}>.`,
            flags: 64,
            allowed_mentions: { parse: [] },
          });
        } catch (error) {
          await sendInteractionFollowup(appId, token, {
            content: `Test alert failed: ${errorMessage(error)}`,
            flags: 64,
            allowed_mentions: { parse: [] },
          });
        }
      })(),
    );
    return deferredEphemeral();
  }

  if (sub.name === "pause" || sub.name === "resume") {
    const sourceId = readOption(sub.options, "source");
    if (typeof sourceId !== "string") {
      return ephemeralMessage("Select a valid stream source.");
    }
    const paused = sub.name === "pause";
    const updated = await updateStreamSource(ctx.env.DB, ctx.guildId, sourceId, {
      paused,
    });
    if (!updated) {
      return ephemeralMessage("That stream source was not found.");
    }
    return ephemeralMessage(
      `${paused ? "Paused" : "Resumed"} alerts for **${updated.displayName}** (${updated.platform}).`,
    );
  }

  return ephemeralMessage("Unknown stream subcommand.");
}
