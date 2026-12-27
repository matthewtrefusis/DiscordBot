import { embedMessage, type InteractionContext } from "../interaction-helpers";

export async function handlePingCommand(ctx: InteractionContext): Promise<Response> {
  const row = await ctx.env.DB.prepare("SELECT 1 AS ok")
    .first<{ ok: number }>()
    .catch(() => null);

  return embedMessage(
    {
      title: "Pong!",
      description: "Bot is online on Cloudflare Workers.",
      color: 0x22c55e,
      fields: [
        { name: "Database (D1)", value: row?.ok === 1 ? "Healthy" : "Unavailable", inline: true },
        { name: "Storage Mode", value: "Minimal D1 · Zero KV", inline: true },
        { name: "Server", value: ctx.guildId ? `\`${ctx.guildId}\`` : "Direct Message", inline: true },
      ],
      timestamp: new Date().toISOString(),
    },
    { ephemeral: true },
  );
}
