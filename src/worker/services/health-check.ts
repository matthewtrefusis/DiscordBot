import { DISCORD_PERMISSIONS } from "../../shared/discord-constants";
import type {
  GuildHealthResponse,
  HealthCheckItem,
} from "../../shared/types";
import { getGuildConfig } from "../db/guilds";
import { listRolePanels } from "../db/role-panels";
import type { AppEnv } from "../env";
import {
  getBotUser,
  getGuildChannels,
  getGuildMember,
  getGuildRoles,
  type DiscordChannelRaw,
} from "../lib/discord-api";

function computeChannelPermissions(
  basePerms: bigint,
  channel: DiscordChannelRaw,
  guildId: string,
  botUserId: string,
  botRoleIds: Set<string>,
): bigint {
  if ((basePerms & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n) {
    return ~0n;
  }
  let perms = basePerms;
  const overwrites = channel.permission_overwrites ?? [];

  const everyoneOw = overwrites.find((ow) => ow.id === guildId && ow.type === 0);
  if (everyoneOw) {
    perms &= ~BigInt(everyoneOw.deny);
    perms |= BigInt(everyoneOw.allow);
  }

  let roleAllow = 0n;
  let roleDeny = 0n;
  for (const ow of overwrites) {
    if (ow.type === 0 && botRoleIds.has(ow.id)) {
      roleAllow |= BigInt(ow.allow);
      roleDeny |= BigInt(ow.deny);
    }
  }
  perms &= ~roleDeny;
  perms |= roleAllow;

  const memberOw = overwrites.find((ow) => ow.id === botUserId && ow.type === 1);
  if (memberOw) {
    perms &= ~BigInt(memberOw.deny);
    perms |= BigInt(memberOw.allow);
  }
  return perms;
}

function checkBits(
  perms: bigint,
  required: Array<{ bit: bigint; label: string }>,
): string[] {
  if ((perms & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n) return [];
  return required.filter((r) => (perms & r.bit) === 0n).map((r) => r.label);
}

export async function runGuildHealthCheck(
  env: AppEnv,
  guildId: string,
): Promise<GuildHealthResponse> {
  if (!env.DISCORD_BOT_TOKEN) {
    throw new Error("DISCORD_BOT_TOKEN is not configured.");
  }

  const [config, rolePanels, botUser, channels, roles] = await Promise.all([
    getGuildConfig(env.DB, guildId),
    listRolePanels(env.DB, guildId),
    getBotUser(env.DISCORD_BOT_TOKEN),
    getGuildChannels(env.DISCORD_BOT_TOKEN, guildId),
    getGuildRoles(env.DISCORD_BOT_TOKEN, guildId),
  ]);

  const botMember = await getGuildMember(env.DISCORD_BOT_TOKEN, guildId, botUser.id);
  const botRoleIds = new Set(botMember.roles ?? []);
  const roleById = new Map(roles.map((r) => [r.id, r]));
  const channelById = new Map(channels.map((c) => [c.id, c]));

  let basePerms = 0n;
  const everyoneRole = roleById.get(guildId);
  if (everyoneRole && "permissions" in everyoneRole) {
    // Fallback if Discord includes permissions field
    const raw = (everyoneRole as { permissions?: string }).permissions;
    if (typeof raw === "string" && /^\d+$/.test(raw)) {
      basePerms |= BigInt(raw);
    }
  }
  let botTopRolePosition = 0;
  for (const roleId of botRoleIds) {
    const role = roleById.get(roleId);
    if (!role) continue;
    if (role.position > botTopRolePosition) {
      botTopRolePosition = role.position;
    }
    const raw = (role as { permissions?: string }).permissions;
    if (typeof raw === "string" && /^\d+$/.test(raw)) {
      basePerms |= BigInt(raw);
    }
  }

  const checks: HealthCheckItem[] = [];

  const checkChannel = (params: {
    id: string;
    area: string;
    label: string;
    channelId: string | null;
    required: Array<{ bit: bigint; label: string }>;
  }) => {
    if (!params.channelId) {
      checks.push({
        id: params.id,
        area: params.area,
        label: params.label,
        status: "warn",
        detail: "Not configured yet.",
      });
      return;
    }
    const ch = channelById.get(params.channelId);
    if (!ch) {
      checks.push({
        id: params.id,
        area: params.area,
        label: params.label,
        status: "error",
        detail: "Configured channel no longer exists or bot cannot see it.",
      });
      return;
    }
    const perms = computeChannelPermissions(
      basePerms,
      ch,
      guildId,
      botUser.id,
      botRoleIds,
    );
    const missing = checkBits(perms, params.required);
    checks.push({
      id: params.id,
      area: params.area,
      label: params.label,
      status: missing.length === 0 ? "ok" : "error",
      detail:
        missing.length === 0
          ? `#${ch.name} — all required permissions granted.`
          : `#${ch.name} — missing: ${missing.join(", ")}.`,
    });
  };

  checkChannel({
    id: "ticket-category",
    area: "Tickets",
    label: "Ticket Category",
    channelId: config.ticketCategoryId,
    required: [
      { bit: DISCORD_PERMISSIONS.VIEW_CHANNEL, label: "View Channel" },
      { bit: DISCORD_PERMISSIONS.MANAGE_CHANNELS, label: "Manage Channels" },
      { bit: DISCORD_PERMISSIONS.SEND_MESSAGES, label: "Send Messages" },
      { bit: DISCORD_PERMISSIONS.ATTACH_FILES, label: "Attach Files" },
    ],
  });

  checkChannel({
    id: "ticket-logs",
    area: "Tickets",
    label: "Ticket Transcript Channel",
    channelId: config.ticketLogChannelId,
    required: [
      { bit: DISCORD_PERMISSIONS.VIEW_CHANNEL, label: "View Channel" },
      { bit: DISCORD_PERMISSIONS.SEND_MESSAGES, label: "Send Messages" },
      { bit: DISCORD_PERMISSIONS.EMBED_LINKS, label: "Embed Links" },
      { bit: DISCORD_PERMISSIONS.ATTACH_FILES, label: "Attach Files" },
    ],
  });

  checkChannel({
    id: "stream-channel",
    area: "Streams",
    label: "Default Stream Alerts Channel",
    channelId: config.streamDefaultChannelId,
    required: [
      { bit: DISCORD_PERMISSIONS.VIEW_CHANNEL, label: "View Channel" },
      { bit: DISCORD_PERMISSIONS.SEND_MESSAGES, label: "Send Messages" },
      { bit: DISCORD_PERMISSIONS.EMBED_LINKS, label: "Embed Links" },
    ],
  });

  checkChannel({
    id: "reports-channel",
    area: "Reports",
    label: "Moderator Reports Channel",
    channelId: config.reportsChannelId,
    required: [
      { bit: DISCORD_PERMISSIONS.VIEW_CHANNEL, label: "View Channel" },
      { bit: DISCORD_PERMISSIONS.SEND_MESSAGES, label: "Send Messages" },
      { bit: DISCORD_PERMISSIONS.EMBED_LINKS, label: "Embed Links" },
    ],
  });

  checkChannel({
    id: "mod-log-channel",
    area: "Moderation",
    label: "Moderation Log Channel",
    channelId: config.modLogChannelId,
    required: [
      { bit: DISCORD_PERMISSIONS.VIEW_CHANNEL, label: "View Channel" },
      { bit: DISCORD_PERMISSIONS.SEND_MESSAGES, label: "Send Messages" },
      { bit: DISCORD_PERMISSIONS.EMBED_LINKS, label: "Embed Links" },
    ],
  });

  if (config.appeals.enabled) {
    checkChannel({
      id: "appeals-channel",
      area: "Appeals",
      label: "Appeal Form Review Channel",
      channelId: config.appeals.channelId,
      required: [
        { bit: DISCORD_PERMISSIONS.VIEW_CHANNEL, label: "View Channel" },
        { bit: DISCORD_PERMISSIONS.SEND_MESSAGES, label: "Send Messages" },
        { bit: DISCORD_PERMISSIONS.EMBED_LINKS, label: "Embed Links" },
      ],
    });
  }

  // Server-level moderation permissions
  const missingMod = checkBits(basePerms, [
    { bit: DISCORD_PERMISSIONS.KICK_MEMBERS, label: "Kick Members" },
    { bit: DISCORD_PERMISSIONS.BAN_MEMBERS, label: "Ban Members" },
    { bit: DISCORD_PERMISSIONS.MODERATE_MEMBERS, label: "Moderate Members" },
    { bit: DISCORD_PERMISSIONS.MANAGE_MESSAGES, label: "Manage Messages" },
  ]);
  checks.push({
    id: "mod-permissions",
    area: "Moderation",
    label: "Server Moderation Permissions",
    status: missingMod.length === 0 ? "ok" : "warn",
    detail:
      missingMod.length === 0
        ? "Kick, Ban, Timeout, and Manage Messages are all granted."
        : `Missing: ${missingMod.join(", ")}.`,
  });

  // Role panels permission & hierarchy check
  const missingManageRoles = checkBits(basePerms, [
    { bit: DISCORD_PERMISSIONS.MANAGE_ROLES, label: "Manage Roles" },
  ]);
  const aboveBotRoles: string[] = [];
  for (const panel of rolePanels) {
    for (const item of panel.roles) {
      const role = roleById.get(item.roleId);
      if (role && role.position >= botTopRolePosition) {
        aboveBotRoles.push(`@${role.name}`);
      }
    }
  }
  const uniqueBlocked = [...new Set(aboveBotRoles)];

  if (missingManageRoles.length > 0) {
    checks.push({
      id: "role-panels",
      area: "Role Panels",
      label: "Manage Roles & Hierarchy",
      status: "error",
      detail: "Bot is missing Manage Roles permission.",
    });
  } else if (uniqueBlocked.length > 0) {
    checks.push({
      id: "role-panels",
      area: "Role Panels",
      label: "Manage Roles & Hierarchy",
      status: "error",
      detail: `Move the bot's role above: ${uniqueBlocked.join(", ")}.`,
    });
  } else {
    checks.push({
      id: "role-panels",
      area: "Role Panels",
      label: "Manage Roles & Hierarchy",
      status: "ok",
      detail:
        rolePanels.length > 0
          ? "Bot role sits above every configured self-role button."
          : "Manage Roles granted (no role panels configured yet).",
    });
  }

  return {
    checkedAt: Date.now(),
    botUserId: botUser.id,
    checks,
  };
}
