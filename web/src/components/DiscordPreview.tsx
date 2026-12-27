import type { ReactNode } from "react";
import type { EmbedDraft } from "@shared/types";
import { intToHexColor } from "../lib/format";

export interface PreviewButton {
  label: string;
  style: 1 | 2 | 3 | 4 | 5;
  emoji?: string;
}

function renderFormattedText(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|@\[[^\]]+\]|<@&\d+>|@\w+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          style={{
            background: "#1e1f22",
            padding: "1px 4px",
            borderRadius: 3,
            fontSize: "0.9em",
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("@[") && part.endsWith("]")) {
      return (
        <span key={idx} className="discord-mention">
          @{part.slice(2, -1)}
        </span>
      );
    }
    if (part.startsWith("<@&") || part.startsWith("@")) {
      return (
        <span key={idx} className="discord-mention">
          {part.startsWith("<@&") ? "@Role" : part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function DiscordPreview({
  botName = "Matthew's Bot",
  content,
  embed,
  buttons,
}: {
  botName?: string;
  content?: string;
  embed?: EmbedDraft;
  buttons?: PreviewButton[];
}) {
  const hasEmbed =
    embed &&
    (embed.authorName ||
      embed.title ||
      embed.description ||
      embed.thumbnailUrl ||
      embed.imageUrl ||
      embed.footerText ||
      (embed.fields && embed.fields.length > 0));

  const accentHex = intToHexColor(embed?.color);

  const mergedButtons: PreviewButton[] = [...(buttons ?? [])];
  if (embed?.buttonLabel && embed.buttonUrl) {
    mergedButtons.push({ label: embed.buttonLabel, style: 5 });
  }

  return (
    <div className="discord-frame">
      <div className="discord-bot-avatar">M</div>
      <div className="discord-body">
        <div className="discord-header">
          <span className="discord-bot-name">{botName}</span>
          <span className="discord-app-tag">APP</span>
          <span className="discord-time">Today at 12:00 PM</span>
        </div>

        {content ? (
          <div className="discord-content">{renderFormattedText(content)}</div>
        ) : null}

        {hasEmbed && embed ? (
          <div
            className="discord-embed"
            style={{ borderLeftColor: accentHex }}
          >
            <div className="discord-embed-top">
              <div className="stack-sm" style={{ flex: 1, minWidth: 0 }}>
                {embed.authorName ? (
                  <div className="discord-embed-author">
                    {embed.authorIconUrl ? (
                      <img src={embed.authorIconUrl} alt="" />
                    ) : null}
                    <span>{embed.authorName}</span>
                  </div>
                ) : null}
                {embed.title ? (
                  <div
                    className={`discord-embed-title ${embed.url ? "link" : ""}`}
                  >
                    {embed.title}
                  </div>
                ) : null}
                {embed.description ? (
                  <div className="discord-embed-desc">
                    {renderFormattedText(embed.description)}
                  </div>
                ) : null}
              </div>
              {embed.thumbnailUrl ? (
                <img
                  src={embed.thumbnailUrl}
                  alt=""
                  className="discord-embed-thumb"
                />
              ) : null}
            </div>

            {embed.fields && embed.fields.length > 0 ? (
              <div className="discord-embed-fields">
                {embed.fields.map((field, index) => (
                  <div
                    key={index}
                    className={`discord-embed-field ${field.inline ? "inline" : ""}`}
                  >
                    <div className="discord-field-name">{field.name || "Field"}</div>
                    <div className="discord-field-value">
                      {renderFormattedText(field.value || "—")}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {embed.imageUrl ? (
              <img src={embed.imageUrl} alt="" className="discord-embed-image" />
            ) : null}

            {(embed.footerText || embed.timestamp) ? (
              <div className="discord-embed-footer">
                {[embed.footerText, embed.timestamp ? "Today at 12:00 PM" : ""]
                  .filter(Boolean)
                  .join(" • ")}
              </div>
            ) : null}
          </div>
        ) : null}

        {mergedButtons.length > 0 ? (
          <div className="discord-buttons">
            {mergedButtons.map((btn, idx) => (
              <span key={idx} className={`discord-btn discord-btn-${btn.style}`}>
                {btn.emoji ? <span>{btn.emoji}</span> : null}
                <span>{btn.label}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
