import { app } from "./api/app";
import { pruneAllArchivedData } from "./db/guilds";
import type { AppEnv } from "./env";
import { errorMessage, logError, logInfo } from "./lib/logger";
import { processDueAnnouncements } from "./services/announcement-runner";
import { processStreamPolls } from "./services/stream-poller";

export default {
  fetch(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
    return Promise.resolve(app.fetch(request, env, ctx));
  },

  async scheduled(
    controller: ScheduledController,
    env: AppEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    const now = controller.scheduledTime;
    const tasks: Promise<unknown>[] = [
      processStreamPolls(env, now).catch((error) => {
        logError("Scheduled stream poll failed", { error: errorMessage(error) });
      }),
      processDueAnnouncements(env, now).catch((error) => {
        logError("Scheduled announcement runner failed", { error: errorMessage(error) });
      }),
    ];

    // Daily automatic cleanup at 03:00 UTC keeps D1 footprint strictly minimal
    const date = new Date(now);
    if (date.getUTCHours() === 3 && date.getUTCMinutes() === 0) {
      tasks.push(
        pruneAllArchivedData(env.DB, now)
          .then((result) => {
            logInfo("Daily D1 storage prune completed", { ...result });
          })
          .catch((error) => {
            logError("Daily D1 storage prune failed", { error: errorMessage(error) });
          }),
      );
    }

    ctx.waitUntil(Promise.allSettled(tasks));
  },
} satisfies ExportedHandler<AppEnv>;
