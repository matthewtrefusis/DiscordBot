import { useEffect, useState } from "react";
import { Check, Lock, Plus, Save, Send, ShieldAlert, Ticket, Trash2 } from "lucide-react";
import { EMBED_COLOR_PRESETS } from "@shared/discord-constants";
import type {
  DiscordGuildMeta,
  GuildConfig,
  ModerationAction,
  ModerationCase,
  Report,
  ReportStatus,
  RoleButtonStyle,
  Ticket as TicketRecord,
  TicketPanelButton,
  TicketStatus,
} from "@shared/types";
import { api } from "../lib/api";
import { formatDateTime, formatRelativeTime } from "../lib/format";
import { ChannelSelect } from "../components/ChannelSelect";
import { RoleSelect } from "../components/RoleSelect";
import { DiscordPreview } from "../components/DiscordPreview";
import { EmptyState } from "../components/EmptyState";

type Tab = "panels" | "tickets" | "reports" | "cases";

const TICKET_BUTTON_PRESETS: TicketPanelButton[] = [
  { label: "General", category: "general", emoji: "💬", style: 1 },
  { label: "Billing", category: "billing", emoji: "💳", style: 2 },
  { label: "Collab", category: "collab", emoji: "🤝", style: 3 },
  { label: "Appeal", category: "appeal", emoji: "⚖️", style: 4 },
];

function slugifyCategory(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
}

