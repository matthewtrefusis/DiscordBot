import type { Context, Next } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv } from "../env";
import { errorMessage, logError } from "../lib/logger";
import {
  getUserManageableGuilds,
  readSession,
  SESSION_COOKIE_NAME,
  verifyCsrfRequest,
  type AuthVariables,
} from "./auth";

export type ApiEnv = {
  Bindings: AppEnv;
  Variables: AuthVariables;
};

export async function requireAuth(
  c: Context<ApiEnv>,
  next: Next,
): Promise<Response | void> {
  if (!verifyCsrfRequest(c.req.raw)) {
    return c.json({ error: "CSRF validation failed." }, 403);
  }
  const session = await readSession(c.env, getCookie(c, SESSION_COOKIE_NAME));
  if (!session) {
    return c.json({ error: "Authentication required." }, 401);
  }
  c.set("session", session);
  await next();
}

export async function requireGuildAdmin(
  c: Context<ApiEnv>,
  next: Next,
): Promise<Response | void> {
  const guildId = c.req.param("guildId");
  if (!guildId || !/^\d{17,20}$/.test(guildId)) {
    return c.json({ error: "Invalid guild ID." }, 400);
  }
  const session = c.get("session");
  try {
    const guilds = await getUserManageableGuilds(session.at);
    const hasAccess = guilds.some((g) => g.id === guildId);
    if (!hasAccess) {
      return c.json(
        { error: "You do not have Manage Server access for this guild." },
        403,
      );
    }
    c.set("manageableGuilds", guilds);
    await next();
  } catch (error) {
    logError("Failed to verify guild access", {
      guildId,
      error: errorMessage(error),
    });
    return c.json({ error: "Could not verify Discord server permissions." }, 502);
  }
}

export function formatZodError(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  const first = issues[0];
  if (!first) return "Invalid request body.";
  const path = first.path.length > 0 ? `${first.path.join(".")}: ` : "";
  return `${path}${first.message}`;
}
