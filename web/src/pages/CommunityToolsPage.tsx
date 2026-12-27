import { useEffect, useState } from "react";
import { BookOpen, Plus, Save, Send, Terminal, Trash2, Users } from "lucide-react";
import {
  MAX_CUSTOM_COMMANDS_PER_GUILD,
  MAX_FAQS_PER_GUILD,
  MAX_ROLE_PANELS_PER_GUILD,
} from "@shared/discord-constants";
import type {
  CustomCommand,
  DiscordGuildMeta,
  EmbedDraft,
  FaqItem,
  RoleButtonStyle,
  RolePanel,
  RolePanelItem,
} from "@shared/types";
import { api } from "../lib/api";
import { ChannelSelect } from "../components/ChannelSelect";
import { RoleSelect } from "../components/RoleSelect";
import { DiscordPreview } from "../components/DiscordPreview";
import { EmptyState } from "../components/EmptyState";

type Tab = "roles" | "faqs" | "commands";

const COMMAND_VARIABLES = ["{user}", "{username}", "{channel}", "{server}"] as const;

function resolveCommandPreview(text: string): string {
  return text
    .replaceAll("{user}", "@Matthew")
    .replaceAll("{username}", "Matthew")
    .replaceAll("{channel}", "#general")
    .replaceAll("{server}", "Creator Lounge");
}

