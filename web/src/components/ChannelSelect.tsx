import type { DiscordChannelSummary } from "@shared/types";

export function ChannelSelect({
  id,
  value,
  channels,
  placeholder = "Select a channel…",
  allowEmpty = true,
  isCategory = false,
  onChange,
}: {
  id?: string;
  value: string | null;
  channels: DiscordChannelSummary[];
  placeholder?: string;
  allowEmpty?: boolean;
  isCategory?: boolean;
  onChange: (next: string | null) => void;
}) {
  return (
    <select
      id={id}
      className="select"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value ? e.target.value : null)}
    >
      {allowEmpty ? <option value="">{placeholder}</option> : null}
      {channels.map((ch) => (
        <option key={ch.id} value={ch.id}>
          {isCategory ? `📁 ${ch.name}` : `# ${ch.name}`}
        </option>
      ))}
    </select>
  );
}
