import { BUILT_IN_COMMANDS } from "../src/worker/discord/registry.ts";

const applicationId =
  process.env.DISCORD_APPLICATION_ID || process.env.DISCORD_CLIENT_ID;
const botToken = process.env.DISCORD_BOT_TOKEN;
const guildId = process.env.DISCORD_GUILD_ID;

if (!applicationId || !botToken) {
  console.error(
    "Set DISCORD_APPLICATION_ID (or DISCORD_CLIENT_ID) and DISCORD_BOT_TOKEN before registering commands.",
  );
  process.exitCode = 1;
} else {
  const scope = guildId ? `guilds/${encodeURIComponent(guildId)}/` : "";
  const endpoint = `https://discord.com/api/v10/applications/${encodeURIComponent(applicationId)}/${scope}commands`;
  const response = await fetch(endpoint, {
    method: "PUT",
    headers: {
      Authorization: `Bot ${botToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(BUILT_IN_COMMANDS),
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(
      `Discord command registration failed (${response.status}): ${details}`,
    );
  }

  console.log(
    `Registered ${BUILT_IN_COMMANDS.length} v2 application commands${guildId ? ` for guild ${guildId}` : " globally"}.`,
  );
}
