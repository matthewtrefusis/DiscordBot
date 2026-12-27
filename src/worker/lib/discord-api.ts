import { DISCORD_PERMISSIONS } from "../../shared/discord-constants";
import type {
  DiscordChannelSummary,
  DiscordGuildMeta,
  DiscordRoleSummary,
} from "../../shared/types";

const DISCORD_API_BASE = "https://discord.com/api/v10";

export class DiscordApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: number,
  ) {
    super(message);
    this.name = "DiscordApiError";
  }
}

export function hasGuildPermission(
  permissionsStr: string | undefined,
  permissionBit: bigint,
): boolean {
  if (typeof permissionsStr !== "string" || !/^\d+$/.test(permissionsStr)) {
    return false;
  }
  const perms = BigInt(permissionsStr);
  return (
    (perms & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n ||
    (perms & permissionBit) !== 0n
  );
}

interface DiscordRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  botToken?: string;
  bearerToken?: string;
  body?: unknown;
  reason?: string;
}

export async function discordRequest<T = unknown>({
  method = "GET",
  path,
  botToken,
  bearerToken,
  body,
  reason,
}: DiscordRequestOptions): Promise<T> {
  const headers: Record<string, string> = {};
  if (botToken) {
    headers.Authorization = `Bot ${botToken}`;
  } else if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (reason && reason.trim().length > 0) {
    headers["X-Audit-Log-Reason"] = encodeURIComponent(reason.trim().slice(0, 400));
  }

  const response = await fetch(`${DISCORD_API_BASE}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  if (!response.ok) {
    let detail = `Discord API returned HTTP ${response.status}.`;
    let code: number | undefined;
    try {
      const errorBody = (await response.json()) as {
        message?: string;
        code?: number;
      };
      if (typeof errorBody?.message === "string" && errorBody.message.length > 0) {
        detail = `${errorBody.message} (HTTP ${response.status})`;
      }
      if (typeof errorBody?.code === "number") {
        code = errorBody.code;
      }
    } catch {
      // keep default HTTP status message
    }
    throw new DiscordApiError(response.status, detail, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export async function sendChannelMessageWithFile<T = { id: string }>(
  botToken: string,
  channelId: string,
  payload: Record<string, unknown>,
  file: { filename: string; content: string; contentType: string },
): Promise<T> {
  const formData = new FormData();
  formData.append("payload_json", JSON.stringify(payload));
  formData.append(
    "files[0]",
    new Blob([file.content], { type: file.contentType }),
    file.filename,
  );

  const response = await fetch(
    `${DISCORD_API_BASE}/channels/${encodeURIComponent(channelId)}/messages`,
    {
      method: "POST",
      headers: { Authorization: `Bot ${botToken}` },
      body: formData,
    },
  );

  if (!response.ok) {
    let detail = `Discord file upload failed (HTTP ${response.status}).`;
    try {
      const errorBody = (await response.json()) as { message?: string };
      if (typeof errorBody?.message === "string") {
        detail = `${errorBody.message} (HTTP ${response.status})`;
      }
    } catch {
      // keep fallback message
    }
    throw new DiscordApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}

export interface DiscordGuildRaw {
  id: string;
  name: string;
  icon?: string | null;
  owner?: boolean;
  permissions?: string;
}

export interface DiscordChannelRaw {
  id: string;
  name?: string;
  type: number;
  parent_id?: string | null;
  position?: number;
  user_limit?: number;
  guild_id?: string;
  permission_overwrites?: Array<{
    id: string;
    type: 0 | 1;
    allow: string;
    deny: string;
  }>;
}

export interface DiscordRoleRaw {
  id: string;
  name: string;
  color: number;
  position: number;
  permissions?: string;
  managed?: boolean;
}

export interface DiscordMemberRaw {
  user?: DiscordUser;
  roles: string[];
  permissions?: string;
  communication_disabled_until?: string | null;
}

export interface DiscordMessageRaw {
  id: string;
  channel_id: string;
  content: string;
  timestamp: string;
  author?: DiscordUser;
  attachments?: Array<{ url: string; filename?: string }>;
}

export async function getBotApplication(botToken: string): Promise<{ id: string }> {
  return discordRequest<{ id: string }>({
    path: "/oauth2/applications/@me",
    botToken,
  });
}

export async function getBotUser(botToken: string): Promise<DiscordUser> {
  return discordRequest<DiscordUser>({ path: "/users/@me", botToken });
}

export async function getBotGuilds(botToken: string): Promise<DiscordGuildRaw[]> {
  return discordRequest<DiscordGuildRaw[]>({
    path: "/users/@me/guilds?limit=200",
    botToken,
  });
}

export async function getGuild(
  botToken: string,
  guildId: string,
): Promise<{ id: string; name: string; icon?: string | null; approximate_member_count?: number }> {
  return discordRequest<{
    id: string;
    name: string;
    icon?: string | null;
    approximate_member_count?: number;
  }>({
    path: `/guilds/${encodeURIComponent(guildId)}?with_counts=true`,
    botToken,
  });
}

export async function getGuildBan(
  botToken: string,
  guildId: string,
  userId: string,
): Promise<
  | { status: "banned"; reason: string | null }
  | { status: "not_banned" }
  | { status: "forbidden" }
> {
  try {
    const res = await discordRequest<{ reason: string | null; user: DiscordUser }>({
      path: `/guilds/${encodeURIComponent(guildId)}/bans/${encodeURIComponent(userId)}`,
      botToken,
    });
    return { status: "banned", reason: res?.reason ?? null };
  } catch (error) {
    if (error instanceof DiscordApiError) {
      if (error.status === 404) return { status: "not_banned" };
      if (error.status === 403) return { status: "forbidden" };
    }
    throw error;
  }
}

export async function getGuildChannels(
  botToken: string,
  guildId: string,
): Promise<DiscordChannelRaw[]> {
  return discordRequest<DiscordChannelRaw[]>({
    path: `/guilds/${encodeURIComponent(guildId)}/channels`,
    botToken,
  });
}

export async function getGuildRoles(
  botToken: string,
  guildId: string,
): Promise<DiscordRoleRaw[]> {
  return discordRequest<DiscordRoleRaw[]>({
    path: `/guilds/${encodeURIComponent(guildId)}/roles`,
    botToken,
  });
}

export async function fetchGuildMeta(
  botToken: string,
  guildId: string,
): Promise<DiscordGuildMeta> {
  const [rawChannels, rawRoles] = await Promise.all([
    getGuildChannels(botToken, guildId),
    getGuildRoles(botToken, guildId),
  ]);

  const channels: DiscordChannelSummary[] = rawChannels
    .filter((ch) => ch.type === 0 || ch.type === 5)
    .map((ch) => ({
      id: ch.id,
      name: ch.name ?? "channel",
      type: ch.type,
      parentId: ch.parent_id ?? null,
      position: ch.position ?? 0,
    }))
    .sort((a, b) => a.position - b.position);

  const voiceChannels: DiscordChannelSummary[] = rawChannels
    .filter((ch) => ch.type === 2)
    .map((ch) => ({
      id: ch.id,
      name: ch.name ?? "voice",
      type: ch.type,
      parentId: ch.parent_id ?? null,
      position: ch.position ?? 0,
    }))
    .sort((a, b) => a.position - b.position);

  const categories: DiscordChannelSummary[] = rawChannels
    .filter((ch) => ch.type === 4)
    .map((ch) => ({
      id: ch.id,
      name: ch.name ?? "category",
      type: ch.type,
      parentId: null,
      position: ch.position ?? 0,
    }))
    .sort((a, b) => a.position - b.position);

  const roles: DiscordRoleSummary[] = rawRoles
    .filter((role) => role.id !== guildId)
    .map((role) => ({
      id: role.id,
      name: role.name,
      color: role.color,
      position: role.position,
      managed: Boolean(role.managed),
    }))
    .sort((a, b) => b.position - a.position);

  return { channels, voiceChannels, categories, roles };
}

export async function getGuildMember(
  botToken: string,
  guildId: string,
  userId: string,
): Promise<DiscordMemberRaw> {
  return discordRequest<DiscordMemberRaw>({
    path: `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`,
    botToken,
  });
}

export async function addMemberRole(
  botToken: string,
  guildId: string,
  userId: string,
  roleId: string,
): Promise<void> {
  await discordRequest({
    method: "PUT",
    path: `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`,
    botToken,
  });
}

export async function removeMemberRole(
  botToken: string,
  guildId: string,
  userId: string,
  roleId: string,
): Promise<void> {
  await discordRequest({
    method: "DELETE",
    path: `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`,
    botToken,
  });
}

export async function sendChannelMessage(
  botToken: string,
  channelId: string,
  payload: Record<string, unknown>,
): Promise<{ id: string }> {
  return discordRequest<{ id: string }>({
    method: "POST",
    path: `/channels/${encodeURIComponent(channelId)}/messages`,
    botToken,
    body: payload,
  });
}

export async function editChannelMessage(
  botToken: string,
  channelId: string,
  messageId: string,
  payload: Record<string, unknown>,
): Promise<{ id: string }> {
  return discordRequest<{ id: string }>({
    method: "PATCH",
    path: `/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`,
    botToken,
    body: payload,
  });
}

export async function getChannelMessages(
  botToken: string,
  channelId: string,
  limit = 100,
): Promise<DiscordMessageRaw[]> {
  return discordRequest<DiscordMessageRaw[]>({
    path: `/channels/${encodeURIComponent(channelId)}/messages?limit=${Math.min(100, Math.max(1, limit))}`,
    botToken,
  });
}

export async function deleteChannelMessage(
  botToken: string,
  channelId: string,
  messageId: string,
  reason?: string,
): Promise<void> {
  await discordRequest({
    method: "DELETE",
    path: `/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`,
    botToken,
    reason,
  });
}

export async function bulkDeleteMessages(
  botToken: string,
  channelId: string,
  messageIds: string[],
  reason?: string,
): Promise<void> {
  await discordRequest({
    method: "POST",
    path: `/channels/${encodeURIComponent(channelId)}/messages/bulk-delete`,
    botToken,
    body: { messages: messageIds },
    reason,
  });
}

export async function getChannel(
  botToken: string,
  channelId: string,
): Promise<DiscordChannelRaw> {
  return discordRequest<DiscordChannelRaw>({
    path: `/channels/${encodeURIComponent(channelId)}`,
    botToken,
  });
}

export async function createGuildChannel(
  botToken: string,
  guildId: string,
  payload: Record<string, unknown>,
): Promise<DiscordChannelRaw> {
  return discordRequest<DiscordChannelRaw>({
    method: "POST",
    path: `/guilds/${encodeURIComponent(guildId)}/channels`,
    botToken,
    body: payload,
  });
}

export async function deleteChannel(
  botToken: string,
  channelId: string,
  reason?: string,
): Promise<void> {
  await discordRequest({
    method: "DELETE",
    path: `/channels/${encodeURIComponent(channelId)}`,
    botToken,
    reason,
  });
}

export async function editChannel(
  botToken: string,
  channelId: string,
  payload: Record<string, unknown>,
  reason?: string,
): Promise<DiscordChannelRaw> {
  return discordRequest<DiscordChannelRaw>({
    method: "PATCH",
    path: `/channels/${encodeURIComponent(channelId)}`,
    botToken,
    body: payload,
    reason,
  });
}

export async function disconnectVoiceMember(
  botToken: string,
  guildId: string,
  userId: string,
  reason?: string,
): Promise<void> {
  await discordRequest({
    method: "PATCH",
    path: `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`,
    botToken,
    body: { channel_id: null },
    reason,
  });
}

export async function putChannelPermission(
  botToken: string,
  channelId: string,
  overwriteId: string,
  payload: { type: 0 | 1; allow: string; deny: string },
): Promise<void> {
  await discordRequest({
    method: "PUT",
    path: `/channels/${encodeURIComponent(channelId)}/permissions/${encodeURIComponent(overwriteId)}`,
    botToken,
    body: payload,
  });
}

export async function deleteChannelPermission(
  botToken: string,
  channelId: string,
  overwriteId: string,
): Promise<void> {
  await discordRequest({
    method: "DELETE",
    path: `/channels/${encodeURIComponent(channelId)}/permissions/${encodeURIComponent(overwriteId)}`,
    botToken,
  });
}

export async function createDmChannel(
  botToken: string,
  userId: string,
): Promise<{ id: string }> {
  return discordRequest<{ id: string }>({
    method: "POST",
    path: "/users/@me/channels",
    botToken,
    body: { recipient_id: userId },
  });
}

export async function sendDirectMessage(
  botToken: string,
  userId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const dm = await createDmChannel(botToken, userId);
  await sendChannelMessage(botToken, dm.id, payload);
}

export async function kickMember(
  botToken: string,
  guildId: string,
  userId: string,
  reason?: string,
): Promise<void> {
  await discordRequest({
    method: "DELETE",
    path: `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`,
    botToken,
    reason,
  });
}

export async function banMember(
  botToken: string,
  guildId: string,
  userId: string,
  reason?: string,
): Promise<void> {
  await discordRequest({
    method: "PUT",
    path: `/guilds/${encodeURIComponent(guildId)}/bans/${encodeURIComponent(userId)}`,
    botToken,
    body: { delete_message_seconds: 0 },
    reason,
  });
}

export async function unbanMember(
  botToken: string,
  guildId: string,
  userId: string,
  reason?: string,
): Promise<void> {
  await discordRequest({
    method: "DELETE",
    path: `/guilds/${encodeURIComponent(guildId)}/bans/${encodeURIComponent(userId)}`,
    botToken,
    reason,
  });
}

export async function timeoutMember(
  botToken: string,
  guildId: string,
  userId: string,
  untilIso: string | null,
  reason?: string,
): Promise<void> {
  await discordRequest({
    method: "PATCH",
    path: `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`,
    botToken,
    body: { communication_disabled_until: untilIso },
    reason,
  });
}

export async function sendInteractionFollowup(
  applicationId: string,
  interactionToken: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const response = await fetch(
    `${DISCORD_API_BASE}/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(interactionToken)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) {
    throw new DiscordApiError(
      response.status,
      `Interaction follow-up failed (HTTP ${response.status}).`,
    );
  }
}