export function TicketsReportsPage({
  guildId,
  config,
  meta,
  onChanged,
  notify,
}: {
  guildId: string;
  config: GuildConfig;
  meta: DiscordGuildMeta;
  onChanged: () => Promise<void>;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("panels");

  // Ticket setup + stateless panel composer
  const [ticketCategoryId, setTicketCategoryId] = useState<string | null>(config.ticketCategoryId);
  const [ticketStaffRoleId, setTicketStaffRoleId] = useState<string | null>(config.ticketStaffRoleId);
  const [ticketLogChannelId, setTicketLogChannelId] = useState<string | null>(config.ticketLogChannelId);
  const [reportsChannelId, setReportsChannelId] = useState<string | null>(config.reportsChannelId);
  const [modLogChannelId, setModLogChannelId] = useState<string | null>(config.modLogChannelId);
  const [modDmEnabled, setModDmEnabled] = useState(config.modDmEnabled);
  const [modAppealUrl, setModAppealUrl] = useState(config.modAppealUrl ?? "");
  const [savingSetup, setSavingSetup] = useState(false);

  const [panelChannelId, setPanelChannelId] = useState<string | null>(meta.channels[0]?.id ?? null);
  const [panelTitle, setPanelTitle] = useState("Need Support?");
  const [panelDesc, setPanelDesc] = useState(
    "Pick a category below to open a private ticket channel with our staff team. When closed, a Markdown transcript is saved directly to Discord.",
  );
  const [panelButtons, setPanelButtons] = useState<TicketPanelButton[]>([
    { label: "General Support", category: "general", emoji: "💬", style: 1 },
    { label: "Sponsor / Collab", category: "collab", emoji: "🤝", style: 3 },
    { label: "Ban Appeal", category: "appeal", emoji: "⚖️", style: 4 },
  ]);
  const [panelColor, setPanelColor] = useState<number>(0x6366f1);
  const [deploying, setDeploying] = useState(false);

  // Tickets
  const [ticketFilter, setTicketFilter] = useState<"" | TicketStatus>("");
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [deletingTicketId, setDeletingTicketId] = useState<string | null>(null);

  // Reports
  const [reportFilter, setReportFilter] = useState<"" | ReportStatus>("");
  const [reports, setReports] = useState<Report[]>([]);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  // Moderation cases
  const [actionFilter, setActionFilter] = useState<"" | ModerationAction>("");
  const [cases, setCases] = useState<ModerationCase[]>([]);

  const loadTickets = async (filter: "" | TicketStatus = ticketFilter) => {
    const res = await api.listTickets(guildId, filter || undefined);
    setTickets(res.tickets);
  };

  const loadReports = async (filter: "" | ReportStatus = reportFilter) => {
    const res = await api.listReports(guildId, filter || undefined);
    setReports(res.reports);
  };

  const loadCases = async (filter: "" | ModerationAction = actionFilter) => {
    const res = await api.listModCases(
      guildId,
      filter ? { action: filter } : undefined,
    );
    setCases(res.cases);
  };

  useEffect(() => {
    void loadTickets().catch(() => {});
    void loadReports().catch(() => {});
    void loadCases().catch(() => {});
  }, [guildId]);

  const handleSaveSetup = async () => {
    setSavingSetup(true);
    try {
      await api.updateConfig(guildId, {
        ticketCategoryId,
        ticketStaffRoleId,
        ticketLogChannelId,
        reportsChannelId,
        modLogChannelId,
        modDmEnabled,
        modAppealUrl: modAppealUrl.trim() ? modAppealUrl.trim() : null,
      });
      await onChanged();
      notify("success", "Ticket, report, and moderation settings saved.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not save setup.");
    } finally {
      setSavingSetup(false);
    }
  };

  const handleAddPreset = (preset: TicketPanelButton) => {
    if (panelButtons.length >= 5) return;
    if (panelButtons.some((b) => b.category === preset.category)) return;
    setPanelButtons((prev) => [...prev, { ...preset }]);
  };

  const handleDeployPanel = async () => {
    if (!panelChannelId) {
      notify("error", "Choose a channel to deploy the ticket panel.");
      return;
    }
    const buttons = panelButtons
      .map((btn) => ({
        label: btn.label.trim(),
        category: slugifyCategory(btn.category || btn.label) || "general",
        emoji: btn.emoji?.trim() || undefined,
        style: btn.style,
      }))
      .filter((btn) => btn.label.length > 0);
    if (buttons.length === 0) {
      notify("error", "Add at least one ticket category button with a label.");
      return;
    }
    setDeploying(true);
    try {
      await api.deployTicketPanel(guildId, {
        channelId: panelChannelId,
        title: panelTitle,
        description: panelDesc,
        buttons,
        color: panelColor,
      });
      notify("success", "Stateless ticket panel posted to Discord (0 D1 rows stored)!");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Failed to deploy panel.");
    } finally {
      setDeploying(false);
    }
  };

  const handleCloseTicket = async (t: TicketRecord) => {
    try {
      const res = await api.closeTicket(guildId, t.id);
      setTickets((prev) => prev.map((x) => (x.id === t.id ? res.ticket : x)));
      await onChanged();
      notify("success", "Ticket closed — Markdown transcript uploaded to Discord!");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Failed to close ticket.");
    }
  };

  const handleDeleteTicket = async (t: TicketRecord) => {
    setDeletingTicketId(t.id);
    try {
      await api.deleteTicket(guildId, t.id);
      setTickets((prev) => prev.filter((x) => x.id !== t.id));
      await onChanged();
      notify("success", "Closed ticket channel and record deleted.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Failed to delete ticket.");
    } finally {
      setDeletingTicketId(null);
    }
  };

  const handleUpdateReport = async (r: Report, status: ReportStatus) => {
    try {
      const moderatorNote = noteDrafts[r.id] ?? r.moderatorNote ?? null;
      const res = await api.updateReport(guildId, r.id, { status, moderatorNote });
      setReports((prev) => prev.map((x) => (x.id === r.id ? res.report : x)));
      await onChanged();
      notify("success", `Report marked ${status}.`);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Failed to update report.");
    }
  };

  const handleDeleteCase = async (id: string) => {
    try {
      await api.deleteModCase(guildId, id);
      setCases((prev) => prev.filter((c) => c.id !== id));
      await onChanged();
      notify("success", "Removed moderation case.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Delete failed.");
    }
  };

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Tickets, Reports & Moderation</h1>
          <p className="page-subtitle">
            Discord holds permanent archives (transcript files, report embeds, mod logs) while D1 retains only compact active records.
          </p>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "panels"} className={`tab-btn ${tab === "panels" ? "active" : ""}`} onClick={() => setTab("panels")}>
          Panel Designer
        </button>
        <button type="button" role="tab" aria-selected={tab === "tickets"} className={`tab-btn ${tab === "tickets" ? "active" : ""}`} onClick={() => setTab("tickets")}>
          Tickets ({tickets.filter((t) => t.status !== "closed").length})
        </button>
        <button type="button" role="tab" aria-selected={tab === "reports"} className={`tab-btn ${tab === "reports" ? "active" : ""}`} onClick={() => setTab("reports")}>
          Reports ({reports.filter((r) => r.status === "open" || r.status === "reviewing").length})
        </button>
        <button type="button" role="tab" aria-selected={tab === "cases"} className={`tab-btn ${tab === "cases" ? "active" : ""}`} onClick={() => setTab("cases")}>
          Mod Cases ({cases.length})
        </button>
      </div>

      {tab === "panels" ? (
        <div className="stack-lg">
          <div className="card stack-md">
            <h2 className="card-title">Routing, Moderation DMs & Staff Permissions</h2>
            <div className="form-grid-2">
              <div className="field">
                <label className="field-label">Ticket Category</label>
                <ChannelSelect value={ticketCategoryId} channels={meta.categories} isCategory placeholder="Select category…" onChange={setTicketCategoryId} />
              </div>
              <div className="field">
                <label className="field-label">Ticket Staff Role</label>
                <RoleSelect value={ticketStaffRoleId} roles={meta.roles} onChange={setTicketStaffRoleId} />
              </div>
              <div className="field">
                <label className="field-label">Transcript Channel (Discord Archive)</label>
                <ChannelSelect value={ticketLogChannelId} channels={meta.channels} onChange={setTicketLogChannelId} />
              </div>
              <div className="field">
                <label className="field-label">Moderator Reports Channel</label>
                <ChannelSelect value={reportsChannelId} channels={meta.channels} onChange={setReportsChannelId} />
              </div>
              <div className="field">
                <label className="field-label">Moderation Log Channel</label>
                <ChannelSelect value={modLogChannelId} channels={meta.channels} onChange={setModLogChannelId} />
              </div>
              <div className="field">
                <label className="field-label">Optional Appeal URL</label>
                <input
                  type="url"
                  className="input"
                  placeholder="https://forms.example.com/appeal"
                  value={modAppealUrl}
                  onChange={(e) => setModAppealUrl(e.target.value)}
                />
                <span className="field-hint">
                  Adds a &ldquo;Submit Appeal&rdquo; button to moderation DMs when set.
                </span>
              </div>
            </div>
            <label className="row" style={{ fontSize: 13.5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={modDmEnabled}
                onChange={(e) => setModDmEnabled(e.target.checked)}
              />
              <span>
                <strong>DM Moderated Members</strong>{" "}
                <span className="field-hint">
                  (Warns, timeouts, kicks, and bans attempt a private DM first; closed DMs fail silently.)
                </span>
              </span>
            </label>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-primary" onClick={handleSaveSetup} disabled={savingSetup}>
                <Save size={15} />
                {savingSetup ? "Saving…" : "Save Routing & Settings"}
              </button>
            </div>
          </div>

          <div className="grid-composer">
            <div className="card stack-md">
              <div>
                <h2 className="card-title">Stateless Ticket Panel Designer</h2>
                <p className="card-desc">
                  Posts 1–5 category buttons directly to Discord — uses 0 D1 database rows.
                </p>
              </div>
              <div className="field">
                <label className="field-label">Deploy Channel</label>
                <ChannelSelect value={panelChannelId} channels={meta.channels} onChange={setPanelChannelId} />
              </div>
              <div className="field">
                <label className="field-label">Embed Title</label>
                <input className="input" value={panelTitle} onChange={(e) => setPanelTitle(e.target.value)} />
              </div>
              <div className="field">
                <label className="field-label">Description</label>
                <textarea className="textarea" value={panelDesc} onChange={(e) => setPanelDesc(e.target.value)} />
              </div>

              <div className="stack-sm">
                <div className="row-between">
                  <span className="field-label">Category Buttons ({panelButtons.length}/5)</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={panelButtons.length >= 5}
                    onClick={() =>
                      setPanelButtons((prev) => [
                        ...prev,
                        { label: "Support", category: `topic-${prev.length + 1}`, emoji: "🎫", style: 1 },
                      ])
                    }
                  >
                    <Plus size={13} />
                    Add Button
                  </button>
                </div>

                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <span className="field-hint">Quick presets:</span>
                  {TICKET_BUTTON_PRESETS.map((preset) => {
                    const exists = panelButtons.some((b) => b.category === preset.category);
                    return (
                      <button
                        key={preset.category}
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={panelButtons.length >= 5 || exists}
                        onClick={() => handleAddPreset(preset)}
                        style={{ border: "1px solid var(--border-subtle)" }}
                      >
                        {preset.emoji} {preset.label}
                      </button>
                    );
                  })}
                </div>

                {panelButtons.map((btn, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1.2fr 1fr 64px 96px auto",
                      gap: 7,
                      alignItems: "center",
                    }}
                  >
                    <input
                      className="input"
                      placeholder="Button label"
                      maxLength={80}
                      value={btn.label}
                      onChange={(e) => {
                        const copy = [...panelButtons];
                        copy[idx] = { ...copy[idx], label: e.target.value };
                        setPanelButtons(copy);
                      }}
                    />
                    <input
                      className="input mono"
                      placeholder="slug"
                      maxLength={24}
                      value={btn.category}
                      onChange={(e) => {
                        const copy = [...panelButtons];
                        copy[idx] = {
                          ...copy[idx],
                          category: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                        };
                        setPanelButtons(copy);
                      }}
                    />
                    <input
                      className="input"
                      placeholder="Emoji"
                      value={btn.emoji ?? ""}
                      onChange={(e) => {
                        const copy = [...panelButtons];
                        copy[idx] = { ...copy[idx], emoji: e.target.value };
                        setPanelButtons(copy);
                      }}
                    />
                    <select
                      className="select"
                      value={btn.style}
                      onChange={(e) => {
                        const copy = [...panelButtons];
                        copy[idx] = {
                          ...copy[idx],
                          style: Number(e.target.value) as RoleButtonStyle,
                        };
                        setPanelButtons(copy);
                      }}
                    >
                      <option value={1}>Blurple</option>
                      <option value={2}>Slate</option>
                      <option value={3}>Green</option>
                      <option value={4}>Red</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={panelButtons.length <= 1}
                      onClick={() => setPanelButtons((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove ticket button"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="field">
                <span className="field-label">Accent Color</span>
                <div className="row" style={{ gap: 6, paddingTop: 4 }}>
                  {EMBED_COLOR_PRESETS.slice(0, 6).map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      className={`swatch ${panelColor === preset.value ? "active" : ""}`}
                      style={{ background: preset.hex }}
                      onClick={() => setPanelColor(preset.value)}
                    />
                  ))}
                </div>
              </div>
              <button type="button" className="btn btn-primary" onClick={handleDeployPanel} disabled={deploying}>
                <Send size={15} />
                {deploying ? "Deploying…" : "Deploy Panel to Discord"}
              </button>
            </div>

            <div className="card stack-sm">
              <h2 className="card-title">Live Discord Preview</h2>
              <DiscordPreview
                embed={{
                  title: panelTitle,
                  description: panelDesc,
                  color: panelColor,
                  footerText: "Pick a category below to open a private ticket.",
                }}
                buttons={panelButtons.map((b) => ({
                  label: b.label || "Open Ticket",
                  style: b.style,
                  emoji: b.emoji || undefined,
                }))}
              />
            </div>
          </div>
        </div>
      ) : null}

      {tab === "tickets" ? (
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <h2 className="card-title">Support Tickets</h2>
              <p className="card-desc">
                Closed tickets auto-prune after 7 days; transcripts live in Discord as `.md` files.
              </p>
            </div>
            <select
              className="select"
              style={{ width: 160 }}
              value={ticketFilter}
              onChange={(e) => {
                const next = e.target.value as "" | TicketStatus;
                setTicketFilter(next);
                void loadTickets(next);
              }}
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="claimed">Claimed</option>
              <option value="closed">Closed</option>
            </select>
          </div>

          {tickets.length === 0 ? (
            <EmptyState
              icon={<Ticket size={20} />}
              title="No tickets found"
              description="Tickets opened from your deployed button panel or /ticket open will appear here."
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Opened By</th>
                    <th>Claimed By</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th style={{ textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{t.subject}</div>
                        <span className="field-hint mono">#{t.channelId.slice(-6)}</span>
                      </td>
                      <td>{t.openerTag}</td>
                      <td className="field-hint">{t.claimedByTag ?? "Unclaimed"}</td>
                      <td>
                        <span
                          className={`badge ${
                            t.status === "open"
                              ? "badge-success"
                              : t.status === "claimed"
                                ? "badge-warning"
                                : "badge-neutral"
                          }`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="field-hint">{formatRelativeTime(t.createdAt)}</td>
                      <td style={{ textAlign: "right" }}>
                        {t.status !== "closed" ? (
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleCloseTicket(t)}>
                            <Lock size={13} />
                            Close & Upload Transcript
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={deletingTicketId === t.id}
                            onClick={() => void handleDeleteTicket(t)}
                          >
                            <Trash2 size={13} />
                            {deletingTicketId === t.id ? "Deleting…" : "Delete Ticket"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {tab === "reports" ? (
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <h2 className="card-title">Member Reports</h2>
              <p className="card-desc">
                Resolved & dismissed reports auto-prune after 14 days (capped at 100 per server).
              </p>
            </div>
            <select
              className="select"
              style={{ width: 170 }}
              value={reportFilter}
              onChange={(e) => {
                const next = e.target.value as "" | ReportStatus;
                setReportFilter(next);
                void loadReports(next);
              }}
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="reviewing">Reviewing</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </div>

          {reports.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert size={20} />}
              title="No reports in queue"
              description="Reports submitted via /report or the Report Message menu appear here."
            />
          ) : (
            <div className="stack-sm">
              {reports.map((r) => (
                <div
                  key={r.id}
                  style={{
                    background: "var(--bg-card-elevated)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 12,
                    padding: 15,
                  }}
                  className="stack-sm"
                >
                  <div className="row-between">
                    <div className="row">
                      <span
                        className={`badge ${
                          r.status === "open"
                            ? "badge-danger"
                            : r.status === "reviewing"
                              ? "badge-warning"
                              : r.status === "resolved"
                                ? "badge-success"
                                : "badge-neutral"
                        }`}
                      >
                        {r.status}
                      </span>
                      <strong style={{ fontSize: 13 }}>
                        Reporter: {r.reporterTag}
                      </strong>
                      {r.targetUserTag ? (
                        <span className="field-hint">Target: {r.targetUserTag}</span>
                      ) : null}
                    </div>
                    <span className="field-hint">{formatDateTime(r.createdAt)}</span>
                  </div>
                  <p style={{ fontSize: 13.5 }}>{r.reason}</p>
                  {r.messageLink ? (
                    <a
                      href={r.messageLink}
                      target="_blank"
                      rel="noreferrer"
                      className="field-hint mono"
                      style={{ color: "#a5b4fc" }}
                    >
                      Jump to message →
                    </a>
                  ) : null}
                  <div className="row" style={{ marginTop: 4 }}>
                    <input
                      className="input"
                      style={{ flex: "1 1 240px" }}
                      placeholder="Add moderator note…"
                      value={noteDrafts[r.id] ?? r.moderatorNote ?? ""}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                    />
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleUpdateReport(r, "reviewing")}>
                      Reviewing
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleUpdateReport(r, "resolved")}>
                      <Check size={13} />
                      Resolve
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleUpdateReport(r, "dismissed")}>
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {tab === "cases" ? (
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <h2 className="card-title">Moderation Cases</h2>
              <p className="card-desc">
                Rolling 30-day window (max 100 recent cases). Permanent history is logged in Discord.
              </p>
            </div>
            <select
              className="select"
              style={{ width: 170 }}
              value={actionFilter}
              onChange={(e) => {
                const next = e.target.value as "" | ModerationAction;
                setActionFilter(next);
                void loadCases(next);
              }}
            >
              <option value="">All actions</option>
              <option value="warn">Warn</option>
              <option value="timeout">Timeout</option>
              <option value="untimeout">Untimeout</option>
              <option value="kick">Kick</option>
              <option value="ban">Ban</option>
              <option value="unban">Unban</option>
              <option value="purge">Purge</option>
            </select>
          </div>

          {cases.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert size={20} />}
              title="No recent moderation cases"
              description="Cases created via /mod warn, timeout, kick, ban, or purge are tracked here."
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Case</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Moderator</th>
                    <th>Reason</th>
                    <th>When</th>
                    <th style={{ textAlign: "right" }}>Delete</th>
                  </tr>
                </thead>
                <tbody>
                  {cases.map((c) => (
                    <tr key={c.id}>
                      <td className="mono">#{c.caseNumber}</td>
                      <td>
                        <span className="badge badge-indigo">{c.action.toUpperCase()}</span>
                      </td>
                      <td>{c.targetTag ?? c.targetId}</td>
                      <td className="field-hint">{c.moderatorTag ?? c.moderatorId}</td>
                      <td style={{ maxWidth: 260 }}>{c.reason || "—"}</td>
                      <td className="field-hint">{formatRelativeTime(c.createdAt)}</td>
                      <td style={{ textAlign: "right" }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleDeleteCase(c.id)} aria-label="Delete case">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
