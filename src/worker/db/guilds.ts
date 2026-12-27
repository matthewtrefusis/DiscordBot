import {
  CLOSED_REPORT_RETENTION_DAYS,
  CLOSED_TICKET_RETENTION_DAYS,
  DEFAULT_APPEAL_FORM_CONFIG,
  DEFAULT_COMPANION_GUILD_CONFIG,
  DEFAULT_MODULES,
  FAILED_ANNOUNCEMENT_RETENTION_DAYS,
  MAX_MOD_CASES_PER_GUILD,
  MOD_CASE_RETENTION_DAYS,
  normalizeAppealFormConfig,
  normalizeCompanionGuildConfig,
} from "../../shared/discord-constants";
import type {
  ActivityEvent,
  AppealFormConfig,
  CompanionGuildConfig,
  GuildConfig,
  GuildOverviewStats,
  ModuleToggles,
  PruneResult,
  StorageFootprint,
} from "../../shared/types";

const DAY_MS = 24 * 60 * 60 * 1000;

interface GuildConfigRow {
  guild_id: string;
  mod_log_channel_id: string | null;
  reports_channel_id: string | null;
  ticket_category_id: string | null;
  ticket_staff_role_id: string | null;
  ticket_log_channel_id: string | null;
  stream_default_channel_id: string | null;
  stream_default_role_id: string | null;
  stream_default_template: string | null;
  mod_dm_enabled: number;
  mod_appeal_url: string | null;
  companion_json: string;
  modules_json: string;
  updated_at: number;
}

function parseCompanion(raw: string | null | undefined): CompanionGuildConfig {
  if (!raw) return normalizeCompanionGuildConfig(DEFAULT_COMPANION_GUILD_CONFIG);
  try {
    return normalizeCompanionGuildConfig(JSON.parse(raw));
  } catch {
    return normalizeCompanionGuildConfig(DEFAULT_COMPANION_GUILD_CONFIG);
  }
}

function parseAppeals(raw: string | null | undefined): AppealFormConfig {
  if (!raw) return normalizeAppealFormConfig(DEFAULT_APPEAL_FORM_CONFIG);
  try {
    const parsed = JSON.parse(raw) as { appeals?: unknown } | null;
    return normalizeAppealFormConfig(parsed?.appeals);
  } catch {
    return normalizeAppealFormConfig(DEFAULT_APPEAL_FORM_CONFIG);
  }
}

function parseModules(raw: string): ModuleToggles {
  try {
    const parsed = JSON.parse(raw) as Partial<ModuleToggles>;
    return {
      streams: typeof parsed.streams === "boolean" ? parsed.streams : DEFAULT_MODULES.streams,
      tickets: typeof parsed.tickets === "boolean" ? parsed.tickets : DEFAULT_MODULES.tickets,
      reports: typeof parsed.reports === "boolean" ? parsed.reports : DEFAULT_MODULES.reports,
      moderation: typeof parsed.moderation === "boolean" ? parsed.moderation : DEFAULT_MODULES.moderation,
      embeds: typeof parsed.embeds === "boolean" ? parsed.embeds : DEFAULT_MODULES.embeds,
      rolePanels: typeof parsed.rolePanels === "boolean" ? parsed.rolePanels : DEFAULT_MODULES.rolePanels,
      faqs: typeof parsed.faqs === "boolean" ? parsed.faqs : DEFAULT_MODULES.faqs,
      customCommands: typeof parsed.customCommands === "boolean" ? parsed.customCommands : DEFAULT_MODULES.customCommands,
      polls: typeof parsed.polls === "boolean" ? parsed.polls : DEFAULT_MODULES.polls,
    };
  } catch {
    return { ...DEFAULT_MODULES };
  }
}

export async function getGuildConfig(
  db: D1Database,
  guildId: string,
): Promise<GuildConfig> {
  const row = await db
    .prepare("SELECT * FROM guild_configs WHERE guild_id = ?")
    .bind(guildId)
    .first<GuildConfigRow>();

  if (!row) {
    return {
      guildId,
      modLogChannelId: null,
      reportsChannelId: null,
      ticketCategoryId: null,
      ticketStaffRoleId: null,
      ticketLogChannelId: null,
      streamDefaultChannelId: null,
      streamDefaultRoleId: null,
      streamDefaultTemplate: null,
      modDmEnabled: false,
      modAppealUrl: null,
      companion: normalizeCompanionGuildConfig(DEFAULT_COMPANION_GUILD_CONFIG),
      appeals: normalizeAppealFormConfig(DEFAULT_APPEAL_FORM_CONFIG),
      modules: { ...DEFAULT_MODULES },
      updatedAt: 0,
    };
  }

  return {
    guildId: row.guild_id,
    modLogChannelId: row.mod_log_channel_id,
    reportsChannelId: row.reports_channel_id,
    ticketCategoryId: row.ticket_category_id,
    ticketStaffRoleId: row.ticket_staff_role_id,
    ticketLogChannelId: row.ticket_log_channel_id,
    streamDefaultChannelId: row.stream_default_channel_id,
    streamDefaultRoleId: row.stream_default_role_id,
    streamDefaultTemplate: row.stream_default_template,
    modDmEnabled: row.mod_dm_enabled === 1,
    modAppealUrl: row.mod_appeal_url ?? null,
    companion: parseCompanion(row.companion_json),
    appeals: parseAppeals(row.companion_json),
    modules: parseModules(row.modules_json),
    updatedAt: row.updated_at,
  };
}