export async function createGuildCommand(
  botToken: string,
  applicationId: string,
  guildId: string,
  definition: { name: string; description: string; type?: 1 },
): Promise<{ id: string }> {
  return discordRequest<{ id: string }>({
    method: "POST",
    path: `/applications/${encodeURIComponent(applicationId)}/guilds/${encodeURIComponent(guildId)}/commands`,
    botToken,
    body: { type: 1, ...definition },
  });
}

export async function editGuildCommand(
  botToken: string,
  applicationId: string,
  guildId: string,
  commandId: string,
  definition: { name: string; description: string },
): Promise<{ id: string }> {
  return discordRequest<{ id: string }>({
    method: "PATCH",
    path: `/applications/${encodeURIComponent(applicationId)}/guilds/${encodeURIComponent(guildId)}/commands/${encodeURIComponent(commandId)}`,
    botToken,
    body: definition,
  });
}

export async function deleteGuildCommand(
  botToken: string,
  applicationId: string,
  guildId: string,
  commandId: string,
): Promise<void> {
  await discordRequest({
    method: "DELETE",
    path: `/applications/${encodeURIComponent(applicationId)}/guilds/${encodeURIComponent(guildId)}/commands/${encodeURIComponent(commandId)}`,
    botToken,
  });
}

export async function exchangeOAuthCode(params: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<{ access_token: string; expires_in: number; token_type: string }> {
  const response = await fetch(`${DISCORD_API_BASE}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: params.clientId,
      client_secret: params.clientSecret,
      grant_type: "authorization_code",
      code: params.code,
      redirect_uri: params.redirectUri,
    }),
  });
  if (!response.ok) {
    throw new DiscordApiError(
      response.status,
      `Discord OAuth token exchange failed (HTTP ${response.status}).`,
    );
  }
  return (await response.json()) as {
    access_token: string;
    expires_in: number;
    token_type: string;
  };
}

export async function getOAuthUser(accessToken: string): Promise<DiscordUser> {
  return discordRequest<DiscordUser>({
    path: "/users/@me",
    bearerToken: accessToken,
  });
}

export async function getOAuthGuilds(
  accessToken: string,
): Promise<DiscordGuildRaw[]> {
  return discordRequest<DiscordGuildRaw[]>({
    path: "/users/@me/guilds?limit=200",
    bearerToken: accessToken,
  });
}
