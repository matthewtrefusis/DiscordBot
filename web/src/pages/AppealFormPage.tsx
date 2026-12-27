import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, LogOut, Scale, Send, ShieldAlert } from "lucide-react";
import type {
  AppealType,
  AuthMeResponse,
  PublicAppealPageResponse,
} from "@shared/types";
import { api } from "../lib/api";
import { formatRelativeTime } from "../lib/format";

function avatarUrl(user: { id: string; avatar: string | null }): string | null {
  if (!user.avatar) return null;
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`;
}

function guildIconUrl(guild: { id: string; icon: string | null }): string | null {
  if (!guild.icon) return null;
  return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128`;
}

export function AppealFormPage({
  guildId,
  auth,
  authError,
  onLogoutStay,
  notify,
}: {
  guildId: string;
  auth: AuthMeResponse;
  authError: boolean;
  onLogoutStay: () => Promise<void>;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const [data, setData] = useState<PublicAppealPageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [appealType, setAppealType] = useState<AppealType>("ban");
  const [answers, setAnswers] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submittedAppealId, setSubmittedAppealId] = useState<string | null>(null);

  const loadAppeal = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.getPublicAppeal(guildId);
      setData(res);
      setAnswers((prev) =>
        res.questions.map((_, i) => prev[i] ?? ""),
      );
      if (res.eligibility) {
        if (res.eligibility.isBanned) {
          setAppealType("ban");
        } else if (res.eligibility.isTimedOut) {
          setAppealType("timeout");
        } else if (res.eligibility.recentCases[0]?.action === "warn") {
          setAppealType("warn");
        } else if (res.eligibility.recentCases[0]?.action === "kick") {
          setAppealType("kick");
        }
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load appeal form.");
    } finally {
      setLoading(false);
    }
  }, [guildId]);

  useEffect(() => {
    void loadAppeal();
  }, [loadAppeal, auth.authenticated]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;

    const trimmed = data.questions.map((_, i) => (answers[i] ?? "").trim());
    for (let i = 0; i < data.questions.length; i += 1) {
      if (data.questions[i].required && trimmed[i].length < 5) {
        notify("error", "Please answer all required questions (at least 5 characters each).");
        return;
      }
    }
    if (!trimmed.some((val) => val.length > 0)) {
      notify("error", "Please enter a response before submitting.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitAppeal(guildId, {
        appealType,
        answers: trimmed,
      });
      setSubmittedAppealId(res.appealId);
      setData((prev) =>
        prev && prev.eligibility
          ? {
              ...prev,
              eligibility: {
                ...prev.eligibility,
                cooldownUntil: res.cooldownUntil,
                canSubmit: false,
              },
            }
          : prev,
      );
      notify("success", `Appeal #${res.appealId} submitted to staff!`);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not submit appeal.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="center-screen">
        <div className="spinner" />
      </div>
    );
  }

  const iconSrc = data ? guildIconUrl(data.guild) : null;
  const userAvatar = data?.user ? avatarUrl(data.user) : null;
  const eligibility = data?.eligibility ?? null;
  const cooldownActive =
    eligibility?.cooldownUntil !== null &&
    eligibility?.cooldownUntil !== undefined &&
    eligibility.cooldownUntil > Date.now();

  return (
    <div className="guild-grid-wrap" style={{ maxWidth: 700 }}>
      <div className="stack-lg">
        <div className="card">
          <div className="row-between" style={{ gap: 14, flexWrap: "wrap" }}>
            <div className="row" style={{ gap: 14 }}>
              <div className="guild-card-icon">
                {iconSrc ? (
                  <img src={iconSrc} alt={data?.guild.name ?? "Server"} />
                ) : (
                  (data?.guild.name?.slice(0, 1).toUpperCase() ?? <Scale size={20} />)
                )}
              </div>
              <div>
                <h1 style={{ fontSize: 21, fontWeight: 700 }}>
                  {data?.guild.name ?? `Server ${guildId.slice(-4)}`}
                </h1>
                <div className="row" style={{ gap: 6, marginTop: 2 }}>
                  <Scale size={14} color="#a5b4fc" />
                  <span className="field-hint" style={{ fontSize: 13 }}>
                    Moderation Appeal Form
                  </span>
                </div>
              </div>
            </div>

            {data?.authenticated && data.user ? (
              <div className="user-chip" style={{ gap: 10 }}>
                <div className="user-chip-left">
                  {userAvatar ? (
                    <img src={userAvatar} alt="" className="user-avatar" />
                  ) : (
                    <div className="user-avatar">
                      {(data.user.globalName ?? data.user.username).slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <span className="user-name">
                    {data.user.globalName ?? data.user.username}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void onLogoutStay()}
                  title="Switch Discord account"
                >
                  <LogOut size={13} />
                  Switch account
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {authError ? (
          <div className="notice-box" role="alert" style={{ marginTop: 0 }}>
            Discord sign-in could not be completed. Please try again.
          </div>
        ) : null}

        {loadError ? (
          <div className="card stack-sm">
            <div className="row" style={{ gap: 8 }}>
              <AlertTriangle size={18} color="#ef4444" />
              <h2 className="card-title">Unable to load appeal form</h2>
            </div>
            <p className="card-desc">{loadError}</p>
            <div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadAppeal()}>
                Try Again
              </button>
            </div>
          </div>
        ) : !data || !data.enabled ? (
          <div className="card stack-sm">
            <div className="row" style={{ gap: 8 }}>
              <ShieldAlert size={18} color="#f59e0b" />
              <h2 className="card-title">Appeals are currently closed</h2>
            </div>
            <p className="card-desc">
              This server does not have the built-in moderation appeal form enabled right now.
            </p>
          </div>
        ) : !data.authenticated || !data.user ? (
          <div className="card stack-md">
            <p style={{ color: "var(--text-secondary)", lineHeight: 1.6, fontSize: 14 }}>
              {data.introText}
            </p>

            <div className="stack-sm" style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 14 }}>
              <span className="field-label">Questions you will be asked</span>
              <ol style={{ margin: 0, paddingLeft: 18, color: "var(--text-secondary)", fontSize: 13.5, lineHeight: 1.7 }}>
                {data.questions.map((q, idx) => (
                  <li key={idx}>
                    {q.label}
                    {q.required ? <span style={{ color: "#fca5a5" }}> *</span> : null}
                  </li>
                ))}
              </ol>
            </div>

            {!data.oauthConfigured ? (
              <div className="notice-box" role="alert" style={{ marginTop: 0 }}>
                Discord OAuth2 is not configured on this bot instance yet.
              </div>
            ) : (
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                <span className="field-hint">
                  Sign in with Discord so we can verify your account and route your appeal to staff.
                </span>
                <a
                  href={`/api/auth/login?next=/appeal/${guildId}`}
                  className="btn btn-discord btn-lg"
                >
                  Sign in with Discord to Appeal
                </a>
              </div>
            )}
          </div>
        ) : submittedAppealId ? (
          <div className="card stack-md">
            <div className="row" style={{ gap: 10 }}>
              <CheckCircle2 size={22} color="#22c55e" />
              <div>
                <h2 className="card-title">Appeal Submitted · #{submittedAppealId}</h2>
                <p className="card-desc">
                  Your appeal has been sent directly to the moderation team for review.
                </p>
              </div>
            </div>
            <div
              style={{
                background: "var(--bg-input)",
                border: "1px solid var(--border-subtle)",
                borderRadius: 10,
                padding: 14,
                fontSize: 13.5,
                color: "var(--text-secondary)",
                lineHeight: 1.6,
              }}
            >
              Keep your Discord DMs open if possible so Matthew&apos;s Bot can notify you once staff
              make a decision. You can submit another appeal after the {data.cooldownHours}-hour cooldown if needed.
            </div>
          </div>
        ) : (
          <form className="card stack-md" onSubmit={(e) => void handleSubmit(e)}>
            <p style={{ color: "var(--text-secondary)", lineHeight: 1.6, fontSize: 14 }}>
              {data.introText}
            </p>

            {eligibility ? (
              <div
                className="stack-sm"
                style={{
                  background: "var(--bg-input)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 10,
                  padding: 14,
                }}
              >
                <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
                  <span className="field-label">Account Status</span>
                  {eligibility.isBanned ? (
                    <span className="badge badge-danger">Banned</span>
                  ) : eligibility.isTimedOut ? (
                    <span className="badge badge-warning">Timed Out</span>
                  ) : (
                    <span className="badge badge-neutral">Not currently banned</span>
                  )}
                </div>

                {eligibility.isBanned && eligibility.banReason ? (
                  <p className="field-hint" style={{ fontSize: 12.5 }}>
                    Ban reason: <strong style={{ color: "var(--text-primary)" }}>{eligibility.banReason}</strong>
                  </p>
                ) : null}

                {eligibility.isTimedOut && eligibility.timeoutUntil ? (
                  <p className="field-hint" style={{ fontSize: 12.5 }}>
                    Timeout expires: <strong style={{ color: "var(--text-primary)" }}>{new Date(eligibility.timeoutUntil).toLocaleString()}</strong>
                  </p>
                ) : null}

                {eligibility.banCheckUnavailable ? (
                  <p className="field-hint">
                    Live ban lookup is temporarily unavailable; staff will verify your status when reviewing.
                  </p>
                ) : null}

                {eligibility.recentCases.length > 0 ? (
                  <div className="stack-sm" style={{ paddingTop: 6, borderTop: "1px solid var(--border-subtle)" }}>
                    <span className="field-hint">Recent moderation history on this account:</span>
                    {eligibility.recentCases.map((c) => (
                      <div key={c.caseNumber} className="row-between" style={{ fontSize: 12.5, gap: 8 }}>
                        <span>
                          <strong>#{c.caseNumber} {c.action.toUpperCase()}</strong>
                          {c.reason ? ` — ${c.reason}` : ""}
                        </span>
                        <span className="field-hint">{formatRelativeTime(c.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {data.requireBan && eligibility && !eligibility.isBanned ? (
              <div className="notice-box stack-sm" role="alert" style={{ marginTop: 0 }}>
                <div className="row" style={{ gap: 8 }}>
                  <ShieldAlert size={16} />
                  <strong>This server only accepts appeals from currently banned accounts.</strong>
                </div>
                <p style={{ fontSize: 12.5 }}>
                  Signed in as <strong>{data.user.username}</strong>, which is not currently banned in{" "}
                  <strong>{data.guild.name}</strong>. If you were banned on another account, switch accounts below.
                </p>
                <div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void onLogoutStay()}
                  >
                    <LogOut size={13} />
                    Switch Discord account
                  </button>
                </div>
              </div>
            ) : cooldownActive && eligibility?.cooldownUntil ? (
              <div className="notice-box" role="alert" style={{ marginTop: 0 }}>
                <div className="row" style={{ gap: 8 }}>
                  <Clock size={16} />
                  <span>
                    You recently submitted an appeal. You can submit another after{" "}
                    <strong>{new Date(eligibility.cooldownUntil).toLocaleString()}</strong>.
                  </span>
                </div>
              </div>
            ) : (
              <>
                <div className="field">
                  <label className="field-label" htmlFor="appeal-type">
                    Appeal Type
                  </label>
                  <select
                    id="appeal-type"
                    className="select"
                    value={appealType}
                    onChange={(e) => setAppealType(e.target.value as AppealType)}
                  >
                    <option value="ban">Ban Appeal</option>
                    <option value="timeout">Timeout Appeal</option>
                    <option value="warn">Warning Appeal</option>
                    <option value="kick">Kick Appeal</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                {data.questions.map((q, idx) => {
                  const val = answers[idx] ?? "";
                  return (
                    <div key={idx} className="field">
                      <label className="field-label" htmlFor={`appeal-q-${idx}`}>
                        <span>
                          {q.label}
                          {q.required ? <span style={{ color: "#fca5a5" }}> *</span> : null}
                        </span>
                        <span className="field-hint">{val.length}/1000</span>
                      </label>
                      <textarea
                        id={`appeal-q-${idx}`}
                        className="textarea"
                        maxLength={1000}
                        required={q.required}
                        placeholder={q.required ? "Provide a clear, honest answer (min 5 characters)…" : "Optional"}
                        value={val}
                        onChange={(e) => {
                          const next = e.target.value;
                          setAnswers((prev) => {
                            const copy = data.questions.map((_, i) => prev[i] ?? "");
                            copy[idx] = next;
                            return copy;
                          });
                        }}
                      />
                    </div>
                  );
                })}

                <div className="row-between" style={{ flexWrap: "wrap", gap: 10 }}>
                  <span className="field-hint">
                    Cooldown: 1 submission every {data.cooldownHours} hour{data.cooldownHours === 1 ? "" : "s"}.
                  </span>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={submitting}
                  >
                    <Send size={15} />
                    {submitting ? "Submitting…" : "Submit Appeal"}
                  </button>
                </div>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