export interface GuildConfigPatch {
  modLogChannelId?: string | null;
  reportsChannelId?: string | null;
  ticketCategoryId?: string | null;
  ticketStaffRoleId?: string | null;
  ticketLogChannelId?: string | null;
  streamDefaultChannelId?: string | null;
  streamDefaultRoleId?: string | null;
  streamDefaultTemplate?: string | null;
  modDmEnabled?: boolean;
  modAppealUrl?: string | null;
  companion?: CompanionGuildConfig;
  appeals?: AppealFormConfig;
  modules?: Partial<ModuleToggles>;
}

export async function upsertGuildConfig(
  db: D1Database,
  guildId: string,
  patch: GuildConfigPatch,
): Promise<GuildConfig> {
  const current = await getGuildConfig(db, guildId);
  const appealUrl =
    patch.modAppealUrl !== undefined
      ? patch.modAppealUrl && patch.modAppealUrl.trim().length > 0
        ? patch.modAppealUrl.trim()
        : null
      : current.modAppealUrl;

  const next: GuildConfig = {
    guildId,
    modLogChannelId:
      patch.modLogChannelId !== undefined ? patch.modLogChannelId : current.modLogChannelId,
    reportsChannelId:
      patch.reportsChannelId !== undefined ? patch.reportsChannelId : current.reportsChannelId,
    ticketCategoryId:
      patch.ticketCategoryId !== undefined ? patch.ticketCategoryId : current.ticketCategoryId,
    ticketStaffRoleId:
      patch.ticketStaffRoleId !== undefined ? patch.ticketStaffRoleId : current.ticketStaffRoleId,
    ticketLogChannelId:
      patch.ticketLogChannelId !== undefined ? patch.ticketLogChannelId : current.ticketLogChannelId,
    streamDefaultChannelId:
      patch.streamDefaultChannelId !== undefined
        ? patch.streamDefaultChannelId
        : current.streamDefaultChannelId,
    streamDefaultRoleId:
      patch.streamDefaultRoleId !== undefined
        ? patch.streamDefaultRoleId
        : current.streamDefaultRoleId,
    streamDefaultTemplate:
      patch.streamDefaultTemplate !== undefined
        ? patch.streamDefaultTemplate
        : current.streamDefaultTemplate,
    modDmEnabled:
      patch.modDmEnabled !== undefined ? patch.modDmEnabled : current.modDmEnabled,
    modAppealUrl: appealUrl,
    companion:
      patch.companion !== undefined
        ? normalizeCompanionGuildConfig(patch.companion)
        : current.companion,
    appeals:
      patch.appeals !== undefined
        ? normalizeAppealFormConfig(patch.appeals)
        : current.appeals,
    modules: {
      ...current.modules,
      ...(patch.modules ?? {}),
    },
    updatedAt: Date.now(),
  };

  await db
    .prepare(
      `INSERT INTO guild_configs (
         guild_id, mod_log_channel_id, reports_channel_id,
         ticket_category_id, ticket_staff_role_id, ticket_log_channel_id,
         stream_default_channel_id, stream_default_role_id, stream_default_template,
         mod_dm_enabled, mod_appeal_url, companion_json, modules_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id) DO UPDATE SET
         mod_log_channel_id = excluded.mod_log_channel_id,
         reports_channel_id = excluded.reports_channel_id,
         ticket_category_id = excluded.ticket_category_id,
         ticket_staff_role_id = excluded.ticket_staff_role_id,
         ticket_log_channel_id = excluded.ticket_log_channel_id,
         stream_default_channel_id = excluded.stream_default_channel_id,
         stream_default_role_id = excluded.stream_default_role_id,
         stream_default_template = excluded.stream_default_template,
         mod_dm_enabled = excluded.mod_dm_enabled,
         mod_appeal_url = excluded.mod_appeal_url,
         companion_json = excluded.companion_json,
         modules_json = excluded.modules_json,
         updated_at = excluded.updated_at`,
    )
    .bind(
      next.guildId,
      next.modLogChannelId,
      next.reportsChannelId,
      next.ticketCategoryId,
      next.ticketStaffRoleId,
      next.ticketLogChannelId,
      next.streamDefaultChannelId,
      next.streamDefaultRoleId,
      next.streamDefaultTemplate,
      next.modDmEnabled ? 1 : 0,
      next.modAppealUrl,
      JSON.stringify({ ...next.companion, appeals: next.appeals }),
      JSON.stringify(next.modules),
      next.updatedAt,
    )
    .run();

  return next;
}

