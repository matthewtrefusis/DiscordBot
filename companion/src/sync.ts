import type { CompanionEnvConfig } from "./config.js";
import {
  DEFAULT_PRESENCE,
  logInfo,
  logWarn,
  type CompanionGuildSyncEntry,
  type CompanionHeartbeatPayload,
  type CompanionPresenceConfig,
  type CompanionSyncPayload,
} from "./types.js";

export class ConfigSyncClient {
  private etag: string | null = null;
  private presence: CompanionPresenceConfig = { ...DEFAULT_PRESENCE };
  private guilds = new Map<string, CompanionGuildSyncEntry>();
  private lastSyncedAt: number | null = null;

  constructor(private readonly cfg: CompanionEnvConfig) {}

  getPresence(): CompanionPresenceConfig {
    return this.presence;
  }

  getGuildEntry(guildId: string): CompanionGuildSyncEntry | null {
    return this.guilds.get(guildId) ?? null;
  }

  getLastSyncedAt(): number | null {
    return this.lastSyncedAt;
  }

  async syncOnce(): Promise<boolean> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.cfg.syncSecret}`,
      Accept: "application/json",
    };
    if (this.etag) {
      headers["If-None-Match"] = this.etag;
    }

    try {
      const response = await fetch(`${this.cfg.workerBaseUrl}/api/companion/sync`, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(10_000),
      });

      if (response.status === 304) {
        this.lastSyncedAt = Date.now();
        return false;
      }
      if (!response.ok) {
        logWarn("Config sync returned non-OK status", { status: response.status });
        return false;
      }

      const data = (await response.json()) as CompanionSyncPayload;
      if (data && data.presence && typeof data.guilds === "object") {
        this.presence = data.presence;
        const nextMap = new Map<string, CompanionGuildSyncEntry>();
        for (const [guildId, entry] of Object.entries(data.guilds)) {
          nextMap.set(guildId, entry);
        }
        this.guilds = nextMap;
        this.etag = response.headers.get("etag");
        this.lastSyncedAt = Date.now();
        logInfo("Synced config from Cloudflare Worker", {
          guildsCount: this.guilds.size,
          status: this.presence.status,
        });
        return true;
      }
      return false;
    } catch (error) {
      logWarn("Config sync failed; keeping cached config", {
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  async sendHeartbeat(payload: CompanionHeartbeatPayload): Promise<void> {
    try {
      const response = await fetch(
        `${this.cfg.workerBaseUrl}/api/companion/heartbeat`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.cfg.syncSecret}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (!response.ok) {
        logWarn("Heartbeat returned non-OK status", { status: response.status });
      }
    } catch (error) {
      logWarn("Heartbeat delivery failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
