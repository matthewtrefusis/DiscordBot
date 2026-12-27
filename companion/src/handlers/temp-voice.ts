import {
  ChannelType,
  PermissionFlagsBits,
  type Client,
  type VoiceState,
} from "discord.js";
import {
  buildTempVoiceControlsPayload,
  formatTempVoiceName,
  type TempVoiceStore,
} from "../temp-voice-logic.js";
import { logWarn, type CompanionGuildSyncEntry } from "../types.js";

const creatingForUsers = new Set<string>();

export async function handleVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState,
  entry: CompanionGuildSyncEntry | null,
  store: TempVoiceStore,
): Promise<void> {
  // 1. Auto-delete any tracked temp voice channel when the last human leaves
  if (
    oldState.channelId &&
    oldState.channelId !== newState.channelId &&
    store.has(oldState.channelId)
  ) {
    const oldChannel = oldState.channel;
    if (oldChannel && oldChannel.type === ChannelType.GuildVoice) {
      const remainingHumans = oldChannel.members.filter((m) => !m.user.bot).size;
      if (remainingHumans === 0) {
        await oldChannel
          .delete("Temporary voice channel empty")
          .catch((err) => {
            logWarn("Failed to delete empty temp voice channel", {
              guildId: oldState.guild.id,
              channelId: oldState.channelId,
              error: err instanceof Error ? err.message : String(err),
            });
          });
        store.delete(oldState.channelId);
      }
    } else if (!oldChannel) {
      store.delete(oldState.channelId);
    }
  }

  // 2. Join-to-create when a human joins the configured lobby voice channel
  const tempVoice = entry?.companion.tempVoice;
  if (!tempVoice?.enabled || !tempVoice.lobbyChannelId) return;
  if (newState.channelId !== tempVoice.lobbyChannelId) return;
  if (oldState.channelId === newState.channelId) return;

  const member = newState.member;
  if (!member || member.user.bot) return;

  const lockKey = `${newState.guild.id}:${member.id}`;
  if (creatingForUsers.has(lockKey)) return;
  creatingForUsers.add(lockKey);

  try {
    const parentId = tempVoice.categoryId ?? newState.channel?.parentId ?? undefined;
    const displayName = member.displayName || member.user.username;
    const channelName = formatTempVoiceName(tempVoice.nameTemplate, displayName);
    const botId = newState.guild.members.me?.id;

    const permissionOverwrites = [
      {
        id: member.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.MoveMembers,
        ],
      },
      ...(botId
        ? [
            {
              id: botId,
              allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.Connect,
                PermissionFlagsBits.ManageChannels,
                PermissionFlagsBits.MoveMembers,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.EmbedLinks,
              ],
            },
          ]
        : []),
    ];

    const created = await newState.guild.channels.create({
      name: channelName,
      type: ChannelType.GuildVoice,
      parent: parentId,
      userLimit: tempVoice.defaultUserLimit,
      permissionOverwrites,
      reason: `Temporary voice channel created for ${member.user.tag}`,
    });

    store.add(created.id);

    try {
      await member.voice.setChannel(created);
    } catch (moveErr) {
      logWarn("Could not move member into temp voice channel; cleaning up", {
        guildId: newState.guild.id,
        channelId: created.id,
        userId: member.id,
        error: moveErr instanceof Error ? moveErr.message : String(moveErr),
      });
      await created.delete("Member left before move completed").catch(() => {});
      store.delete(created.id);
      return;
    }

    await created
      .send(
        buildTempVoiceControlsPayload(
          member.id,
          false,
          tempVoice.defaultUserLimit,
        ),
      )
      .catch((err) => {
        logWarn("Could not post controls inside temp voice channel", {
          guildId: newState.guild.id,
          channelId: created.id,
          error: err instanceof Error ? err.message : String(err),
        });
      });
  } catch (error) {
    logWarn("Failed to create temporary voice channel", {
      guildId: newState.guild.id,
      userId: member.id,
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    creatingForUsers.delete(lockKey);
  }
}

export async function sweepEmptyTempVcs(
  client: Client,
  store: TempVoiceStore,
): Promise<void> {
  for (const channelId of store.list()) {
    try {
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel) {
        store.delete(channelId);
        continue;
      }
      if (channel.type === ChannelType.GuildVoice) {
        const remainingHumans = channel.members.filter((m) => !m.user.bot).size;
        if (remainingHumans === 0) {
          await channel.delete("Empty temporary voice channel sweep").catch(() => {});
          store.delete(channelId);
        }
      }
    } catch {
      // Skip transient errors during startup sweep
    }
  }
}