export function CommunityToolsPage({
  guildId,
  meta,
  onChanged,
  notify,
}: {
  guildId: string;
  meta: DiscordGuildMeta;
  onChanged: () => Promise<void>;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("roles");

  // Role panels
  const [panels, setPanels] = useState<RolePanel[]>([]);
  const [editingPanelId, setEditingPanelId] = useState<string | null>(null);
  const [rpChannelId, setRpChannelId] = useState<string | null>(meta.channels[0]?.id ?? null);
  const [rpTitle, setRpTitle] = useState("Pick Your Roles");
  const [rpDesc, setRpDesc] = useState("Click any button below to toggle your server roles.");
  const [rpColor, setRpColor] = useState(0x8b5cf6);
  const [rpRoles, setRpRoles] = useState<RolePanelItem[]>([
    {
      roleId: meta.roles.find((r) => !r.managed)?.id ?? "",
      label: "Stream Pings",
      emoji: "🔔",
      style: 1,
    },
  ]);

  // FAQs
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [faqId, setFaqId] = useState<string | null>(null);
  const [faqCategory, setFaqCategory] = useState("General");
  const [faqQuestion, setFaqQuestion] = useState("");
  const [faqAnswer, setFaqAnswer] = useState("");

  // Custom Commands
  const [commands, setCommands] = useState<CustomCommand[]>([]);
  const [cmdId, setCmdId] = useState<string | null>(null);
  const [cmdName, setCmdName] = useState("");
  const [cmdDesc, setCmdDesc] = useState("");
  const [cmdType, setCmdType] = useState<"text" | "embed">("text");
  const [cmdContent, setCmdContent] = useState("");
  const [cmdEmbed, setCmdEmbed] = useState<EmbedDraft>({
    title: "Command Response",
    description: "Customize your slash command reply.",
    color: 0x6366f1,
  });
  const [cmdEphemeral, setCmdEphemeral] = useState(false);

  const loadAll = async () => {
    const [p, f, c] = await Promise.all([
      api.listRolePanels(guildId),
      api.listFaqs(guildId),
      api.listCustomCommands(guildId),
    ]);
    setPanels(p.panels);
    setFaqs(f.faqs);
    setCommands(c.commands);
  };

  useEffect(() => {
    void loadAll().catch(() => {});
  }, [guildId]);

  // Role Panel handlers
  const handleSaveRolePanel = async () => {
    if (!rpChannelId) return notify("error", "Choose a channel.");
    const validRoles = rpRoles.filter((r) => /^\d{17,20}$/.test(r.roleId) && r.label.trim());
    if (validRoles.length === 0) return notify("error", "Select at least one Discord role.");
    try {
      const payload = {
        channelId: rpChannelId,
        title: rpTitle,
        description: rpDesc,
        color: rpColor,
        roles: validRoles,
      };
      const res = editingPanelId
        ? await api.updateRolePanel(guildId, editingPanelId, payload)
        : await api.createRolePanel(guildId, payload);
      await loadAll();
      await onChanged();
      setEditingPanelId(res.panel.id);
      notify("success", editingPanelId ? "Role panel updated." : "Role panel saved.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not save role panel.");
    }
  };

  const handleDeployRolePanel = async (id: string) => {
    try {
      await api.deployRolePanel(guildId, id);
      await loadAll();
      notify("success", "Role panel synced to Discord!");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Deploy failed.");
    }
  };

  const handleDeleteRolePanel = async (id: string) => {
    try {
      await api.deleteRolePanel(guildId, id);
      if (editingPanelId === id) setEditingPanelId(null);
      await loadAll();
      await onChanged();
      notify("success", "Deleted role panel.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Delete failed.");
    }
  };

  // FAQ handlers
  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        category: faqCategory.trim() || "General",
        question: faqQuestion.trim(),
        answer: faqAnswer.trim(),
      };
      if (faqId) {
        await api.updateFaq(guildId, faqId, payload);
      } else {
        await api.createFaq(guildId, payload);
      }
      setFaqId(null);
      setFaqQuestion("");
      setFaqAnswer("");
      await loadAll();
      await onChanged();
      notify("success", "FAQ saved — live in /faq immediately!");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not save FAQ.");
    }
  };

  const handleDeleteFaq = async (id: string) => {
    try {
      await api.deleteFaq(guildId, id);
      await loadAll();
      await onChanged();
      notify("success", "Deleted FAQ.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Delete failed.");
    }
  };

  // Custom command handlers
  const handleSaveCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: cmdName.trim().toLowerCase(),
        description: cmdDesc.trim(),
        responseType: cmdType,
        responseContent: cmdContent.trim(),
        embed: cmdType === "embed" ? cmdEmbed : null,
        ephemeral: cmdEphemeral,
      };
      const res = cmdId
        ? await api.updateCustomCommand(guildId, cmdId, payload)
        : await api.createCustomCommand(guildId, payload);
      setCmdId(null);
      setCmdName("");
      setCmdDesc("");
      setCmdContent("");
      await loadAll();
      await onChanged();
      notify(
        res.warning ? "error" : "success",
        res.warning ?? `/${res.command.name} synced to Discord!`,
      );
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not save command.");
    }
  };

  const handleDeleteCommand = async (id: string) => {
    try {
      await api.deleteCustomCommand(guildId, id);
      await loadAll();
      await onChanged();
      notify("success", "Deleted custom slash command.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Delete failed.");
    }
  };

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Community Tools</h1>
          <p className="page-subtitle">
            Manage compact self-role panels, searchable FAQs, and native per-server slash commands.
          </p>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "roles"} className={`tab-btn ${tab === "roles" ? "active" : ""}`} onClick={() => setTab("roles")}>
          Role Panels ({panels.length}/{MAX_ROLE_PANELS_PER_GUILD})
        </button>
        <button type="button" role="tab" aria-selected={tab === "faqs"} className={`tab-btn ${tab === "faqs" ? "active" : ""}`} onClick={() => setTab("faqs")}>
          FAQs ({faqs.length}/{MAX_FAQS_PER_GUILD})
        </button>
        <button type="button" role="tab" aria-selected={tab === "commands"} className={`tab-btn ${tab === "commands" ? "active" : ""}`} onClick={() => setTab("commands")}>
          Custom Commands ({commands.length}/{MAX_CUSTOM_COMMANDS_PER_GUILD})
        </button>
      </div>

      {tab === "roles" ? (
        <div className="stack-lg">
          <div className="grid-composer">
            <div className="card stack-md">
              <div className="row-between">
                <h2 className="card-title">{editingPanelId ? "Edit Role Panel" : "New Role Panel"}</h2>
                {editingPanelId ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingPanelId(null)}>
                    New
                  </button>
                ) : null}
              </div>

              <div className="field">
                <label className="field-label">Channel</label>
                <ChannelSelect value={rpChannelId} channels={meta.channels} onChange={setRpChannelId} />
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label className="field-label">Title</label>
                  <input className="input" value={rpTitle} onChange={(e) => setRpTitle(e.target.value)} />
                </div>
                <div className="field">
                  <label className="field-label">Color</label>
                  <input type="color" className="input" style={{ height: 39, padding: 4 }} value={`#${rpColor.toString(16).padStart(6, "0")}`} onChange={(e) => setRpColor(Number.parseInt(e.target.value.slice(1), 16))} />
                </div>
              </div>

              <div className="field">
                <label className="field-label">Description</label>
                <textarea className="textarea" style={{ minHeight: 68 }} value={rpDesc} onChange={(e) => setRpDesc(e.target.value)} />
              </div>

              <div className="stack-sm">
                <div className="row-between">
                  <span className="field-label">Role Buttons ({rpRoles.length}/25)</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={rpRoles.length >= 25}
                    onClick={() =>
                      setRpRoles((prev) => [
                        ...prev,
                        { roleId: "", label: "Role", style: 2 },
                      ])
                    }
                  >
                    <Plus size={13} />
                    Add Role
                  </button>
                </div>

                {rpRoles.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1.2fr 1fr 64px 96px auto",
                      gap: 7,
                      alignItems: "center",
                    }}
                  >
                    <RoleSelect
                      value={item.roleId || null}
                      roles={meta.roles}
                      placeholder="Select role…"
                      onChange={(next) => {
                        const copy = [...rpRoles];
                        copy[idx] = { ...copy[idx], roleId: next ?? "" };
                        setRpRoles(copy);
                      }}
                    />
                    <input
                      className="input"
                      placeholder="Label"
                      value={item.label}
                      onChange={(e) => {
                        const copy = [...rpRoles];
                        copy[idx] = { ...copy[idx], label: e.target.value };
                        setRpRoles(copy);
                      }}
                    />
                    <input
                      className="input"
                      placeholder="Emoji"
                      value={item.emoji ?? ""}
                      onChange={(e) => {
                        const copy = [...rpRoles];
                        copy[idx] = { ...copy[idx], emoji: e.target.value };
                        setRpRoles(copy);
                      }}
                    />
                    <select
                      className="select"
                      value={item.style}
                      onChange={(e) => {
                        const copy = [...rpRoles];
                        copy[idx] = {
                          ...copy[idx],
                          style: Number(e.target.value) as RoleButtonStyle,
                        };
                        setRpRoles(copy);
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
                      onClick={() => setRpRoles((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove role button"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <button type="button" className="btn btn-primary" onClick={handleSaveRolePanel}>
                <Save size={15} />
                {editingPanelId ? "Save Changes" : "Save Role Panel"}
              </button>
            </div>

            <div className="card stack-sm">
              <h2 className="card-title">Live Preview</h2>
              <DiscordPreview
                embed={{
                  title: rpTitle,
                  description: rpDesc,
                  color: rpColor,
                  footerText: "Click a button to toggle the role on or off.",
                }}
                buttons={rpRoles.map((r) => ({
                  label: r.label || "Role",
                  style: r.style,
                  emoji: r.emoji,
                }))}
              />
            </div>
          </div>

          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 14 }}>Saved Role Panels</h2>
            {panels.length === 0 ? (
              <EmptyState icon={<Users size={20} />} title="No role panels yet" description="Save a panel above, then deploy it directly to a Discord channel." />
            ) : (
              <div className="stack-sm">
                {panels.map((p) => (
                  <div
                    key={p.id}
                    className="row-between"
                    style={{
                      background: "var(--bg-card-elevated)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: 12,
                      padding: 14,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>{p.title}</div>
                      <span className="field-hint">
                        {p.roles.length} role(s) · {p.messageId ? "Deployed in Discord" : "Draft"}
                      </span>
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingPanelId(p.id);
                          setRpChannelId(p.channelId);
                          setRpTitle(p.title);
                          setRpDesc(p.description);
                          setRpColor(p.color);
                          setRpRoles(p.roles);
                        }}
                      >
                        Edit
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleDeployRolePanel(p.id)}>
                        <Send size={13} />
                        {p.messageId ? "Sync" : "Deploy"}
                      </button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleDeleteRolePanel(p.id)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {tab === "faqs" ? (
        <div className="grid-composer">
          <form className="card stack-md" onSubmit={handleSaveFaq}>
            <div className="row-between">
              <h2 className="card-title">{faqId ? "Edit FAQ" : "Add FAQ Entry"}</h2>
              {faqId ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setFaqId(null); setFaqQuestion(""); setFaqAnswer(""); }}>
                  Cancel
                </button>
              ) : null}
            </div>
            <div className="field">
              <label className="field-label">Category</label>
              <input className="input" value={faqCategory} onChange={(e) => setFaqCategory(e.target.value)} required maxLength={50} />
            </div>
            <div className="field">
              <label className="field-label">Question</label>
              <input className="input" value={faqQuestion} onChange={(e) => setFaqQuestion(e.target.value)} required maxLength={150} />
            </div>
            <div className="field">
              <label className="field-label">Answer (max 1,000 chars)</label>
              <textarea className="textarea" value={faqAnswer} onChange={(e) => setFaqAnswer(e.target.value)} required maxLength={1000} />
            </div>
            <button type="submit" className="btn btn-primary" disabled={!faqId && faqs.length >= MAX_FAQS_PER_GUILD}>
              <Save size={15} />
              Save FAQ
            </button>
          </form>

          <div className="card stack-sm">
            <h2 className="card-title">FAQ Library</h2>
            {faqs.length === 0 ? (
              <EmptyState icon={<BookOpen size={20} />} title="No FAQs yet" description="Add concise answers members can look up via /faq." />
            ) : (
              faqs.map((faq) => (
                <div
                  key={faq.id}
                  style={{
                    background: "var(--bg-card-elevated)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 12,
                    padding: 13,
                  }}
                >
                  <div className="row-between">
                    <div className="row">
                      <span className="badge badge-indigo">{faq.category}</span>
                      <strong style={{ fontSize: 13.5 }}>{faq.question}</strong>
                    </div>
                    <div className="row" style={{ gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setFaqId(faq.id);
                          setFaqCategory(faq.category);
                          setFaqQuestion(faq.question);
                          setFaqAnswer(faq.answer);
                        }}
                      >
                        Edit
                      </button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleDeleteFaq(faq.id)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  <p className="card-desc" style={{ marginTop: 6 }}>{faq.answer}</p>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}

      {tab === "commands" ? (
        <div className="stack-lg">
          <div className="grid-composer">
            <form className="card stack-md" onSubmit={handleSaveCommand}>
              <div className="row-between">
                <h2 className="card-title">{cmdId ? "Edit Custom Command" : "New Custom Slash Command"}</h2>
                {cmdId ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setCmdId(null); setCmdName(""); setCmdDesc(""); setCmdContent(""); }}>
                    Cancel
                  </button>
                ) : null}
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label className="field-label">Command Name (no slash)</label>
                  <input className="input mono" value={cmdName} onChange={(e) => setCmdName(e.target.value)} placeholder="socials" required />
                </div>
                <div className="field">
                  <label className="field-label">Response Type</label>
                  <select className="select" value={cmdType} onChange={(e) => setCmdType(e.target.value as "text" | "embed")}>
                    <option value="text">Plain Text</option>
                    <option value="embed">Rich Embed</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label className="field-label">Slash Command Description</label>
                <input className="input" value={cmdDesc} onChange={(e) => setCmdDesc(e.target.value)} placeholder="View our social links" required maxLength={100} />
              </div>

              {cmdType === "text" ? (
                <div className="field">
                  <label className="field-label">Reply Content</label>
                  <textarea className="textarea" value={cmdContent} onChange={(e) => setCmdContent(e.target.value)} required />
                  <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                    <span className="field-hint">Variables:</span>
                    {COMMAND_VARIABLES.map((token) => (
                      <button
                        key={token}
                        type="button"
                        className="btn btn-ghost btn-sm mono"
                        style={{ border: "1px solid var(--border-subtle)", padding: "2px 8px", fontSize: 12 }}
                        onClick={() =>
                          setCmdContent((prev) =>
                            prev ? `${prev}${prev.endsWith(" ") ? "" : " "}${token}` : token,
                          )
                        }
                      >
                        {token}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="stack-sm">
                  <div className="field">
                    <label className="field-label">Embed Title</label>
                    <input className="input" value={cmdEmbed.title ?? ""} onChange={(e) => setCmdEmbed({ ...cmdEmbed, title: e.target.value })} />
                  </div>
                  <div className="field">
                    <label className="field-label">Embed Description</label>
                    <textarea className="textarea" value={cmdEmbed.description ?? ""} onChange={(e) => setCmdEmbed({ ...cmdEmbed, description: e.target.value })} />
                    <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                      <span className="field-hint">Variables:</span>
                      {COMMAND_VARIABLES.map((token) => (
                        <button
                          key={token}
                          type="button"
                          className="btn btn-ghost btn-sm mono"
                          style={{ border: "1px solid var(--border-subtle)", padding: "2px 8px", fontSize: 12 }}
                          onClick={() =>
                            setCmdEmbed((prev) => ({
                              ...prev,
                              description: prev.description
                                ? `${prev.description}${prev.description.endsWith(" ") ? "" : " "}${token}`
                                : token,
                            }))
                          }
                        >
                          {token}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <label className="row" style={{ fontSize: 13 }}>
                <input type="checkbox" checked={cmdEphemeral} onChange={(e) => setCmdEphemeral(e.target.checked)} />
                Reply privately (ephemeral)
              </label>

              <button type="submit" className="btn btn-primary" disabled={!cmdId && commands.length >= MAX_CUSTOM_COMMANDS_PER_GUILD}>
                <Save size={15} />
                Save & Sync to Discord
              </button>
            </form>

            <div className="card stack-sm">
              <h2 className="card-title">Live Preview</h2>
              <DiscordPreview
                content={
                  cmdType === "text"
                    ? cmdContent
                      ? resolveCommandPreview(cmdContent)
                      : "Type a response…"
                    : undefined
                }
                embed={
                  cmdType === "embed"
                    ? {
                        ...cmdEmbed,
                        title: cmdEmbed.title ? resolveCommandPreview(cmdEmbed.title) : cmdEmbed.title,
                        description: cmdEmbed.description
                          ? resolveCommandPreview(cmdEmbed.description)
                          : cmdEmbed.description,
                      }
                    : undefined
                }
              />
              <span className="field-hint">
                Preview resolves variables with sample values (<code>@Matthew</code>, <code>Matthew</code>, <code>#general</code>, <code>Creator Lounge</code>).
              </span>
            </div>
          </div>

          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>Active Custom Commands</h2>
            {commands.length === 0 ? (
              <EmptyState icon={<Terminal size={20} />} title="No custom commands yet" description="Create up to 25 native guild slash commands synced directly to Discord." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Command</th>
                      <th>Description</th>
                      <th>Type</th>
                      <th>Sync</th>
                      <th style={{ textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {commands.map((cmd) => (
                      <tr key={cmd.id}>
                        <td className="mono" style={{ fontWeight: 600 }}>/{cmd.name}</td>
                        <td>{cmd.description}</td>
                        <td><span className="badge badge-neutral">{cmd.responseType}</span></td>
                        <td>
                          <span className={`badge ${cmd.discordCommandId ? "badge-success" : "badge-warning"}`}>
                            {cmd.discordCommandId ? "Synced" : "Pending"}
                          </span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setCmdId(cmd.id);
                                setCmdName(cmd.name);
                                setCmdDesc(cmd.description);
                                setCmdType(cmd.responseType);
                                setCmdContent(cmd.responseContent);
                                if (cmd.embed) setCmdEmbed(cmd.embed);
                                setCmdEphemeral(cmd.ephemeral);
                              }}
                            >
                              Edit
                            </button>
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleDeleteCommand(cmd.id)}>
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
          </div>
        </div>
      ) : null}
    </div>
  );
}
