import { useEffect, useState } from "react";
import { Pause, Pencil, Play, Plus, Radio, Save, Send, Trash2, X } from "lucide-react";
import {
  DEFAULT_STREAM_ALERT_TEMPLATE,
  MAX_STREAM_SOURCES_PER_GUILD,
} from "@shared/discord-constants";
import type { DiscordGuildMeta, GuildConfig, StreamSource } from "@shared/types";
import { api } from "../lib/api";
import { formatRelativeTime } from "../lib/format";
import { ChannelSelect } from "../components/ChannelSelect";
import { RoleSelect } from "../components/RoleSelect";
import { DiscordPreview } from "../components/DiscordPreview";
import { EmptyState } from "../components/EmptyState";

const TOKENS = ["{creator}", "{title}", "{url}", "{platform}", "{type}"];

export function StreamsPage({
  guildId,
  config,
  meta,
  onConfigSaved,
  notify,
}: {
  guildId: string;
  config: GuildConfig;
  meta: DiscordGuildMeta;
  onConfigSaved: () => Promise<void>;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const [sources, setSources] = useState<StreamSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [defaultChannelId, setDefaultChannelId] = useState<string | null>(
    config.streamDefaultChannelId,
  );
  const [defaultRoleId, setDefaultRoleId] = useState<string | null>(
    config.streamDefaultRoleId,
  );
  const [defaultTemplate, setDefaultTemplate] = useState<string>(
    config.streamDefaultTemplate ?? DEFAULT_STREAM_ALERT_TEMPLATE,
  );
  const [savingDefaults, setSavingDefaults] = useState(false);

  const [newInput, setNewInput] = useState("");
  const [notifyLive, setNotifyLive] = useState(true);
  const [notifyVideos, setNotifyVideos] = useState(true);
  const [excludeShorts, setExcludeShorts] = useState(true);
  const [editOnOffline, setEditOnOffline] = useState(true);
  const [adding, setAdding] = useState(false);

  // Per-source override editor state
  const [editing, setEditing] = useState<StreamSource | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listStreams(guildId);
      setSources(res.sources);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Failed to load stream sources.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [guildId]);

  const handleSaveDefaults = async () => {
    setSavingDefaults(true);
    try {
      await api.updateConfig(guildId, {
        streamDefaultChannelId: defaultChannelId,
        streamDefaultRoleId: defaultRoleId,
        streamDefaultTemplate: defaultTemplate.trim() || null,
      });
      await onConfigSaved();
      notify("success", "Default stream alert settings saved.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not save defaults.");
    } finally {
      setSavingDefaults(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newInput.trim()) return;
    setAdding(true);
    try {
      const res = await api.createStream(guildId, {
        input: newInput.trim(),
        notifyLive,
        notifyVideos,
        excludeShorts,
        editOnOffline,
      });
      setSources((prev) => [res.source, ...prev]);
      setNewInput("");
      await onConfigSaved();
      notify("success", `Added ${res.source.displayName} (${res.source.platform}).`);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not add channel.");
    } finally {
      setAdding(false);
    }
  };

  const handleSaveOverride = async () => {
    if (!editing) return;
    setSavingEdit(true);
    try {
      const res = await api.updateStream(guildId, editing.id, {
        targetChannelId: editing.targetChannelId,
        mentionRoleId: editing.mentionRoleId,
        customTemplate: editing.customTemplate?.trim() ? editing.customTemplate.trim() : null,
        notifyLive: editing.notifyLive,
        notifyVideos: editing.notifyVideos,
        excludeShorts: editing.excludeShorts,
        editOnOffline: editing.editOnOffline,
      });
      setSources((prev) => prev.map((s) => (s.id === editing.id ? res.source : s)));
      setEditing(null);
      notify("success", `Saved overrides for ${res.source.displayName}.`);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Failed to update source.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleTogglePause = async (source: StreamSource) => {
    try {
      const res = await api.updateStream(guildId, source.id, {
        paused: !source.paused,
      });
      setSources((prev) => prev.map((s) => (s.id === source.id ? res.source : s)));
      notify("success", `${res.source.paused ? "Paused" : "Resumed"} ${res.source.displayName}.`);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Update failed.");
    }
  };

  const handleTest = async (source?: StreamSource) => {
    try {
      await api.testStream(guildId, source?.id);
      notify("success", "Test alert posted to Discord!");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Test alert failed.");
    }
  };

  const handleDelete = async (source: StreamSource) => {
    try {
      await api.deleteStream(guildId, source.id);
      setSources((prev) => prev.filter((s) => s.id !== source.id));
      if (editing?.id === source.id) setEditing(null);
      await onConfigSaved();
      notify("success", `Removed ${source.displayName}.`);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Delete failed.");
    }
  };

  const previewText = `${defaultRoleId ? `<@&${defaultRoleId}> ` : ""}${defaultTemplate
    .replaceAll("{creator}", "NovaPlays")
    .replaceAll("{title}", "Championship Qualifiers Live!")
    .replaceAll("{platform}", "Twitch")
    .replaceAll("{type}", "live stream")
    .replaceAll("{url}", "https://www.twitch.tv/novaplays")}`;

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Stream & Video Alerts</h1>
          <p className="page-subtitle">
            Polls YouTube and Twitch every 5 minutes. Live embeds auto-edit to offline when streams end, and YouTube Shorts can be filtered out.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => void handleTest()}
        >
          <Send size={14} />
          Send Test Alert
        </button>
      </div>

      <section className="grid-composer">
        <div className="card stack-md">
          <h2 className="card-title">Default Alert Settings</h2>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="st-channel">
                Announcement Channel
              </label>
              <ChannelSelect
                id="st-channel"
                value={defaultChannelId}
                channels={meta.channels}
                onChange={setDefaultChannelId}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="st-role">
                Ping Role (Optional)
              </label>
              <RoleSelect
                id="st-role"
                value={defaultRoleId}
                roles={meta.roles}
                onChange={setDefaultRoleId}
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="st-template">
              Message Template
            </label>
            <textarea
              id="st-template"
              className="textarea mono"
              value={defaultTemplate}
              onChange={(e) => setDefaultTemplate(e.target.value)}
            />
            <div className="row" style={{ gap: 6 }}>
              {TOKENS.map((token) => (
                <button
                  key={token}
                  type="button"
                  className="chip"
                  onClick={() => setDefaultTemplate((prev) => `${prev} ${token}`)}
                >
                  {token}
                </button>
              ))}
            </div>
          </div>

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSaveDefaults}
              disabled={savingDefaults}
            >
              <Save size={15} />
              {savingDefaults ? "Saving…" : "Save Defaults"}
            </button>
          </div>
        </div>

        <div className="card stack-sm">
          <h2 className="card-title">Live Discord Preview</h2>
          <DiscordPreview
            content={previewText}
            embed={{
              authorName: "LIVE ON TWITCH",
              title: "Championship Qualifiers Live!",
              url: "https://www.twitch.tv/novaplays",
              description: "**NovaPlays** on Twitch",
              color: 0x9146ff,
              timestamp: true,
              buttonLabel: "Watch on Twitch",
              buttonUrl: "https://www.twitch.tv/novaplays",
            }}
          />
        </div>
      </section>

      {editing ? (
        <section className="card stack-md" style={{ borderColor: "rgba(99, 102, 241, 0.4)" }}>
          <div className="row-between">
            <div>
              <h2 className="card-title">
                Edit Overrides · {editing.displayName} ({editing.platform})
              </h2>
              <p className="card-desc">
                Leave channel, role, or template blank to inherit the server defaults above.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setEditing(null)}
              aria-label="Close editor"
            >
              <X size={16} />
            </button>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label">Override Channel</label>
              <ChannelSelect
                value={editing.targetChannelId}
                channels={meta.channels}
                placeholder="Use server default"
                onChange={(v) => setEditing({ ...editing, targetChannelId: v })}
              />
            </div>
            <div className="field">
              <label className="field-label">Override Ping Role</label>
              <RoleSelect
                value={editing.mentionRoleId}
                roles={meta.roles}
                placeholder="Use server default"
                onChange={(v) => setEditing({ ...editing, mentionRoleId: v })}
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label">Custom Message Template</label>
            <textarea
              className="textarea mono"
              style={{ minHeight: 68 }}
              value={editing.customTemplate ?? ""}
              placeholder="Leave empty to use server default template"
              onChange={(e) => setEditing({ ...editing, customTemplate: e.target.value })}
            />
          </div>

          <div className="row" style={{ gap: 18 }}>
            <label className="row" style={{ fontSize: 13, gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={editing.notifyLive}
                onChange={(e) => setEditing({ ...editing, notifyLive: e.target.checked })}
              />
              Live alerts
            </label>
            <label className="row" style={{ fontSize: 13, gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={editing.notifyVideos}
                onChange={(e) => setEditing({ ...editing, notifyVideos: e.target.checked })}
              />
              Videos / VODs
            </label>
            <label className="row" style={{ fontSize: 13, gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={editing.editOnOffline}
                onChange={(e) => setEditing({ ...editing, editOnOffline: e.target.checked })}
              />
              Auto-edit to offline when stream ends
            </label>
            {editing.platform === "youtube" ? (
              <label className="row" style={{ fontSize: 13, gap: 6, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={editing.excludeShorts}
                  onChange={(e) => setEditing({ ...editing, excludeShorts: e.target.checked })}
                />
                Exclude Shorts (≤ 60s)
              </label>
            ) : null}
          </div>

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveOverride} disabled={savingEdit}>
              <Save size={14} />
              {savingEdit ? "Saving…" : "Save Overrides"}
            </button>
          </div>
        </section>
      ) : null}

      <section className="card stack-md">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">
              Tracked Channels ({sources.length} / {MAX_STREAM_SOURCES_PER_GUILD})
            </h2>
            <p className="card-desc">
              Paste a YouTube `/@handle`, `/channel/UC...`, or Twitch URL/username.
            </p>
          </div>
        </div>

        <form className="stack-sm" onSubmit={handleAdd}>
          <div className="row">
            <input
              type="text"
              className="input"
              style={{ flex: "1 1 280px" }}
              placeholder="https://www.twitch.tv/username or https://www.youtube.com/@handle"
              value={newInput}
              onChange={(e) => setNewInput(e.target.value)}
              required
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={adding || sources.length >= MAX_STREAM_SOURCES_PER_GUILD}
            >
              <Plus size={15} />
              {adding ? "Resolving…" : "Add Source"}
            </button>
          </div>
          <div className="row" style={{ gap: 16 }}>
            <label className="row" style={{ fontSize: 12.5, gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={notifyLive} onChange={(e) => setNotifyLive(e.target.checked)} />
              Live
            </label>
            <label className="row" style={{ fontSize: 12.5, gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={notifyVideos} onChange={(e) => setNotifyVideos(e.target.checked)} />
              Videos/VODs
            </label>
            <label className="row" style={{ fontSize: 12.5, gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={editOnOffline} onChange={(e) => setEditOnOffline(e.target.checked)} />
              Auto-edit when offline
            </label>
            <label className="row" style={{ fontSize: 12.5, gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={excludeShorts} onChange={(e) => setExcludeShorts(e.target.checked)} />
              Skip YouTube Shorts (≤ 60s)
            </label>
          </div>
        </form>

        {loading ? (
          <div className="center-screen" style={{ minHeight: 120 }}>
            <div className="spinner" />
          </div>
        ) : sources.length === 0 ? (
          <EmptyState
            icon={<Radio size={20} />}
            title="No stream sources yet"
            description="Add up to 10 YouTube or Twitch channels above. Initial state is seeded so old uploads won't spam your server."
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Creator</th>
                  <th>Platform</th>
                  <th>Settings</th>
                  <th>Last Checked</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((src) => (
                  <tr key={src.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{src.displayName}</div>
                      <a
                        href={src.channelUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="field-hint mono"
                      >
                        {src.handle}
                      </a>
                    </td>
                    <td>
                      <span
                        className={`badge ${src.platform === "twitch" ? "badge-twitch" : "badge-youtube"}`}
                      >
                        {src.platform === "twitch" ? "Twitch" : "YouTube"}
                      </span>
                    </td>
                    <td className="field-hint">
                      {[
                        src.notifyLive ? "Live" : "",
                        src.notifyVideos ? "Videos" : "",
                        src.editOnOffline ? "Offline-Edit" : "",
                        src.platform === "youtube" && src.excludeShorts ? "No Shorts" : "",
                        src.targetChannelId ? "Custom Ch." : "",
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Off"}
                    </td>
                    <td className="field-hint">
                      {src.lastCheckedAt ? formatRelativeTime(src.lastCheckedAt) : "Pending"}
                    </td>
                    <td>
                      <span
                        className={`badge ${src.paused ? "badge-warning" : "badge-success"}`}
                      >
                        {src.paused ? "Paused" : "Active"}
                      </span>
                    </td>
                    <td>
                      <div className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setEditing(src)}
                          title="Edit overrides"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleTest(src)}
                          title="Send test alert"
                        >
                          <Send size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleTogglePause(src)}
                          title={src.paused ? "Resume alerts" : "Pause alerts"}
                        >
                          {src.paused ? <Play size={13} /> : <Pause size={13} />}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void handleDelete(src)}
                          title="Remove source"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
