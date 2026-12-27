export type LogLevel = "info" | "warn" | "error";

function emit(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>,
): void {
  const entry = JSON.stringify({
    level,
    message,
    ...(meta ?? {}),
    ts: new Date().toISOString(),
  });
  if (level === "error") {
    console.error(entry);
  } else if (level === "warn") {
    console.warn(entry);
  } else {
    console.log(entry);
  }
}

export function logInfo(message: string, meta?: Record<string, unknown>): void {
  emit("info", message, meta);
}

export function logWarn(message: string, meta?: Record<string, unknown>): void {
  emit("warn", message, meta);
}

export function logError(message: string, meta?: Record<string, unknown>): void {
  emit("error", message, meta);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
