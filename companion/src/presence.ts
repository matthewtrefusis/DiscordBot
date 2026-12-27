import { ActivityType, type Client } from "discord.js";
import { logInfo, type CompanionPresenceConfig } from "./types.js";

const ACTIVITY_TYPE_MAP: Record<
  Exclude<CompanionPresenceConfig["activityType"], "none">,
  ActivityType
> = {
  playing: ActivityType.Playing,
  watching: ActivityType.Watching,
  listening: ActivityType.Listening,
  competing: ActivityType.Competing,
};

let lastSignature = "";

export function applyPresence(
  client: Client,
  presence: CompanionPresenceConfig,
): void {
  if (!client.user) return;
  const signature = JSON.stringify(presence);
  if (signature === lastSignature) return;

  const hasActivity =
    presence.activityType !== "none" && presence.activityText.trim().length > 0;

  client.user.setPresence({
    status: presence.status,
    activities: hasActivity
      ? [
          {
            name: presence.activityText.trim(),
            type: ACTIVITY_TYPE_MAP[
              presence.activityType as Exclude<
                CompanionPresenceConfig["activityType"],
                "none"
              >
            ],
          },
        ]
      : [],
  });

  lastSignature = signature;
  logInfo("Applied bot presence", {
    status: presence.status,
    activityType: presence.activityType,
    activityText: presence.activityText,
  });
}
