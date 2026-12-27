import { getCompanionHeartbeat } from "../../api/routes/companion";
import { embedMessage, type InteractionContext } from "../interaction-helpers";

const DISCORD_EPOCH_MS = 1420070400000n;

function snowflakeAgeMs(id: unknown): number | null {
  if (typeof id !== "string" || !/^\d{17,20}$/.test(id)) return null;
  const createdMs = Number((BigInt(id) >> 22n) + DISCORD_EPOCH_MS);
  const diff = Date.now() - createdMs;
  if (!Number.isFinite(diff) || diff < 0 || diff > 15_000) return null;
  return Math.max(1, Math.round(diff));
}

export async function handlePingCommand(ctx: InteractionContext): Promise<Response> {
  const startedAt = Date.now();
  const [row, heartbeat] = await Promise.all([
    ctx.env.DB.prepare("SELECT 1 AS ok")
      .first<{ ok: number }>()
      .catch(() => null),
    getCompanionHeartbeat(ctx.env.DB).catch(() => null),
  ]);

  const elapsedMs = Math.max(1, Date.now() - startedAt);
  const responseMs = snowflakeAgeMs(ctx.interaction.id) ?? elapsedMs;
  const dbOk = row?.ok === 1;
  const serverStatus = dbOk
    ? heartbeat
      ? "Online · All Systems Operational"
      : "Online · Operational"
    : "Degraded";

  return embedMessage(
    {
      title: "Pong!",
      description: dbOk
        ? "Matthew's Bot is online and ready."
        : "Matthew's Bot is experiencing temporary issues.",
      color: dbOk ? 0x22c55e : 0xf59e0b,
      fields: [
        { name: "Response Time", value: `${responseMs} ms`, inline: true },
        { name: "Server Status", value: serverStatus, inline: true },
      ],
      timestamp: new Date().toISOString(),
    },
    { ephemeral: true },
  );
}
