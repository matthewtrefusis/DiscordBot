import type { ReactNode } from "react";

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h4 style={{ fontSize: "15px" }}>{title}</h4>
      <p style={{ maxWidth: 380, fontSize: "13px" }}>{description}</p>
      {action ? <div style={{ marginTop: 6 }}>{action}</div> : null}
    </div>
  );
}
