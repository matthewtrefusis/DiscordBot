import { useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Database,
  Download,
  Radio,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { MODULE_METADATA } from "@shared/discord-constants";
import type {
  DiscordGuildMeta,
  GuildConfig,
  GuildHealthResponse,
  GuildOverviewResponse,
  ModuleKey,
} from "@shared/types";
import { api } from "../lib/api";
import { formatRelativeTime } from "../lib/format";
import { ChannelSelect } from "../components/ChannelSelect";
import { RoleSelect } from "../components/RoleSelect";
import { ToggleSwitch } from "../components/ToggleSwitch";

const SEGMENT_COLORS: Record<string, string> = {
  config: "#6366f1",
  streams: "#9146ff",
  tickets: "#06b6d4",
  reports: "#ef4444",
  moderationCases: "#f59e0b",
  scheduledPosts: "#ec4899",
  rolePanels: "#8b5cf6",
  faqs: "#22c55e",
  customCommands: "#38bdf8",
};

const BREAKDOWN_LABELS: Record<string, string> = {
  config: "Config",
  streams: "Streams",
  tickets: "Tickets",
  reports: "Reports",
  moderationCases: "Mod Cases",
  scheduledPosts: "Scheduled",
  rolePanels: "Role Panels",
  faqs: "FAQs",
  customCommands: "Commands",
};

export function OverviewPage({
  guildId,
  overview,
  meta,
  onReload,
  onRefreshMeta,
  notify,
}: {
  guildId: string;
  overview: GuildOverviewResponse;
  meta: DiscordGuildMeta;
  onReload: () => Promise<void>;
  onRefreshMeta: () => Promise<void>;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const [configDraft, setConfigDraft] = useState<GuildConfig>(overview.config);
  const [savingConfig, setSavingConfig] = useState(false);
  const [toggling, setToggling] = useState<ModuleKey | null>(null);
  const [pruning, setPruning] = useState(false);
  const [health, setHealth] = useState<GuildHealthResponse | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleToggle = async (key: ModuleKey, nextValue: boolean) => {
    setToggling(key);
    try {
      const updated = await api.updateConfig(guildId, {
        modules: { ...overview.config.modules, [key]: nextValue },
      });
      setConfigDraft(updated.config);
      await onReload();
      notify("success", `${nextValue ? "Enabled" : "Disabled"} ${key}.`);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not update module.");
    } finally {
      setToggling(null);
    }
  };

  const handleSaveChannels = async () => {
    setSavingConfig(true);
    try {
      await api.updateConfig(guildId, {
        modLogChannelId: configDraft.modLogChannelId,
        reportsChannelId: configDraft.reportsChannelId,
        ticketCategoryId: configDraft.ticketCategoryId,
        ticketStaffRoleId: configDraft.ticketStaffRoleId,
        ticketLogChannelId: configDraft.ticketLogChannelId,
      });
      await onReload();
      notify("success", "Core channels and roles saved.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Failed to save settings.");
    } finally {
      setSavingConfig(false);
    }
  };

  const handlePrune = async () => {
    setPruning(true);
    try {
      const res = await api.pruneStorage(guildId);
      const total =
        res.deleted.tickets +
        res.deleted.reports +
        res.deleted.modCases +
        res.deleted.announcements;
      await onReload();
      notify(
        "success",
        total > 0
          ? `Pruned ${total} archived record(s) from D1.`
          : "Storage is already clean — nothing to prune.",
      );
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Prune failed.");
    } finally {
      setPruning(false);
    }
  };

  const handleRunHealthCheck = async () => {
    setCheckingHealth(true);
    try {
      const result = await api.getHealth(guildId);
      setHealth(result);
      const errors = result.checks.filter((c) => c.status === "error").length;
      notify(
        errors > 0 ? "error" : "success",
        errors > 0
          ? `Health check found ${errors} issue(s) to fix.`
          : "All configured bot permissions look healthy!",
      );
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Health check failed.");
    } finally {
      setCheckingHealth(false);
    }
  };

  const handleExportBackup = async () => {
    setExporting(true);
    try {
      const backup = await api.exportBackup(guildId);
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `matthews-bot-backup-${guildId}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      notify("success", "Exported server configuration backup JSON.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const res = await api.importBackup(guildId, parsed);
      await onReload();
      notify(
        "success",
        `Imported config, ${res.imported.faqs} FAQ(s), ${res.imported.rolePanels} role panel(s), ${res.imported.customCommands} command(s).`,
      );
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not import backup JSON.",
      );
    } finally {
      setImporting(false);
    }
  };

  const { stats, storageFootprint, recentActivity } = overview;
  const maxBar = Math.max(storageFootprint.totalRows, 1);

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="page-subtitle">
            Toggle modules, verify Discord permissions, back up settings, and keep your Cloudflare footprint minimal.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => void onRefreshMeta()}
        >
          <RefreshCw size={14} />
          Sync Discord Channels
        </button>
      </div>

      <section className="grid-4">
        <div className="stat-card">
          <div className="stat-top">
            <span>Stream Sources</span>
            <Radio size={16} color="#9146ff" />
          </div>
          <div className="stat-value">{stats.streamSources}</div>
          <span className="stat-note">Cap: 10 per server</span>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Open Tickets</span>
            <Ticket size={16} color="#06b6d4" />
          </div>
          <div className="stat-value">{stats.openTickets}</div>
          <span className="stat-note">Transcripts stored in Discord</span>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Pending Reports</span>
            <ShieldAlert size={16} color="#ef4444" />
          </div>
          <div className="stat-value">{stats.pendingReports}</div>
          <span className="stat-note">Auto-pruned 14d after close</span>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Scheduled Posts</span>
            <CalendarClock size={16} color="#8b5cf6" />
          </div>
          <div className="stat-value">{stats.scheduledPosts}</div>
          <span className="stat-note">Deleted immediately on send</span>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Cloudflare Storage Footprint & Backup</h2>
            <p className="card-desc">
              Zero KV bindings · Stateless OAuth cookies · Automatic daily cleanup at 03:00 UTC.
            </p>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e) => void handleImportFile(e)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleExportBackup}
              disabled={exporting}
            >
              <Download size={14} />
              {exporting ? "Exporting…" : "Export JSON"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
            >
              <Upload size={14} />
              {importing ? "Importing…" : "Import JSON"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handlePrune}
              disabled={pruning}
            >
              <Trash2 size={14} />
              {pruning ? "Pruning…" : "Prune Archived"}
            </button>
          </div>
        </div>

        <div className="row-between" style={{ marginBottom: 10 }}>
          <div className="row">
            <Database size={16} color="#22c55e" />
            <strong>{storageFootprint.totalRows} total D1 rows</strong>
            <span className="badge badge-success">0 KV keys</span>
          </div>
          <span className="field-hint">
            Retention: Tickets {storageFootprint.retentionDays.tickets}d · Reports{" "}
            {storageFootprint.retentionDays.reports}d · Cases{" "}
            {storageFootprint.retentionDays.modCases}d · Failed posts{" "}
            {storageFootprint.retentionDays.failedAnnouncements}d
          </span>
        </div>

        <div className="storage-bar" aria-label="D1 storage row breakdown">
          {Object.entries(storageFootprint.breakdown).map(([key, count]) =>
            count > 0 ? (
              <div
                key={key}
                className="storage-segment"
                style={{
                  width: `${(count / maxBar) * 100}%`,
                  background: SEGMENT_COLORS[key] ?? "#6366f1",
                }}
                title={`${BREAKDOWN_LABELS[key] ?? key}: ${count} row(s)`}
              />
            ) : null,
          )}
        </div>

        <div className="row" style={{ marginTop: 12, gap: 14 }}>
          {Object.entries(storageFootprint.breakdown).map(([key, count]) => (
            <span
              key={key}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                color: "var(--text-secondary)",
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: SEGMENT_COLORS[key] ?? "#6366f1",
                }}
              />
              {BREAKDOWN_LABELS[key] ?? key}:{" "}
              <strong style={{ color: "var(--text-primary)" }}>{count}</strong>
            </span>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Bot Permissions & Channel Health Check</h2>
            <p className="card-desc">
              Live check for Attach Files, Manage Channels, and role hierarchy (zero data stored).
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleRunHealthCheck}
            disabled={checkingHealth}
          >
            <ShieldCheck size={14} />
            {checkingHealth ? "Checking…" : "Run Health Check"}
          </button>
        </div>

        {!health ? (
          <p className="card-desc">
            Click <strong>Run Health Check</strong> to inspect live Discord permissions across your configured channels and role panels.
          </p>
        ) : (
          <div className="grid-2">
            {health.checks.map((check) => (
              <div key={check.id} className="module-tile">
                <div>
                  <div className="row" style={{ gap: 7 }}>
                    {check.status === "ok" ? (
                      <CheckCircle2 size={15} color="#22c55e" />
                    ) : check.status === "warn" ? (
                      <AlertTriangle size={15} color="#f59e0b" />
                    ) : (
                      <XCircle size={15} color="#ef4444" />
                    )}
                    <span className="module-tile-title">{check.label}</span>
                  </div>
                  <div className="module-tile-desc">{check.detail}</div>
                </div>
                <span
                  className={`badge ${
                    check.status === "ok"
                      ? "badge-success"
                      : check.status === "warn"
                        ? "badge-warning"
                        : "badge-danger"
                  }`}
                >
                  {check.status === "ok"
                    ? "OK"
                    : check.status === "warn"
                      ? "Notice"
                      : "Missing"}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Feature Modules</h2>
            <p className="card-desc">Enable or disable modules per server immediately.</p>
          </div>
        </div>

        <div className="grid-2">
          {MODULE_METADATA.map((mod) => (
            <div key={mod.key} className="module-tile">
              <div>
                <div className="module-tile-title">{mod.label}</div>
                <div className="module-tile-desc">{mod.description}</div>
              </div>
              <ToggleSwitch
                checked={overview.config.modules[mod.key]}
                disabled={toggling === mod.key}
                label={`Toggle ${mod.label}`}
                onChange={(next) => void handleToggle(mod.key, next)}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="grid-composer">
        <div className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">Core Channels & Roles</h2>
              <p className="card-desc">
                Logs, reports, and ticket transcripts live permanently inside these Discord channels.
              </p>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="cfg-modlog">
                Moderation Log Channel
              </label>
              <ChannelSelect
                id="cfg-modlog"
                value={configDraft.modLogChannelId}
                channels={meta.channels}
                onChange={(v) => setConfigDraft({ ...configDraft, modLogChannelId: v })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cfg-reports">
                Moderator Reports Channel
              </label>
              <ChannelSelect
                id="cfg-reports"
                value={configDraft.reportsChannelId}
                channels={meta.channels}
                onChange={(v) => setConfigDraft({ ...configDraft, reportsChannelId: v })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cfg-tcat">
                Ticket Category
              </label>
              <ChannelSelect
                id="cfg-tcat"
                value={configDraft.ticketCategoryId}
                channels={meta.categories}
                isCategory
                placeholder="Select category…"
                onChange={(v) => setConfigDraft({ ...configDraft, ticketCategoryId: v })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cfg-tlog">
                Ticket Transcript Channel
              </label>
              <ChannelSelect
                id="cfg-tlog"
                value={configDraft.ticketLogChannelId}
                channels={meta.channels}
                onChange={(v) => setConfigDraft({ ...configDraft, ticketLogChannelId: v })}
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cfg-tstaff">
              Ticket Staff Role
            </label>
            <RoleSelect
              id="cfg-tstaff"
              value={configDraft.ticketStaffRoleId}
              roles={meta.roles}
              onChange={(v) => setConfigDraft({ ...configDraft, ticketStaffRoleId: v })}
            />
          </div>

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSaveChannels}
              disabled={savingConfig}
            >
              <Save size={15} />
              {savingConfig ? "Saving…" : "Save Core Channels"}
            </button>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Recent Activity</h2>
              <p className="card-desc">Latest active tickets, reports, and mod cases.</p>
            </div>
            <Activity size={16} color="#6c738f" />
          </div>

          {recentActivity.length === 0 ? (
            <p className="card-desc" style={{ padding: "12px 0" }}>
              No recent activity yet. New tickets, reports, and moderation actions will appear here.
            </p>
          ) : (
            <div className="stack-sm">
              {recentActivity.map((event) => (
                <div
                  key={event.id}
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: "var(--bg-card-elevated)",
                    border: "1px solid var(--border-subtle)",
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{event.title}</div>
                    <div
                      className="card-desc"
                      style={{
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {event.subtitle}
                    </div>
                  </div>
                  <span className="field-hint" style={{ whiteSpace: "nowrap" }}>
                    {formatRelativeTime(event.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
