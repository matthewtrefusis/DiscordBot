import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save, Send, Server, ShieldCheck, Sparkles, Users, Volume2, X } from "lucide-react";
import {
  DEFAULT_COMPANION_PRESENCE,
  EMBED_COLOR_PRESETS,
} from "@shared/discord-constants";
import type {
  CompanionActivityType,
  CompanionGuildConfig,
  CompanionGuildStatusResponse,
  CompanionPresenceConfig,
  CompanionPresenceStatus,
  DiscordGuildMeta,
  GuildConfig,
} from "@shared/types";
import { api } from "../lib/api";
import { formatRelativeTime } from "../lib/format";
import { ChannelSelect } from "../components/ChannelSelect";
import { RoleSelect } from "../components/RoleSelect";
import { DiscordPreview } from "../components/DiscordPreview";
import { ToggleSwitch } from "../components/ToggleSwitch";

type Tab = "welcome" | "automod" | "tempvoice" | "presence";

const WELCOME_VARS = ["{user}", "{username}", "{server}", "{memberCount}"] as const;

function resolveWelcomePreview(text: string): string {
  return text
    .replaceAll("{user}", "@Matthew")
    .replaceAll("{username}", "Matthew")
    .replaceAll("{server}", "Creator Lounge")
    .replaceAll("{memberCount}", "148");
}

