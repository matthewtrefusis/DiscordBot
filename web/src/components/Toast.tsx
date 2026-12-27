import { CheckCircle2, AlertCircle, X } from "lucide-react";

export interface ToastMessage {
  id: string;
  kind: "success" | "error";
  text: string;
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.kind}`}>
          {toast.kind === "success" ? (
            <CheckCircle2 size={17} color="#22c55e" />
          ) : (
            <AlertCircle size={17} color="#ef4444" />
          )}
          <span style={{ flex: 1 }}>{toast.text}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
