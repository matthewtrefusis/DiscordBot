import { useEffect, useState } from "react";
import { CalendarClock, Plus, Send, Trash2 } from "lucide-react";
import {
  EMBED_COLOR_PRESETS,
  MAX_EMBED_FIELDS,
  MAX_PENDING_ANNOUNCEMENTS_PER_GUILD,
} from "@shared/discord-constants";
import type {
  DiscordGuildMeta,
  EmbedDraft,
  ScheduledAnnouncement,
} from "@shared/types";
import { api } from "../lib/api";
import { formatDateTime, hexToIntColor, intToHexColor } from "../lib/format";
import { ChannelSelect } from "../components/ChannelSelect";
import { DiscordPreview } from "../components/DiscordPreview";

function defaultScheduleValue(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const STARTER_TEMPLATES: Array<{ name: string; content: string; embed: EmbedDraft }> = [
  {
    name: "Stream Schedule",
    content: "",
    embed: {
      authorName: "WEEKLY SCHEDULE",
      title: "Live This Week",
      description: "Catch all the upcoming streams right here. Click **Watch** when we go live!",
      color: 0x9146ff,
      fields: [
        { name: "Monday", value: "7 PM · Ranked Climb", inline: true },
        { name: "Wednesday", value: "8 PM · Viewer Games", inline: true },
        { name: "Saturday", value: "6 PM · Community Night", inline: true },
      ],
      footerText: "Matthew's Bot · Schedule",
      timestamp: true,
    },
  },
  {
    name: "Server Rules",
    content: "",
    embed: {
      title: "Community Guidelines",
      description: "Welcome in! Keep the server fun and respectful for everyone:",
      color: 0x6366f1,
      fields: [
        { name: "1. Be respectful", value: "Zero harassment, hate speech, or personal attacks.", inline: false },
        { name: "2. Stay on topic", value: "Use the matching channels and keep self-promo in designated spots.", inline: false },
        { name: "3. No spam or scams", value: "Suspicious links or floods result in an immediate timeout or ban.", inline: false },
      ],
      footerText: "Matthew's Bot · Rules",
    },
  },
  {
    name: "Patch Notes",
    content: "",
    embed: {
      authorName: "CHANGELOG",
      title: "Server Update · What's New",
      description: "Here's a quick look at what just shipped:",
      color: 0x22c55e,
      fields: [
        { name: "Added", value: "• Multi-category ticket buttons\n• Native Discord `/poll`\n• YouTube Shorts filter", inline: false },
        { name: "Improved", value: "• Stream embeds now update automatically when streams go offline.", inline: false },
      ],
      footerText: "Matthew's Bot",
      timestamp: true,
    },
  },
  {
    name: "Community Event",
    content: "",
    embed: {
      title: "Weekend Custom Tournament",
      description: "Grab your squad and sign up before Friday night! Prizes for top 3 teams.",
      color: 0xf59e0b,
      fields: [
        { name: "Date", value: "Saturday · 8 PM UTC", inline: true },
        { name: "Format", value: "4v4 Single Elim", inline: true },
      ],
      footerText: "Matthew's Bot · Events",
      timestamp: true,
    },
  },
];

export function EmbedsPage({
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
  const [channelId, setChannelId] = useState<string | null>(
    meta.channels[0]?.id ?? null,
  );
  const [content, setContent] = useState("");
  const [embed, setEmbed] = useState<EmbedDraft>({
    title: "Weekend Community Stream",
    description: "Join us this Saturday for custom matches, giveaways, and Q&A!",
    color: 0x6366f1,
    fields: [{ name: "When", value: "Saturday · 8 PM UTC", inline: true }],
    timestamp: true,
    footerText: "Matthew's Bot Announcement",
  });
  const [scheduleLabel, setScheduleLabel] = useState("Weekend Announcement");
  const [scheduleAt, setScheduleAt] = useState(defaultScheduleValue());
  const [busy, setBusy] = useState(false);

  const [queue, setQueue] = useState<ScheduledAnnouncement[]>([]);

  const loadQueue = async () => {
    try {
      const res = await api.listScheduledAnnouncements(guildId);
      setQueue(res.announcements);
    } catch {
      // handled silently on first load
    }
  };

  useEffect(() => {
    void loadQueue();
  }, [guildId]);

  const updateField = (index: number, patch: Partial<{ name: string; value: string; inline: boolean }>) => {
    setEmbed((prev) => {
      const next = [...(prev.fields ?? [])];
      next[index] = { ...next[index], ...patch };
      return { ...prev, fields: next };
    });
  };

  const handleSendNow = async () => {
    if (!channelId) {
      notify("error", "Choose a target channel first.");
      return;
    }
    setBusy(true);
    try {
      await api.sendAnnouncement(guildId, { channelId, content, embed });
      notify("success", "Embed posted directly to Discord (0 D1 rows stored)!");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Send failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSchedule = async () => {
    if (!channelId) {
      notify("error", "Choose a target channel first.");
      return;
    }
    const ts = new Date(scheduleAt).getTime();
    if (!Number.isFinite(ts) || ts <= Date.now()) {
      notify("error", "Pick a future date and time.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.scheduleAnnouncement(guildId, {
        channelId,
        title: scheduleLabel.trim() || embed.title?.trim() || "Scheduled Post",
        content,
        embed,
        scheduledFor: ts,
      });
      setQueue((prev) =>
        [...prev, res.announcement].sort((a, b) => a.scheduledFor - b.scheduledFor),
      );
      await onChanged();
      notify("success", "Scheduled! Row will auto-delete right after delivery.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not schedule post.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await api.deleteScheduledAnnouncement(guildId, id);
      setQueue((prev) => prev.filter((item) => item.id !== id));
      await onChanged();
      notify("success", "Removed scheduled announcement.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Delete failed.");
    }
  };

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Embed Composer</h1>
          <p className="page-subtitle">
            Build rich Discord announcements with starter templates and live preview. Instant sends write zero database rows.
          </p>
        </div>
      </div>

      <section className="grid-composer">
        <div className="card stack-md">
          <div className="field">
            <span className="field-label">Starter Templates</span>
            <div className="row" style={{ gap: 6 }}>
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.name}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setContent(tpl.content);
                    setEmbed(tpl.embed);
                    setScheduleLabel(tpl.name);
                  }}
                >
                  {tpl.name}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="emb-channel">
              Target Channel
            </label>
            <ChannelSelect
              id="emb-channel"
              value={channelId}
              channels={meta.channels}
              onChange={setChannelId}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="emb-content">
              Plain Message Text (Optional)
            </label>
            <textarea
              id="emb-content"
              className="textarea"
              style={{ minHeight: 62 }}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Optional text shown above the embed…"
            />
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="emb-author">
                Author Name
              </label>
              <input
                id="emb-author"
                className="input"
                value={embed.authorName ?? ""}
                onChange={(e) => setEmbed({ ...embed, authorName: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="emb-author-icon">
                Author Icon URL (https://)
              </label>
              <input
                id="emb-author-icon"
                className="input"
                value={embed.authorIconUrl ?? ""}
                onChange={(e) => setEmbed({ ...embed, authorIconUrl: e.target.value })}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="emb-title">
                Embed Title
              </label>
              <input
                id="emb-title"
                className="input"
                value={embed.title ?? ""}
                onChange={(e) => setEmbed({ ...embed, title: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="emb-url">
                Title URL (Optional)
              </label>
              <input
                id="emb-url"
                className="input"
                value={embed.url ?? ""}
                onChange={(e) => setEmbed({ ...embed, url: e.target.value })}
                placeholder="https://..."
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="emb-desc">
              Description
            </label>
            <textarea
              id="emb-desc"
              className="textarea"
              value={embed.description ?? ""}
              onChange={(e) => setEmbed({ ...embed, description: e.target.value })}
            />
          </div>

          <div className="field">
            <span className="field-label">Accent Color</span>
            <div className="row" style={{ gap: 8 }}>
              {EMBED_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  className={`swatch ${embed.color === preset.value ? "active" : ""}`}
                  style={{ background: preset.hex }}
                  title={preset.name}
                  onClick={() => setEmbed({ ...embed, color: preset.value })}
                />
              ))}
              <input
                type="text"
                className="input mono"
                style={{ width: 108, padding: "5px 9px" }}
                value={intToHexColor(embed.color)}
                onChange={(e) => setEmbed({ ...embed, color: hexToIntColor(e.target.value) })}
                aria-label="Hex color"
              />
            </div>
          </div>

          <div className="stack-sm">
            <div className="row-between">
              <span className="field-label">
                Fields ({embed.fields?.length ?? 0} / {MAX_EMBED_FIELDS})
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={(embed.fields?.length ?? 0) >= MAX_EMBED_FIELDS}
                onClick={() =>
                  setEmbed((prev) => ({
                    ...prev,
                    fields: [
                      ...(prev.fields ?? []),
                      { name: "New Field", value: "Details here", inline: true },
                    ],
                  }))
                }
              >
                <Plus size={13} />
                Add Field
              </button>
            </div>

            {(embed.fields ?? []).map((field, index) => (
              <div
                key={index}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1.4fr auto auto",
                  gap: 8,
                  alignItems: "center",
                }}
              >
                <input
                  className="input"
                  placeholder="Name"
                  value={field.name}
                  onChange={(e) => updateField(index, { name: e.target.value })}
                />
                <input
                  className="input"
                  placeholder="Value"
                  value={field.value}
                  onChange={(e) => updateField(index, { value: e.target.value })}
                />
                <label className="row" style={{ fontSize: 11.5, gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(field.inline)}
                    onChange={(e) => updateField(index, { inline: e.target.checked })}
                  />
                  Inline
                </label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="Remove field"
                  onClick={() =>
                    setEmbed((prev) => ({
                      ...prev,
                      fields: (prev.fields ?? []).filter((_, i) => i !== index),
                    }))
                  }
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="emb-thumb">
                Thumbnail URL (https://)
              </label>
              <input
                id="emb-thumb"
                className="input"
                value={embed.thumbnailUrl ?? ""}
                onChange={(e) => setEmbed({ ...embed, thumbnailUrl: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="emb-image">
                Banner Image URL (https://)
              </label>
              <input
                id="emb-image"
                className="input"
                value={embed.imageUrl ?? ""}
                onChange={(e) => setEmbed({ ...embed, imageUrl: e.target.value })}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="emb-footer">
                Footer Text
              </label>
              <input
                id="emb-footer"
                className="input"
                value={embed.footerText ?? ""}
                onChange={(e) => setEmbed({ ...embed, footerText: e.target.value })}
              />
            </div>
            <label className="row" style={{ alignSelf: "end", paddingBottom: 10, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={Boolean(embed.timestamp)}
                onChange={(e) => setEmbed({ ...embed, timestamp: e.target.checked })}
              />
              Include Timestamp
            </label>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="emb-btn-label">
                CTA Link Button Label
              </label>
              <input
                id="emb-btn-label"
                className="input"
                value={embed.buttonLabel ?? ""}
                onChange={(e) => setEmbed({ ...embed, buttonLabel: e.target.value })}
                placeholder="Join Event"
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="emb-btn-url">
                CTA Button URL (https://)
              </label>
              <input
                id="emb-btn-url"
                className="input"
                value={embed.buttonUrl ?? ""}
                onChange={(e) => setEmbed({ ...embed, buttonUrl: e.target.value })}
                placeholder="https://..."
              />
            </div>
          </div>
        </div>

        <div className="sticky-col stack-md">
          <div className="card stack-sm">
            <h2 className="card-title">Live Discord Preview</h2>
            <DiscordPreview content={content} embed={embed} />
          </div>

          <div className="card stack-md">
            <div className="row-between">
              <h2 className="card-title">Publish or Schedule</h2>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSendNow}
                disabled={busy}
              >
                <Send size={15} />
                Send Now
              </button>
            </div>

            <div
              style={{
                borderTop: "1px solid var(--border-subtle)",
                paddingTop: 14,
              }}
              className="stack-sm"
            >
              <div className="form-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="sched-label">
                    Queue Label
                  </label>
                  <input
                    id="sched-label"
                    className="input"
                    value={scheduleLabel}
                    onChange={(e) => setScheduleLabel(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="sched-time">
                    Send At (Local Time)
                  </label>
                  <input
                    id="sched-time"
                    type="datetime-local"
                    className="input"
                    value={scheduleAt}
                    onChange={(e) => setScheduleAt(e.target.value)}
                  />
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleSchedule}
                disabled={busy || queue.filter((q) => q.status === "pending").length >= MAX_PENDING_ANNOUNCEMENTS_PER_GUILD}
              >
                <CalendarClock size={15} />
                Schedule Post (Auto-Deletes on Send)
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Pending Queue ({queue.length} / {MAX_PENDING_ANNOUNCEMENTS_PER_GUILD})
            </h2>
            <p className="card-desc">
              Delivered announcements vanish automatically from D1; failed rows prune after 3 days.
            </p>
          </div>
        </div>

        {queue.length === 0 ? (
          <p className="card-desc">Queue is empty.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Label</th>
                  <th>Channel</th>
                  <th>Scheduled For</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((item) => {
                  const ch = meta.channels.find((c) => c.id === item.channelId);
                  return (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.title}</div>
                        {item.errorMessage ? (
                          <div className="field-hint" style={{ color: "#fca5a5" }}>
                            {item.errorMessage}
                          </div>
                        ) : null}
                      </td>
                      <td className="mono field-hint">
                        {ch ? `#${ch.name}` : item.channelId}
                      </td>
                      <td>{formatDateTime(item.scheduledFor)}</td>
                      <td>
                        <span
                          className={`badge ${item.status === "failed" ? "badge-danger" : "badge-indigo"}`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void handleCancel(item.id)}
                        >
                          <Trash2 size={13} />
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