export async function listAllCompanionGuildConfigs(
  db: D1Database,
): Promise<Record<string, { modLogChannelId: string | null; companion: CompanionGuildConfig }>> {
  const { results } = await db
    .prepare("SELECT guild_id, mod_log_channel_id, companion_json FROM guild_configs")
    .all<{ guild_id: string; mod_log_channel_id: string | null; companion_json: string }>();
  const out: Record<string, { modLogChannelId: string | null; companion: CompanionGuildConfig }> = {};
  for (const row of results ?? []) {
    out[row.guild_id] = {
      modLogChannelId: row.mod_log_channel_id,
      companion: parseCompanion(row.companion_json),
    };
  }
  return out;
}

export async function getGuildOverviewStats(
  db: D1Database,
  guildId: string,
): Promise<{
  stats: GuildOverviewStats;
  storageFootprint: StorageFootprint;
  recentActivity: ActivityEvent[];
}> {
  const [
    streamsRow,
    openTicketsRow,
    allTicketsRow,
    pendingReportsRow,
    allReportsRow,
    scheduledRow,
    allScheduledRow,
    modCasesRow,
    faqsRow,
    commandsRow,
    rolePanelsRow,
    configRow,
    recentTickets,
    recentReports,
    recentCases,
  ] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS c FROM stream_sources WHERE guild_id = ?").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM tickets WHERE guild_id = ? AND status IN ('open', 'claimed')").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM tickets WHERE guild_id = ?").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM reports WHERE guild_id = ? AND status IN ('open', 'reviewing')").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM reports WHERE guild_id = ?").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM scheduled_announcements WHERE guild_id = ? AND status = 'pending'").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM scheduled_announcements WHERE guild_id = ?").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM moderation_cases WHERE guild_id = ?").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM faqs WHERE guild_id = ?").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM custom_commands WHERE guild_id = ?").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM role_panels WHERE guild_id = ?").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM guild_configs WHERE guild_id = ?").bind(guildId).first<{ c: number }>(),
    db.prepare("SELECT id, subject, status, opener_tag, created_at FROM tickets WHERE guild_id = ? ORDER BY created_at DESC LIMIT 4").bind(guildId).all<{ id: string; subject: string; status: string; opener_tag: string; created_at: number }>(),
    db.prepare("SELECT id, reason, status, reporter_tag, created_at FROM reports WHERE guild_id = ? ORDER BY created_at DESC LIMIT 4").bind(guildId).all<{ id: string; reason: string; status: string; reporter_tag: string; created_at: number }>(),
    db.prepare("SELECT id, case_number, action, target_id, created_at FROM moderation_cases WHERE guild_id = ? ORDER BY created_at DESC LIMIT 4").bind(guildId).all<{ id: string; case_number: number; action: string; target_id: string; created_at: number }>(),
  ]);

  const breakdown: Record<string, number> = {
    config: configRow?.c ?? 0,
    streams: streamsRow?.c ?? 0,
    tickets: allTicketsRow?.c ?? 0,
    reports: allReportsRow?.c ?? 0,
    moderationCases: modCasesRow?.c ?? 0,
    scheduledPosts: allScheduledRow?.c ?? 0,
    rolePanels: rolePanelsRow?.c ?? 0,
    faqs: faqsRow?.c ?? 0,
    customCommands: commandsRow?.c ?? 0,
  };

  const totalRows = Object.values(breakdown).reduce((sum, count) => sum + count, 0);

  const recentActivity: ActivityEvent[] = [
    ...(recentTickets.results ?? []).map((t) => ({
      id: `ticket:${t.id}`,
      kind: "ticket" as const,
      title: `Ticket: ${t.subject}`,
      subtitle: `${t.opener_tag} · ${t.status}`,
      timestamp: t.created_at,
    })),
    ...(recentReports.results ?? []).map((r) => ({
      id: `report:${r.id}`,
      kind: "report" as const,
      title: `Report (${r.status})`,
      subtitle: `${r.reporter_tag} · ${r.reason.slice(0, 60)}`,
      timestamp: r.created_at,
    })),
    ...(recentCases.results ?? []).map((m) => ({
      id: `mod:${m.id}`,
      kind: "moderation" as const,
      title: `Case #${m.case_number} · ${m.action}`,
      subtitle: `Target ${m.target_id}`,
      timestamp: m.created_at,
    })),
  ]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 8);

  return {
    stats: {
      streamSources: streamsRow?.c ?? 0,
      openTickets: openTicketsRow?.c ?? 0,
      pendingReports: pendingReportsRow?.c ?? 0,
      scheduledPosts: scheduledRow?.c ?? 0,
      moderationCases: modCasesRow?.c ?? 0,
      faqs: faqsRow?.c ?? 0,
      customCommands: commandsRow?.c ?? 0,
      rolePanels: rolePanelsRow?.c ?? 0,
    },
    storageFootprint: {
      totalRows,
      breakdown,
      kvBindings: 0,
      retentionDays: {
        tickets: CLOSED_TICKET_RETENTION_DAYS,
        reports: CLOSED_REPORT_RETENTION_DAYS,
        modCases: MOD_CASE_RETENTION_DAYS,
        failedAnnouncements: FAILED_ANNOUNCEMENT_RETENTION_DAYS,
      },
    },
    recentActivity,
  };
}

