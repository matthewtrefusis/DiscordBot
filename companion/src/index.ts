import http from "node:http";
import os from "node:os";
import { Client, Events, GatewayIntentBits, Options } from "discord.js";
import { SlidingWindowSpamTracker } from "./automod-logic.js";
import { loadConfig } from "./config.js";
import { handleAutoModMessage } from "./handlers/automod.js";
import {
  handleVoiceStateUpdate,
  sweepEmptyTempVcs,
} from "./handlers/temp-voice.js";
import {
  handleGuildMemberAdd,
  handleGuildMemberRemove,
} from "./handlers/welcome.js";
import { applyPresence } from "./presence.js";
import { ConfigSyncClient } from "./sync.js";
import { TempVoiceStore } from "./temp-voice-logic.js";
import { logError, logInfo } from "./types.js";

const APP_VERSION = "1.0.0";

async function main(): Promise<void> {
  const cfg = loadConfig();
  const syncClient = new ConfigSyncClient(cfg);
  const spamTracker = new SlidingWindowSpamTracker();
  const tempVoiceStore = new TempVoiceStore();

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.MessageContent,
    ],
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: 0,
      PresenceManager: 0,
      ReactionManager: 0,
      ThreadManager: 10,
      UserManager: 200,
      GuildMemberManager: 200,
    }),
  });

  // Localhost-only health endpoint for Docker HEALTHCHECK & systemd monitoring (no public port!)
  const healthServer = http.createServer((req, res) => {
    if (req.url !== "/healthz") {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }
    const ready = client.isReady();
    const memoryMb = Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10;
    res.writeHead(ready ? 200 : 503, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: ready,
        guilds: client.guilds.cache.size,
        pingMs: Math.round(client.ws.ping),
        uptimeSec: Math.round(process.uptime()),
        memoryMb,
        lastSyncedAt: syncClient.getLastSyncedAt(),
      }),
    );
  });

  healthServer.listen(cfg.healthPort, cfg.healthHost, () => {
    logInfo("Companion health endpoint listening", {
      host: cfg.healthHost,
      port: cfg.healthPort,
    });
  });

  const sendBeat = async () => {
    if (!client.isReady()) return;
    const memoryMb = Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10;
    await syncClient.sendHeartbeat({
      hostname: os.hostname().slice(0, 120),
      arch: os.arch(),
      guildsCount: client.guilds.cache.size,
      pingMs: Number.isFinite(client.ws.ping) ? Math.round(client.ws.ping) : -1,
      uptimeSec: Math.round(process.uptime()),
      memoryMb,
      version: APP_VERSION,
    });
  };

  let syncTimer: NodeJS.Timeout | null = null;
  let pruneTimer: NodeJS.Timeout | null = null;

  client.once(Events.ClientReady, async (readyClient) => {
    logInfo("Gateway companion connected to Discord", {
      user: readyClient.user.tag,
      guilds: readyClient.guilds.cache.size,
      arch: os.arch(),
    });

    await syncClient.syncOnce();
    applyPresence(client, syncClient.getPresence());
    await sendBeat();
    void sweepEmptyTempVcs(client, tempVoiceStore);

    syncTimer = setInterval(() => {
      void (async () => {
        await syncClient.syncOnce();
        applyPresence(client, syncClient.getPresence());
        await sendBeat();
      })();
    }, cfg.syncIntervalSeconds * 1000);
    syncTimer.unref();

    pruneTimer = setInterval(() => {
      spamTracker.prune(Date.now(), 60_000);
    }, 60_000);
    pruneTimer.unref();
  });

  client.on(Events.GuildMemberAdd, (member) => {
    void handleGuildMemberAdd(member, syncClient.getGuildEntry(member.guild.id));
  });

  client.on(Events.GuildMemberRemove, (member) => {
    void handleGuildMemberRemove(member, syncClient.getGuildEntry(member.guild.id));
  });

  client.on(Events.MessageCreate, (message) => {
    if (!message.guildId) return;
    void handleAutoModMessage(
      message,
      syncClient.getGuildEntry(message.guildId),
      spamTracker,
    );
  });

  client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    void handleVoiceStateUpdate(
      oldState,
      newState,
      syncClient.getGuildEntry(newState.guild.id),
      tempVoiceStore,
    );
  });

  client.on(Events.Error, (err) => {
    logError("Discord Gateway client error", { error: err.message });
  });

  const shutdown = (signal: string) => {
    logInfo("Shutting down companion", { signal });
    if (syncTimer) clearInterval(syncTimer);
    if (pruneTimer) clearInterval(pruneTimer);
    healthServer.close();
    void client.destroy().finally(() => process.exit(0));
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  await client.login(cfg.discordBotToken);
}

main().catch((error) => {
  logError("Companion fatal startup error", {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
