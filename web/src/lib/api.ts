import type {
  AppealType,
  AuthMeResponse,
  CompanionGuildStatusResponse,
  CompanionPresenceConfig,
  CompanionWelcomeConfig,
  CustomCommand,
  DiscordGuildMeta,
  EmbedDraft,
  FaqItem,
  GuildBackupPayload,
  GuildConfig,
  GuildHealthResponse,
  GuildOverviewResponse,
  ManageableGuild,
  ModerationAction,
  ModerationCase,
  PruneResult,
  PublicAppealPageResponse,
  Report,
  ReportStatus,
  RolePanel,
  RolePanelItem,
  ScheduledAnnouncement,
  StorageFootprint,
  StreamPlatform,
  StreamSource,
  Ticket,
  TicketPanelButton,
  TicketStatus,
} from "@shared/types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET" && method !== "HEAD") {
    headers["X-Requested-With"] = "fetch";
  }

  const response = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string };
      if (typeof data?.error === "string") {
        message = data.error;
      }
    } catch {
      // ignore parse failure
    }
    throw new ApiError(response.status, message);
  }
  return (await response.json()) as T;
}

export const api = {
  authMe: () => request<AuthMeResponse>("/api/auth/me"),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),

  getPublicAppeal: (guildId: string) =>
    request<PublicAppealPageResponse>(`/api/appeals/${guildId}`),
  submitAppeal: (
    guildId: string,
    payload: { appealType: AppealType; answers: string[] },
  ) =>
    request<{ ok: boolean; appealId: string; cooldownUntil: number }>(
      `/api/appeals/${guildId}`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  listGuilds: (refresh = false) =>
    request<{ guilds: ManageableGuild[] }>(
      `/api/guilds${refresh ? "?refresh=1" : ""}`,
    ),
  getGuildMeta: (guildId: string, refresh = false) =>
    request<DiscordGuildMeta>(
      `/api/guilds/${guildId}/discord-meta${refresh ? "?refresh=1" : ""}`,
    ),
  getOverview: (guildId: string) =>
    request<GuildOverviewResponse>(`/api/guilds/${guildId}/overview`),
  updateConfig: (guildId: string, patch: Partial<GuildConfig>) =>
    request<{ config: GuildConfig }>(`/api/guilds/${guildId}/config`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  pruneStorage: (guildId: string) =>
    request<{ deleted: PruneResult; storageFootprint: StorageFootprint }>(
      `/api/guilds/${guildId}/prune`,
      { method: "POST" },
    ),
  getHealth: (guildId: string) =>
    request<GuildHealthResponse>(`/api/guilds/${guildId}/health`),
  getCompanion: (guildId: string) =>
    request<CompanionGuildStatusResponse>(`/api/guilds/${guildId}/companion`),
  updateCompanionPresence: (guildId: string, presence: CompanionPresenceConfig) =>
    request<{ presence: CompanionPresenceConfig }>(
      `/api/guilds/${guildId}/companion/presence`,
      {
        method: "PATCH",
        body: JSON.stringify(presence),
      },
    ),
  testCompanionWelcome: (guildId: string, welcome?: CompanionWelcomeConfig) =>
    request<{ ok: boolean; channelId: string }>(
      `/api/guilds/${guildId}/companion/test-welcome`,
      {
        method: "POST",
        body: JSON.stringify(welcome ? { welcome } : {}),
      },
    ),
  exportBackup: (guildId: string) =>
    request<GuildBackupPayload>(`/api/guilds/${guildId}/export`),
  importBackup: (guildId: string, payload: unknown) =>
    request<{
      ok: boolean;
      imported: {
        config: boolean;
        faqs: number;
        rolePanels: number;
        customCommands: number;
      };
    }>(`/api/guilds/${guildId}/import`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listStreams: (guildId: string) =>
    request<{ sources: StreamSource[] }>(`/api/guilds/${guildId}/streams`),
  createStream: (
    guildId: string,
    payload: {
      input: string;
      platformHint?: StreamPlatform;
      targetChannelId?: string | null;
      mentionRoleId?: string | null;
      customTemplate?: string | null;
      notifyLive: boolean;
      notifyVideos: boolean;
      excludeShorts?: boolean;
      editOnOffline?: boolean;
    },
  ) =>
    request<{ source: StreamSource }>(`/api/guilds/${guildId}/streams`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateStream: (
    guildId: string,
    id: string,
    payload: Partial<{
      targetChannelId: string | null;
      mentionRoleId: string | null;
      customTemplate: string | null;
      notifyLive: boolean;
      notifyVideos: boolean;
      excludeShorts: boolean;
      editOnOffline: boolean;
      paused: boolean;
    }>,
  ) =>
    request<{ source: StreamSource }>(`/api/guilds/${guildId}/streams/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteStream: (guildId: string, id: string) =>
    request<{ ok: boolean }>(`/api/guilds/${guildId}/streams/${id}`, {
      method: "DELETE",
    }),
  testStream: (guildId: string, id?: string) =>
    request<{ ok: boolean; channelId: string }>(
      id
        ? `/api/guilds/${guildId}/streams/${id}/test`
        : `/api/guilds/${guildId}/streams/test`,
      { method: "POST" },
    ),

  deployTicketPanel: (
    guildId: string,
    payload: {
      channelId: string;
      title: string;
      description: string;
      buttonLabel?: string;
      buttons?: TicketPanelButton[];
      color: number;
    },
  ) =>
    request<{ ok: boolean; messageId: string; channelId: string }>(
      `/api/guilds/${guildId}/tickets/panels/deploy`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  listTickets: (guildId: string, status?: TicketStatus) =>
    request<{ tickets: Ticket[] }>(
      `/api/guilds/${guildId}/tickets${status ? `?status=${status}` : ""}`,
    ),
  closeTicket: (guildId: string, id: string) =>
    request<{ ticket: Ticket }>(`/api/guilds/${guildId}/tickets/${id}/close`, {
      method: "PATCH",
    }),
  deleteTicket: (guildId: string, id: string) =>
    request<{ ok: boolean }>(`/api/guilds/${guildId}/tickets/${id}`, {
      method: "DELETE",
    }),

  listReports: (guildId: string, status?: ReportStatus) =>
    request<{ reports: Report[] }>(
      `/api/guilds/${guildId}/reports${status ? `?status=${status}` : ""}`,
    ),
  updateReport: (
    guildId: string,
    id: string,
    payload: { status: ReportStatus; moderatorNote?: string | null },
  ) =>
    request<{ report: Report }>(`/api/guilds/${guildId}/reports/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  listModCases: (
    guildId: string,
    filters?: { action?: ModerationAction; targetId?: string },
  ) => {
    const qs = new URLSearchParams();
    if (filters?.action) qs.set("action", filters.action);
    if (filters?.targetId) qs.set("targetId", filters.targetId);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ cases: ModerationCase[] }>(
      `/api/guilds/${guildId}/moderation/cases${suffix}`,
    );
  },
  deleteModCase: (guildId: string, id: string) =>
    request<{ ok: boolean }>(
      `/api/guilds/${guildId}/moderation/cases/${id}`,
      { method: "DELETE" },
    ),

  sendAnnouncement: (
    guildId: string,
    payload: { channelId: string; content: string; embed: EmbedDraft },
  ) =>
    request<{ ok: boolean; messageId: string }>(
      `/api/guilds/${guildId}/announcements/send`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  listScheduledAnnouncements: (guildId: string) =>
    request<{ announcements: ScheduledAnnouncement[] }>(
      `/api/guilds/${guildId}/announcements/scheduled`,
    ),
  scheduleAnnouncement: (
    guildId: string,
    payload: {
      channelId: string;
      title: string;
      content: string;
      embed: EmbedDraft;
      scheduledFor: number;
    },
  ) =>
    request<{ announcement: ScheduledAnnouncement }>(
      `/api/guilds/${guildId}/announcements/scheduled`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  deleteScheduledAnnouncement: (guildId: string, id: string) =>
    request<{ ok: boolean }>(
      `/api/guilds/${guildId}/announcements/scheduled/${id}`,
      { method: "DELETE" },
    ),

  listRolePanels: (guildId: string) =>
    request<{ panels: RolePanel[] }>(`/api/guilds/${guildId}/role-panels`),
  createRolePanel: (
    guildId: string,
    payload: {
      channelId: string;
      title: string;
      description: string;
      color: number;
      roles: RolePanelItem[];
    },
  ) =>
    request<{ panel: RolePanel }>(`/api/guilds/${guildId}/role-panels`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateRolePanel: (
    guildId: string,
    id: string,
    payload: {
      channelId: string;
      title: string;
      description: string;
      color: number;
      roles: RolePanelItem[];
    },
  ) =>
    request<{ panel: RolePanel }>(`/api/guilds/${guildId}/role-panels/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deployRolePanel: (guildId: string, id: string) =>
    request<{ panel: RolePanel }>(
      `/api/guilds/${guildId}/role-panels/${id}/deploy`,
      { method: "POST" },
    ),
  deleteRolePanel: (guildId: string, id: string) =>
    request<{ ok: boolean }>(`/api/guilds/${guildId}/role-panels/${id}`, {
      method: "DELETE",
    }),

  listFaqs: (guildId: string) =>
    request<{ faqs: FaqItem[] }>(`/api/guilds/${guildId}/faqs`),
  createFaq: (
    guildId: string,
    payload: { question: string; answer: string; category: string; slug?: string },
  ) =>
    request<{ faq: FaqItem }>(`/api/guilds/${guildId}/faqs`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateFaq: (
    guildId: string,
    id: string,
    payload: { question: string; answer: string; category: string; slug?: string },
  ) =>
    request<{ faq: FaqItem }>(`/api/guilds/${guildId}/faqs/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteFaq: (guildId: string, id: string) =>
    request<{ ok: boolean }>(`/api/guilds/${guildId}/faqs/${id}`, {
      method: "DELETE",
    }),

  listCustomCommands: (guildId: string) =>
    request<{ commands: CustomCommand[] }>(
      `/api/guilds/${guildId}/custom-commands`,
    ),
  createCustomCommand: (
    guildId: string,
    payload: {
      name: string;
      description: string;
      responseType: "text" | "embed";
      responseContent: string;
      embed: EmbedDraft | null;
      ephemeral: boolean;
    },
  ) =>
    request<{ command: CustomCommand; warning: string | null }>(
      `/api/guilds/${guildId}/custom-commands`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  updateCustomCommand: (
    guildId: string,
    id: string,
    payload: {
      name: string;
      description: string;
      responseType: "text" | "embed";
      responseContent: string;
      embed: EmbedDraft | null;
      ephemeral: boolean;
    },
  ) =>
    request<{ command: CustomCommand; warning: string | null }>(
      `/api/guilds/${guildId}/custom-commands/${id}`,
      { method: "PUT", body: JSON.stringify(payload) },
    ),
  deleteCustomCommand: (guildId: string, id: string) =>
    request<{ ok: boolean }>(`/api/guilds/${guildId}/custom-commands/${id}`, {
      method: "DELETE",
    }),
};