export async function pruneArchivedGuildData(
  db: D1Database,
  guildId: string,
): Promise<PruneResult> {
  const [ticketsRes, reportsRes, announcementsRes, modCasesRes] = await Promise.all([
    db
      .prepare("DELETE FROM tickets WHERE guild_id = ? AND status = 'closed'")
      .bind(guildId)
      .run(),
    db
      .prepare(
        "DELETE FROM reports WHERE guild_id = ? AND status IN ('resolved', 'dismissed')",
      )
      .bind(guildId)
      .run(),
    db
      .prepare(
        "DELETE FROM scheduled_announcements WHERE guild_id = ? AND status = 'failed'",
      )
      .bind(guildId)
      .run(),
    db
      .prepare(
        `DELETE FROM moderation_cases
         WHERE guild_id = ? AND id NOT IN (
           SELECT id FROM moderation_cases
           WHERE guild_id = ?
           ORDER BY case_number DESC
           LIMIT ?
         )`,
      )
      .bind(guildId, guildId, MAX_MOD_CASES_PER_GUILD)
      .run(),
  ]);

  return {
    tickets: ticketsRes.meta?.changes ?? 0,
    reports: reportsRes.meta?.changes ?? 0,
    announcements: announcementsRes.meta?.changes ?? 0,
    modCases: modCasesRes.meta?.changes ?? 0,
  };
}

export async function pruneAllArchivedData(
  db: D1Database,
  now = Date.now(),
): Promise<PruneResult> {
  const ticketCutoff = now - CLOSED_TICKET_RETENTION_DAYS * DAY_MS;
  const reportCutoff = now - CLOSED_REPORT_RETENTION_DAYS * DAY_MS;
  const modCutoff = now - MOD_CASE_RETENTION_DAYS * DAY_MS;
  const announcementCutoff = now - FAILED_ANNOUNCEMENT_RETENTION_DAYS * DAY_MS;

  const [ticketsRes, reportsRes, modCutoffRes, announcementsRes] = await Promise.all([
    db
      .prepare(
        "DELETE FROM tickets WHERE status = 'closed' AND closed_at IS NOT NULL AND closed_at < ?",
      )
      .bind(ticketCutoff)
      .run(),
    db
      .prepare(
        "DELETE FROM reports WHERE status IN ('resolved', 'dismissed') AND updated_at < ?",
      )
      .bind(reportCutoff)
      .run(),
    db
      .prepare("DELETE FROM moderation_cases WHERE created_at < ?")
      .bind(modCutoff)
      .run(),
    db
      .prepare(
        "DELETE FROM scheduled_announcements WHERE status = 'failed' AND created_at < ?",
      )
      .bind(announcementCutoff)
      .run(),
  ]);

  let trimmedCases = modCutoffRes.meta?.changes ?? 0;
  const guilds = await db
    .prepare(
      "SELECT guild_id FROM moderation_cases GROUP BY guild_id HAVING COUNT(*) > ?",
    )
    .bind(MAX_MOD_CASES_PER_GUILD)
    .all<{ guild_id: string }>();

  for (const row of guilds.results ?? []) {
    const trim = await db
      .prepare(
        `DELETE FROM moderation_cases
         WHERE guild_id = ? AND id NOT IN (
           SELECT id FROM moderation_cases
           WHERE guild_id = ?
           ORDER BY case_number DESC
           LIMIT ?
         )`,
      )
      .bind(row.guild_id, row.guild_id, MAX_MOD_CASES_PER_GUILD)
      .run();
    trimmedCases += trim.meta?.changes ?? 0;
  }

  return {
    tickets: ticketsRes.meta?.changes ?? 0,
    reports: reportsRes.meta?.changes ?? 0,
    modCases: trimmedCases,
    announcements: announcementsRes.meta?.changes ?? 0,
  };
}
