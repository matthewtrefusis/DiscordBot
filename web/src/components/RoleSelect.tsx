import type { DiscordRoleSummary } from "@shared/types";

export function RoleSelect({
  id,
  value,
  roles,
  placeholder = "None",
  allowEmpty = true,
  onChange,
}: {
  id?: string;
  value: string | null;
  roles: DiscordRoleSummary[];
  placeholder?: string;
  allowEmpty?: boolean;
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
      {roles.map((role) => (
        <option key={role.id} value={role.id} disabled={role.managed}>
          @{role.name}
          {role.managed ? " (managed)" : ""}
        </option>
      ))}
    </select>
  );
}
