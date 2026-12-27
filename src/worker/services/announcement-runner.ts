import {
  deleteAnnouncementById,
  listDueAnnouncements,
  markAnnouncementFailed,
} from "../db/announcements";
import { getGuildConfig } from "../db/guilds";
import type { AppEnv } from "../env";
import { sendChannelMessage } from "../lib/discord-api";
import { buildDiscordEmbed } from "../lib/discord-format";
import { errorMessage, logError, logInfo } from "../lib/logger";

export async function processDueAnnouncements(
  env: AppEnv,
  now = Date.now(),
): Promise<{ sent: number; failed: number }> {
  if (!env.DISCORD_BOT_TOKEN) {
    return { sent: 0, failed: 0 };
  }
  const due = await listDueAnnouncements(env.DB, now);
  let sent = 0;
  let failed = 0;

  for (const item of due) {
    try {
      const config = await getGuildConfig(env.DB, item.guildId);
      if (!config.modules.embeds) {
        await markAnnouncementFailed(
          env.DB,
          item.id,
          "Embed Composer module is disabled for this server.",
        );
        failed += 1;
        continue;
      }

      const { embeds, components } = buildDiscordEmbed(item.embed);
      await sendChannelMessage(env.DISCORD_BOT_TOKEN, item.channelId, {
        ...(item.content ? { content: item.content } : {}),
        ...(embeds.length > 0 ? { embeds } : {}),
        ...(components.length > 0 ? { components } : {}),
        allowed_mentions: { parse: [] },
      });

      // Immediately remove from D1 after successful delivery to minimize storage
      await deleteAnnouncementById(env.DB, item.id);
      sent += 1;
    } catch (error) {
      const err = errorMessage(error);
      logError("Scheduled announcement delivery failed", {
        announcementId: item.id,
        guildId: item.guildId,
        error: err,
      });
      await markAnnouncementFailed(env.DB, item.id, err);
      failed += 1;
    }
  }

  if (sent > 0 || failed > 0) {
    logInfo("Processed due announcements", { sent, failed });
  }
  return { sent, failed };
}
