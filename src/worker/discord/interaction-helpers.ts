import { DISCORD_PERMISSIONS } from "../../shared/discord-constants";
import type { AppEnv } from "../env";
import { hasGuildPermission } from "../lib/discord-api";

export type JsonRecord = Record<string, unknown>;

export interface InteractionContext {
  env: AppEnv;
  ctx: Pick<ExecutionContext, "waitUntil">;
  interaction: JsonRecord;
  requestUrl: string;
  guildId: string | null;
  channelId: string | null;
  userId: string;
  userTag: string;
  memberPermissions: string;
  memberRoles: string[];
}

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function ephemeralMessage(content: string): Response {
  return Response.json({
    type: 4,
    data: {
      content,
      flags: 64,
      allowed_mentions: { parse: [] },
    },
  });
}

export function embedMessage(
  embed: Record<string, unknown>,
  options?: { ephemeral?: boolean; components?: Record<string, unknown>[]; content?: string },
): Response {
  return Response.json({
    type: 4,
    data: {
      ...(options?.content ? { content: options.content } : {}),
      embeds: [embed],
      ...(options?.components ? { components: options.components } : {}),
      ...(options?.ephemeral ? { flags: 64 } : {}),
      allowed_mentions: { parse: [] },
    },
  });
}

export function deferredEphemeral(): Response {
  return Response.json({ type: 5, data: { flags: 64 } });
}

export function autocompleteReply(
  choices: Array<{ name: string; value: string }>,
): Response {
  return Response.json({ type: 8, data: { choices: choices.slice(0, 25) } });
}

export function updateMessageReply(data: Record<string, unknown>): Response {
  return Response.json({ type: 7, data });
}

export function getInteractionOptions(interaction: JsonRecord): JsonRecord[] {
  const data = isRecord(interaction.data) ? interaction.data : null;
  return data && Array.isArray(data.options)
    ? data.options.filter(isRecord)
    : [];
}

export function getSubcommand(interaction: JsonRecord): {
  name: string;
  options: JsonRecord[];
} | null {
  const first = getInteractionOptions(interaction)[0];
  if (!first || first.type !== 1 || typeof first.name !== "string") {
    return null;
  }
  return {
    name: first.name,
    options: Array.isArray(first.options) ? first.options.filter(isRecord) : [],
  };
}

export function readOption(
  options: JsonRecord[],
  name: string,
): unknown {
  const match = options.find((opt) => opt.name === name);
  return match?.value;
}

export function getFocusedOption(
  interaction: JsonRecord,
): { name: string; value: string } | null {
  const sub = getSubcommand(interaction);
  const options = sub ? sub.options : getInteractionOptions(interaction);
  const focused = options.find((opt) => opt.focused === true);
  if (!focused || typeof focused.name !== "string") {
    return null;
  }
  return {
    name: focused.name,
    value: typeof focused.value === "string" ? focused.value : "",
  };
}

export function getResolvedUser(
  interaction: JsonRecord,
  userId: string,
): { id: string; username: string; global_name?: string } | null {
  const data = isRecord(interaction.data) ? interaction.data : null;
  const resolved = data && isRecord(data.resolved) ? data.resolved : null;
  const users = resolved && isRecord(resolved.users) ? resolved.users : null;
  const raw = users && isRecord(users[userId]) ? users[userId] : null;
  if (!raw || typeof raw.id !== "string" || typeof raw.username !== "string") {
    return null;
  }
  return {
    id: raw.id,
    username: raw.username,
    ...(typeof raw.global_name === "string" ? { global_name: raw.global_name } : {}),
  };
}

export function getModalFieldValue(
  interaction: JsonRecord,
  customId: string,
): string {
  const data = isRecord(interaction.data) ? interaction.data : null;
  const rows = data && Array.isArray(data.components) ? data.components : [];
  for (const row of rows) {
    if (!isRecord(row) || !Array.isArray(row.components)) continue;
    for (const comp of row.components) {
      if (isRecord(comp) && comp.custom_id === customId && typeof comp.value === "string") {
        return comp.value.trim();
      }
    }
  }
  return "";
}

export function isTicketStaff(
  ctx: InteractionContext,
  staffRoleId: string | null,
): boolean {
  if (hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MANAGE_GUILD)) {
    return true;
  }
  if (staffRoleId && ctx.memberRoles.includes(staffRoleId)) {
    return true;
  }
  return false;
}

export function isTicketModerator(
  ctx: InteractionContext,
  staffRoleId: string | null,
): boolean {
  return (
    isTicketStaff(ctx, staffRoleId) ||
    hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MODERATE_MEMBERS) ||
    hasGuildPermission(ctx.memberPermissions, DISCORD_PERMISSIONS.MANAGE_CHANNELS)
  );
}
