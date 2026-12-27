export interface CompanionEnvConfig {
  discordBotToken: string;
  workerBaseUrl: string;
  syncSecret: string;
  syncIntervalSeconds: number;
  healthHost: string;
  healthPort: number;
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function loadConfig(): CompanionEnvConfig {
  const discordBotToken = requiredEnv("DISCORD_BOT_TOKEN");
  const rawBaseUrl = requiredEnv("WORKER_BASE_URL").replace(/\/+$/, "");
  const parsedUrl = new URL(rawBaseUrl);
  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error("WORKER_BASE_URL must use http:// or https://");
  }
  const syncSecret = requiredEnv("COMPANION_SYNC_SECRET");

  const intervalRaw = Number(process.env.SYNC_INTERVAL_SECONDS ?? "60");
  const syncIntervalSeconds = Number.isFinite(intervalRaw)
    ? Math.min(300, Math.max(15, Math.round(intervalRaw)))
    : 60;

  const healthHost = process.env.HEALTH_HOST?.trim() || "127.0.0.1";
  const portRaw = Number(process.env.HEALTH_PORT ?? "3001");
  const healthPort =
    Number.isInteger(portRaw) && portRaw >= 1 && portRaw <= 65535
      ? portRaw
      : 3001;

  return {
    discordBotToken,
    workerBaseUrl: rawBaseUrl,
    syncSecret,
    syncIntervalSeconds,
    healthHost,
    healthPort,
  };
}