export function GatewayPage({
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
  const [tab, setTab] = useState<Tab>("welcome");
  const [statusData, setStatusData] = useState<CompanionGuildStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const [draft, setDraft] = useState<CompanionGuildConfig>(config.companion);
  const [domainsText, setDomainsText] = useState(
    config.companion.automod.allowedDomains.join(", "),
  );
  const [savingGuild, setSavingGuild] = useState(false);
  const [testingWelcome, setTestingWelcome] = useState(false);

  const [presence, setPresence] = useState<CompanionPresenceConfig>({
    ...DEFAULT_COMPANION_PRESENCE,
  });
  const [savingPresence, setSavingPresence] = useState(false);

  const [roleToAdd, setRoleToAdd] = useState<string | null>(null);
  const [exemptRoleToAdd, setExemptRoleToAdd] = useState<string | null>(null);
  const [exemptChannelToAdd, setExemptChannelToAdd] = useState<string | null>(null);

  const loadCompanion = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await api.getCompanion(guildId);
      setStatusData(res);
      setPresence(res.presence);
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not load companion status.",
      );
    } finally {
      setLoadingStatus(false);
    }
  }, [guildId, notify]);

  useEffect(() => {
    void loadCompanion();
  }, [loadCompanion]);

  const roleName = (id: string) => meta.roles.find((r) => r.id === id)?.name ?? id;
  const channelName = (id: string) => meta.channels.find((c) => c.id === id)?.name ?? id;

  const handleSaveGuildConfig = async () => {
    setSavingGuild(true);
    try {
      const allowedDomains = domainsText
        .split(",")
        .map((d) => d.trim().toLowerCase().replace(/^www\./, ""))
        .filter(Boolean);

      const nextCompanion: CompanionGuildConfig = {
        welcome: draft.welcome,
        automod: {
          ...draft.automod,
          allowedDomains,
        },
        tempVoice: draft.tempVoice,
      };

      const res = await api.updateConfig(guildId, { companion: nextCompanion });
      setDraft(res.config.companion);
      setDomainsText(res.config.companion.automod.allowedDomains.join(", "));
      await onChanged();
      notify(
        "success",
        "Gateway settings saved — Oracle companion picks them up within 60s.",
      );
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not save Gateway settings.",
      );
    } finally {
      setSavingGuild(false);
    }
  };

  const handleTestWelcome = async () => {
    if (!draft.welcome.channelId) return;
    setTestingWelcome(true);
    try {
      const res = await api.testCompanionWelcome(guildId, draft.welcome);
      notify("success", `Test welcome sent to #${channelName(res.channelId)}.`);
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not send test welcome.",
      );
    } finally {
      setTestingWelcome(false);
    }
  };

  const handleSavePresence = async () => {
    setSavingPresence(true);
    try {
      const res = await api.updateCompanionPresence(guildId, presence);
      setPresence(res.presence);
      notify(
        "success",
        "Bot presence saved — applies on next companion sync (~60s).",
      );
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not save bot presence.",
      );
    } finally {
      setSavingPresence(false);
    }
  };

  const live = statusData?.status ?? null;

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Gateway Server (Oracle Always Free)</h1>
          <p className="page-subtitle">
            Hybrid companion handles persistent Discord presence, welcome/auto-roles, real-time AutoMod, and temp voice rooms — with zero Cloudflare KV and zero open OCI ports.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => void loadCompanion()}
          disabled={loadingStatus}
        >
          <RefreshCw size={14} />
          {loadingStatus ? "Refreshing…" : "Refresh Status"}
        </button>
      </div>

      <div className="card stack-sm">
        <div className="row-between" style={{ flexWrap: "wrap", gap: 10 }}>
          <div className="row" style={{ gap: 10 }}>
            <Server size={18} color={live ? "#22c55e" : "#a1a8c2"} />
            <div>
              <div className="row" style={{ gap: 8 }}>
                <strong style={{ fontSize: 14.5 }}>Oracle Companion Status</strong>
                <span className={`badge ${live ? "badge-success" : "badge-neutral"}`}>
                  {live ? "Online" : "Offline"}
                </span>
              </div>
              <span className="field-hint">
                {live
                  ? `${live.hostname} (${live.arch}) · ${live.pingMs}ms WS · ${live.memoryMb} MB RAM · ${live.guildsCount} server(s) · Seen ${formatRelativeTime(live.lastSeenAt)}`
                  : "No recent heartbeat in the last 3 minutes."}
              </span>
            </div>
          </div>
          {statusData && !statusData.syncConfigured ? (
            <span className="badge badge-warning">COMPANION_SYNC_SECRET not set</span>
          ) : null}
        </div>
        {statusData && !statusData.syncConfigured ? (
          <div className="notice-box" role="alert">
            Run <code className="mono">npx wrangler secret put COMPANION_SYNC_SECRET</code>{" "}
            and set the same secret in <code className="mono">companion/.env</code> on your Oracle Always Free VM to connect.
          </div>
        ) : null}
      </div>

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "welcome"}
          className={`tab-btn ${tab === "welcome" ? "active" : ""}`}
          onClick={() => setTab("welcome")}
        >
          <Users size={14} /> Welcome & Auto-Roles
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "automod"}
          className={`tab-btn ${tab === "automod" ? "active" : ""}`}
          onClick={() => setTab("automod")}
        >
          <ShieldCheck size={14} /> Real-Time AutoMod
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "tempvoice"}
          className={`tab-btn ${tab === "tempvoice" ? "active" : ""}`}
          onClick={() => setTab("tempvoice")}
        >
          <Volume2 size={14} /> Temp Voice
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "presence"}
          className={`tab-btn ${tab === "presence" ? "active" : ""}`}
          onClick={() => setTab("presence")}
        >
          <Sparkles size={14} /> Presence & OCI Setup
        </button>
      </div>

      {tab === "welcome" ? (
        <div className="grid-composer">
          <div className="card stack-md">
            <div className="row-between">
              <div>
                <h2 className="card-title">Welcome Message & Auto-Roles</h2>
                <p className="card-desc">Runs instantly when a member joins via Discord Gateway.</p>
              </div>
              <ToggleSwitch
                label="Enable welcome message"
                checked={draft.welcome.enabled}
                onChange={(enabled) =>
                  setDraft((prev) => ({
                    ...prev,
                    welcome: { ...prev.welcome, enabled },
                  }))
                }
              />
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label className="field-label">Welcome Channel</label>
                <ChannelSelect
                  value={draft.welcome.channelId}
                  channels={meta.channels}
                  onChange={(channelId) =>
                    setDraft((prev) => ({
                      ...prev,
                      welcome: { ...prev.welcome, channelId },
                    }))
                  }
                />
              </div>
              <div className="field">
                <span className="field-label">Embed Accent</span>
                <div className="row" style={{ gap: 6, paddingTop: 4 }}>
                  {EMBED_COLOR_PRESETS.slice(0, 6).map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      className={`swatch ${draft.welcome.embedColor === preset.value ? "active" : ""}`}
                      style={{ background: preset.hex }}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          welcome: { ...prev.welcome, embedColor: preset.value },
                        }))
                      }
                    />
                  ))}
                </div>
              </div>
            </div>

            <label className="row" style={{ fontSize: 13.5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={draft.welcome.useEmbed}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    welcome: { ...prev.welcome, useEmbed: e.target.checked },
                  }))
                }
              />
              Send welcome message as a rich embed
            </label>

            <div className="field">
              <label className="field-label">Welcome Message</label>
              <textarea
                className="textarea"
                value={draft.welcome.message}
                maxLength={1000}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    welcome: { ...prev.welcome, message: e.target.value },
                  }))
                }
              />
              <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                <span className="field-hint">Variables:</span>
                {WELCOME_VARS.map((token) => (
                  <button
                    key={token}
                    type="button"
                    className="btn btn-ghost btn-sm mono"
                    style={{ border: "1px solid var(--border-subtle)", padding: "2px 8px", fontSize: 12 }}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        welcome: {
                          ...prev.welcome,
                          message: prev.welcome.message
                            ? `${prev.welcome.message}${prev.welcome.message.endsWith(" ") ? "" : " "}${token}`
                            : token,
                        },
                      }))
                    }
                  >
                    {token}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="field-label">
                Auto-Roles on Join ({draft.welcome.autoRoleIds.length}/5)
              </label>
              <div className="row" style={{ gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <RoleSelect
                    value={roleToAdd}
                    roles={meta.roles}
                    placeholder="Choose role to auto-assign…"
                    onChange={setRoleToAdd}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={
                    !roleToAdd ||
                    draft.welcome.autoRoleIds.length >= 5 ||
                    draft.welcome.autoRoleIds.includes(roleToAdd)
                  }
                  onClick={() => {
                    if (!roleToAdd) return;
                    setDraft((prev) => ({
                      ...prev,
                      welcome: {
                        ...prev.welcome,
                        autoRoleIds: [...prev.welcome.autoRoleIds, roleToAdd],
                      },
                    }));
                    setRoleToAdd(null);
                  }}
                >
                  Add Role
                </button>
              </div>
              {draft.welcome.autoRoleIds.length > 0 ? (
                <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                  {draft.welcome.autoRoleIds.map((id) => (
                    <span key={id} className="badge badge-indigo" style={{ gap: 4 }}>
                      @{roleName(id)}
                      <button
                        type="button"
                        aria-label={`Remove role ${roleName(id)}`}
                        style={{ background: "none", border: 0, color: "inherit", cursor: "pointer", display: "inline-flex", padding: 0 }}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            welcome: {
                              ...prev.welcome,
                              autoRoleIds: prev.welcome.autoRoleIds.filter((r) => r !== id),
                            },
                          }))
                        }
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 14 }} className="stack-sm">
              <div className="row-between">
                <strong style={{ fontSize: 13.5 }}>Goodbye Message</strong>
                <ToggleSwitch
                  label="Enable goodbye message"
                  checked={draft.welcome.goodbyeEnabled}
                  onChange={(goodbyeEnabled) =>
                    setDraft((prev) => ({
                      ...prev,
                      welcome: { ...prev.welcome, goodbyeEnabled },
                    }))
                  }
                />
              </div>
              <div className="field">
                <label className="field-label">Goodbye Channel</label>
                <ChannelSelect
                  value={draft.welcome.goodbyeChannelId}
                  channels={meta.channels}
                  onChange={(goodbyeChannelId) =>
                    setDraft((prev) => ({
                      ...prev,
                      welcome: { ...prev.welcome, goodbyeChannelId },
                    }))
                  }
                />
              </div>
              <div className="field">
                <label className="field-label">Goodbye Text</label>
                <input
                  className="input"
                  value={draft.welcome.goodbyeMessage}
                  maxLength={1000}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      welcome: { ...prev.welcome, goodbyeMessage: e.target.value },
                    }))
                  }
                />
              </div>
            </div>

            <div className="row" style={{ justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleTestWelcome()}
                disabled={!draft.welcome.channelId || testingWelcome}
              >
                <Send size={14} />
                {testingWelcome ? "Sending…" : "Send Test Welcome"}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleSaveGuildConfig()}
                disabled={savingGuild}
              >
                <Save size={15} />
                {savingGuild ? "Saving…" : "Save Welcome & Auto-Roles"}
              </button>
            </div>
          </div>

          <div className="card stack-sm">
            <h2 className="card-title">Live Welcome Preview</h2>
            <DiscordPreview
              content={
                draft.welcome.useEmbed
                  ? "@Matthew"
                  : resolveWelcomePreview(draft.welcome.message)
              }
              embed={
                draft.welcome.useEmbed
                  ? {
                      title: "Welcome to Creator Lounge!",
                      description: resolveWelcomePreview(draft.welcome.message),
                      color: draft.welcome.embedColor,
                      footerText: "Member #148",
                      timestamp: true,
                    }
                  : undefined
              }
            />
            <span className="field-hint">
              Requires <strong>Server Members Intent</strong> enabled in Discord Developer Portal.
            </span>
          </div>
        </div>
      ) : null}

      {tab === "automod" ? (
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <h2 className="card-title">Real-Time AutoMod</h2>
              <p className="card-desc">
                Moderators, admins, and exempt roles/channels are bypassed automatically. Violations log straight to Discord (0 D1 writes).
              </p>
            </div>
            <ToggleSwitch
              label="Enable real-time AutoMod"
              checked={draft.automod.enabled}
              onChange={(enabled) =>
                setDraft((prev) => ({
                  ...prev,
                  automod: { ...prev.automod, enabled },
                }))
              }
            />
          </div>

          <div className="form-grid-2">
            <label className="row" style={{ fontSize: 13.5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={draft.automod.antiSpamEnabled}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    automod: { ...prev.automod, antiSpamEnabled: e.target.checked },
                  }))
                }
              />
              <span><strong>Anti-Spam Burst Detection</strong></span>
            </label>
            <label className="row" style={{ fontSize: 13.5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={draft.automod.blockInvites}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    automod: { ...prev.automod, blockInvites: e.target.checked },
                  }))
                }
              />
              <span><strong>Block Discord Invites</strong> (discord.gg, dsc.gg)</span>
            </label>
            <label className="row" style={{ fontSize: 13.5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={draft.automod.blockLinks}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    automod: { ...prev.automod, blockLinks: e.target.checked },
                  }))
                }
              />
              <span><strong>Block External Links</strong> (allowlist below)</span>
            </label>
            <label className="row" style={{ fontSize: 13.5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={draft.automod.logViolations}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    automod: { ...prev.automod, logViolations: e.target.checked },
                  }))
                }
              />
              <span><strong>Log Violations to Mod Log Channel</strong></span>
            </label>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label">Max Messages per Window (3–20)</label>
              <input
                type="number"
                className="input"
                min={3}
                max={20}
                value={draft.automod.spamMaxMessages}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    automod: { ...prev.automod, spamMaxMessages: Number(e.target.value) || 5 },
                  }))
                }
              />
            </div>
            <div className="field">
              <label className="field-label">Window Length in Seconds (3–60)</label>
              <input
                type="number"
                className="input"
                min={3}
                max={60}
                value={draft.automod.spamIntervalSeconds}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    automod: { ...prev.automod, spamIntervalSeconds: Number(e.target.value) || 6 },
                  }))
                }
              />
            </div>
            <div className="field">
              <label className="field-label">Spam Timeout Duration</label>
              <select
                className="select"
                value={draft.automod.spamTimeoutSeconds}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    automod: { ...prev.automod, spamTimeoutSeconds: Number(e.target.value) },
                  }))
                }
              >
                <option value={0}>Delete & warn only (no timeout)</option>
                <option value={60}>60 seconds</option>
                <option value={300}>5 minutes</option>
                <option value={600}>10 minutes</option>
                <option value={3600}>1 hour</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">Allowed Link Domains (comma-separated)</label>
              <input
                className="input mono"
                placeholder="youtube.com, youtu.be, twitch.tv"
                value={domainsText}
                onChange={(e) => setDomainsText(e.target.value)}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label">Exempt Roles ({draft.automod.exemptRoleIds.length}/10)</label>
              <div className="row" style={{ gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <RoleSelect
                    value={exemptRoleToAdd}
                    roles={meta.roles}
                    placeholder="Add exempt role…"
                    onChange={setExemptRoleToAdd}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={
                    !exemptRoleToAdd ||
                    draft.automod.exemptRoleIds.length >= 10 ||
                    draft.automod.exemptRoleIds.includes(exemptRoleToAdd)
                  }
                  onClick={() => {
                    if (!exemptRoleToAdd) return;
                    setDraft((prev) => ({
                      ...prev,
                      automod: {
                        ...prev.automod,
                        exemptRoleIds: [...prev.automod.exemptRoleIds, exemptRoleToAdd],
                      },
                    }));
                    setExemptRoleToAdd(null);
                  }}
                >
                  Add
                </button>
              </div>
              {draft.automod.exemptRoleIds.length > 0 ? (
                <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                  {draft.automod.exemptRoleIds.map((id) => (
                    <span key={id} className="badge badge-neutral" style={{ gap: 4 }}>
                      @{roleName(id)}
                      <button
                        type="button"
                        aria-label={`Remove exempt role ${roleName(id)}`}
                        style={{ background: "none", border: 0, color: "inherit", cursor: "pointer", display: "inline-flex", padding: 0 }}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            automod: {
                              ...prev.automod,
                              exemptRoleIds: prev.automod.exemptRoleIds.filter((r) => r !== id),
                            },
                          }))
                        }
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="field">
              <label className="field-label">Exempt Channels ({draft.automod.exemptChannelIds.length}/10)</label>
              <div className="row" style={{ gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <ChannelSelect
                    value={exemptChannelToAdd}
                    channels={meta.channels}
                    placeholder="Add exempt channel…"
                    onChange={setExemptChannelToAdd}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={
                    !exemptChannelToAdd ||
                    draft.automod.exemptChannelIds.length >= 10 ||
                    draft.automod.exemptChannelIds.includes(exemptChannelToAdd)
                  }
                  onClick={() => {
                    if (!exemptChannelToAdd) return;
                    setDraft((prev) => ({
                      ...prev,
                      automod: {
                        ...prev.automod,
                        exemptChannelIds: [...prev.automod.exemptChannelIds, exemptChannelToAdd],
                      },
                    }));
                    setExemptChannelToAdd(null);
                  }}
                >
                  Add
                </button>
              </div>
              {draft.automod.exemptChannelIds.length > 0 ? (
                <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                  {draft.automod.exemptChannelIds.map((id) => (
                    <span key={id} className="badge badge-neutral" style={{ gap: 4 }}>
                      #{channelName(id)}
                      <button
                        type="button"
                        aria-label={`Remove exempt channel ${channelName(id)}`}
                        style={{ background: "none", border: 0, color: "inherit", cursor: "pointer", display: "inline-flex", padding: 0 }}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            automod: {
                              ...prev.automod,
                              exemptChannelIds: prev.automod.exemptChannelIds.filter((c) => c !== id),
                            },
                          }))
                        }
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
            <span className="field-hint">
              Requires <strong>Message Content Intent</strong> enabled in Discord Developer Portal.
            </span>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleSaveGuildConfig()}
              disabled={savingGuild}
            >
              <Save size={15} />
              {savingGuild ? "Saving…" : "Save AutoMod Settings"}
            </button>
          </div>
        </div>
      ) : null}

      {tab === "tempvoice" ? (
        <div className="grid-composer">
          <div className="card stack-md">
            <div className="row-between">
              <div>
                <h2 className="card-title">Join-to-Create Temp Voice</h2>
                <p className="card-desc">
                  Members join one lobby voice channel and get a personal voice room that auto-deletes when empty.
                </p>
              </div>
              <ToggleSwitch
                label="Enable temporary voice channels"
                checked={draft.tempVoice.enabled}
                onChange={(enabled) =>
                  setDraft((prev) => ({
                    ...prev,
                    tempVoice: { ...prev.tempVoice, enabled },
                  }))
                }
              />
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label className="field-label">Lobby Voice Channel</label>
                <ChannelSelect
                  value={draft.tempVoice.lobbyChannelId}
                  channels={meta.voiceChannels}
                  isVoice
                  placeholder="Select lobby voice channel…"
                  onChange={(lobbyChannelId) =>
                    setDraft((prev) => ({
                      ...prev,
                      tempVoice: { ...prev.tempVoice, lobbyChannelId },
                    }))
                  }
                />
                {meta.voiceChannels.length === 0 ? (
                  <span className="field-hint">
                    No voice channels found — create a voice channel (e.g. ➕ Create VC) in Discord and refresh.
                  </span>
                ) : null}
              </div>
              <div className="field">
                <label className="field-label">Category</label>
                <ChannelSelect
                  value={draft.tempVoice.categoryId}
                  channels={meta.categories}
                  isCategory
                  placeholder="Same category as lobby"
                  onChange={(categoryId) =>
                    setDraft((prev) => ({
                      ...prev,
                      tempVoice: { ...prev.tempVoice, categoryId },
                    }))
                  }
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label className="field-label">Room Name Template</label>
                <input
                  className="input"
                  maxLength={80}
                  placeholder="🔊 {username}'s VC"
                  value={draft.tempVoice.nameTemplate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      tempVoice: { ...prev.tempVoice, nameTemplate: e.target.value },
                    }))
                  }
                />
                <div className="row" style={{ gap: 6, marginTop: 4 }}>
                  <span className="field-hint">Variable:</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm mono"
                    style={{ border: "1px solid var(--border-subtle)", padding: "2px 8px", fontSize: 12 }}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        tempVoice: {
                          ...prev.tempVoice,
                          nameTemplate: prev.tempVoice.nameTemplate
                            ? `${prev.tempVoice.nameTemplate}${prev.tempVoice.nameTemplate.endsWith(" ") ? "" : " "}{username}`
                            : "{username}",
                        },
                      }))
                    }
                  >
                    {"{username}"}
                  </button>
                </div>
              </div>
              <div className="field">
                <label className="field-label">Default User Limit</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  max={99}
                  value={draft.tempVoice.defaultUserLimit}
                  onChange={(e) => {
                    const next = Math.max(0, Math.min(99, Math.trunc(Number(e.target.value) || 0)));
                    setDraft((prev) => ({
                      ...prev,
                      tempVoice: { ...prev.tempVoice, defaultUserLimit: next },
                    }));
                  }}
                />
                <span className="field-hint">0 = unlimited</span>
              </div>
            </div>

            <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
              <span className="field-hint">
                Requires <strong>Manage Channels</strong> &amp; <strong>Move Members</strong> permissions.
              </span>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleSaveGuildConfig()}
                disabled={savingGuild}
              >
                <Save size={15} />
                {savingGuild ? "Saving…" : "Save Temp Voice Settings"}
              </button>
            </div>
          </div>

          <div className="card stack-sm">
            <h2 className="card-title">Live Controls Preview</h2>
            <DiscordPreview
              content={`Created **${(draft.tempVoice.nameTemplate || "🔊 {username}'s VC").replaceAll("{username}", "Matthew")}**`}
              embed={{
                title: "Voice Channel Controls",
                description: `Room owner: @Matthew · Status: **Open** · Limit: **${draft.tempVoice.defaultUserLimit > 0 ? draft.tempVoice.defaultUserLimit : "Unlimited"}**`,
                color: 0x6366f1,
                footerText: "Controls are restricted to the room owner and moderators.",
              }}
              buttons={[
                { label: "Lock", emoji: "🔒", style: 2 },
                { label: "Rename", emoji: "✏️", style: 1 },
                { label: "User Limit", emoji: "👥", style: 2 },
                { label: "Kick Member", emoji: "👢", style: 4 },
              ]}
            />
            <span className="field-hint">
              Buttons run statelessly on Cloudflare Workers; the Oracle companion creates and cleans up empty rooms.
            </span>
          </div>
        </div>
      ) : null}

      {tab === "presence" ? (
        <div className="grid-composer">
          <div className="card stack-md">
            <div>
              <h2 className="card-title">Global Bot Status & Presence</h2>
              <p className="card-desc">
                Applies across all servers connected to your Oracle Always Free companion.
              </p>
            </div>
            <div className="form-grid-2">
              <div className="field">
                <label className="field-label">Status</label>
                <select
                  className="select"
                  value={presence.status}
                  onChange={(e) =>
                    setPresence((prev) => ({
                      ...prev,
                      status: e.target.value as CompanionPresenceStatus,
                    }))
                  }
                >
                  <option value="online">Online (green)</option>
                  <option value="idle">Idle (yellow)</option>
                  <option value="dnd">Do Not Disturb (red)</option>
                </select>
              </div>
              <div className="field">
                <label className="field-label">Activity Type</label>
                <select
                  className="select"
                  value={presence.activityType}
                  onChange={(e) =>
                    setPresence((prev) => ({
                      ...prev,
                      activityType: e.target.value as CompanionActivityType,
                    }))
                  }
                >
                  <option value="none">None</option>
                  <option value="playing">Playing</option>
                  <option value="watching">Watching</option>
                  <option value="listening">Listening to</option>
                  <option value="competing">Competing in</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label className="field-label">Activity Text</label>
              <input
                className="input"
                maxLength={128}
                placeholder="streams · /help"
                value={presence.activityText}
                disabled={presence.activityType === "none"}
                onChange={(e) =>
                  setPresence((prev) => ({ ...prev, activityText: e.target.value }))
                }
              />
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleSavePresence()}
                disabled={savingPresence}
              >
                <Save size={15} />
                {savingPresence ? "Saving…" : "Save Global Presence"}
              </button>
            </div>
          </div>

          <div className="card stack-sm">
            <h2 className="card-title">3-Step Oracle Always Free Setup</h2>
            <p className="card-desc">
              Runs on ARM64 Ampere A1 or 1 GB AMD <code className="mono">E2.1.Micro</code> with outbound-only connections (no open firewall ports).
            </p>
            <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.7 }}>
              <li>
                Enable <strong>Server Members</strong> &amp; <strong>Message Content</strong> intents in Discord Developer Portal.
              </li>
              <li>
                Add the sync secret to Cloudflare:
                <div className="mono" style={{ fontSize: 12, marginTop: 4, color: "var(--text-primary)" }}>
                  npx wrangler secret put COMPANION_SYNC_SECRET
                </div>
              </li>
              <li>
                Start on OCI with Docker Compose or systemd:
                <div className="mono" style={{ fontSize: 12, marginTop: 4, color: "var(--text-primary)" }}>
                  cd companion &amp;&amp; cp .env.example .env &amp;&amp; docker compose up -d --build
                </div>
                <div className="field-hint" style={{ marginTop: 2 }}>
                  Or run <code className="mono">sudo bash companion/deploy/setup-oci.sh</code> for low-RAM systemd mode.
                </div>
              </li>
            </ol>
          </div>
        </div>
      ) : null}
    </div>
  );
}
