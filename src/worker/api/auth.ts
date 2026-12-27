import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  BOT_INVITE_PERMISSIONS,
  DISCORD_PERMISSIONS,
} from "../../shared/discord-constants";
import type { AuthSessionUser } from "../../shared/types";
import type { AppEnv } from "../env";
import {
  decryptSessionPayload,
  encryptSessionPayload,
  generateSecureToken,
  sha256Hex,
  timingSafeEqualString,
} from "../lib/crypto";
import {
  exchangeOAuthCode,
  getBotApplication,
  getOAuthGuilds,
  getOAuthUser,
  hasGuildPermission,
  type DiscordGuildRaw,
} from "../lib/discord-api";
import { errorMessage, logError } from "../lib/logger";

export const SESSION_COOKIE_NAME = "discordbot_session";
const STATE_COOKIE_NAME = "discordbot_oauth_state";
const OAUTH_NEXT_COOKIE_NAME = "discordbot_oauth_next";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export function isSafeOAuthNextPath(value: string | undefined): value is string {
  return typeof value === "string" && /^\/appeal\/\d{17,20}$/.test(value);
}

export interface SessionData {
  u: AuthSessionUser;
  at: string; // Discord OAuth access token (kept encrypted inside cookie — zero KV/D1!)
  exp: number;
}

export interface AuthVariables {
  session: SessionData;
  manageableGuilds: DiscordGuildRaw[];
}

function isSecureRequest(url: string): boolean {
  return new URL(url).protocol === "https:";
}

function getCache(): Cache | null {
  try {
    const store = caches as unknown as { default?: Cache };
    return store.default ?? null;
  } catch {
    return null;
  }
}

export async function cachedFetchJson<T>(
  cacheKeyPath: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>,
  bypassCache = false,
): Promise<T> {
  const cache = getCache();
  const cacheRequest = new Request(`https://cache.internal/${cacheKeyPath}`);
  if (cache && !bypassCache) {
    try {
      const hit = await cache.match(cacheRequest);
      if (hit) {
        return (await hit.json()) as T;
      }
    } catch {
      // Cache API unavailable or errored; fall through
    }
  }

  const data = await fetcher();
  if (cache) {
    try {
      await cache.put(
        cacheRequest,
        new Response(JSON.stringify(data), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `max-age=${ttlSeconds}`,
          },
        }),
      );
    } catch {
      // Ignore cache write errors
    }
  }
  return data;
}

export async function resolveBotClientId(env: AppEnv): Promise<string | null> {
  if (env.DISCORD_CLIENT_ID) {
    return env.DISCORD_CLIENT_ID;
  }
  if (!env.DISCORD_BOT_TOKEN) {
    return null;
  }
  try {
    const app = await cachedFetchJson("bot-app-id", 300, () =>
      getBotApplication(env.DISCORD_BOT_TOKEN!),
    );
    return app.id;
  } catch {
    return null;
  }
}

export function buildBotInviteUrl(
  clientId: string,
  guildId?: string,
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    scope: "bot applications.commands",
    permissions: BOT_INVITE_PERMISSIONS,
  });
  if (guildId) {
    params.set("guild_id", guildId);
    params.set("disable_guild_select", "true");
  }
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export async function readSession(
  env: AppEnv,
  cookieValue: string | undefined,
): Promise<SessionData | null> {
  if (!cookieValue || !env.DISCORD_CLIENT_SECRET) {
    return null;
  }
  const session = await decryptSessionPayload<SessionData>(
    env.DISCORD_CLIENT_SECRET,
    cookieValue,
  );
  if (!session || typeof session.exp !== "number" || session.exp <= Date.now()) {
    return null;
  }
  if (!session.u?.id || !session.at) {
    return null;
  }
  return session;
}

export async function getUserManageableGuilds(
  accessToken: string,
  bypassCache = false,
): Promise<DiscordGuildRaw[]> {
  const tokenHash = await sha256Hex(accessToken);
  const allGuilds = await cachedFetchJson(
    `user-guilds/${tokenHash}`,
    60,
    () => getOAuthGuilds(accessToken),
    bypassCache,
  );
  return allGuilds.filter(
    (g) =>
      Boolean(g.owner) ||
      hasGuildPermission(g.permissions, DISCORD_PERMISSIONS.MANAGE_GUILD),
  );
}

export function verifyCsrfRequest(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).origin === new URL(request.url).origin;
    } catch {
      return false;
    }
  }
  return request.headers.get("x-requested-with") === "fetch";
}

export const authRoutes = new Hono<{ Bindings: AppEnv }>();

authRoutes.get("/me", async (c) => {
  const oauthConfigured = Boolean(
    c.env.DISCORD_CLIENT_ID && c.env.DISCORD_CLIENT_SECRET,
  );
  const botClientId = await resolveBotClientId(c.env);
  const session = await readSession(c.env, getCookie(c, SESSION_COOKIE_NAME));
  return c.json({
    authenticated: Boolean(session),
    user: session ? session.u : null,
    oauthConfigured,
    botClientId,
  });
});

authRoutes.get("/login", async (c) => {
  const clientId = c.env.DISCORD_CLIENT_ID;
  const clientSecret = c.env.DISCORD_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return c.json(
      {
        error:
          "Discord OAuth2 is not configured. Add DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET Worker secrets.",
      },
      503,
    );
  }

  const state = generateSecureToken(24);
  setCookie(c, STATE_COOKIE_NAME, state, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: 600,
    secure: isSecureRequest(c.req.url),
  });

  const next = c.req.query("next");
  if (isSafeOAuthNextPath(next)) {
    setCookie(c, OAUTH_NEXT_COOKIE_NAME, next, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 600,
      secure: isSecureRequest(c.req.url),
    });
  } else {
    deleteCookie(c, OAUTH_NEXT_COOKIE_NAME, { path: "/" });
  }

  const redirectUri = `${new URL(c.req.url).origin}/api/auth/callback`;
  const authorizeUrl = new URL("https://discord.com/oauth2/authorize");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", "identify guilds");
  authorizeUrl.searchParams.set("state", state);

  return c.redirect(authorizeUrl.toString(), 302);
});

authRoutes.get("/callback", async (c) => {
  const clientId = c.env.DISCORD_CLIENT_ID;
  const clientSecret = c.env.DISCORD_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return c.json({ error: "Discord OAuth2 is not configured." }, 503);
  }

  const code = c.req.query("code");
  const state = c.req.query("state");
  const expectedState = getCookie(c, STATE_COOKIE_NAME);
  const nextPath = getCookie(c, OAUTH_NEXT_COOKIE_NAME);

  deleteCookie(c, STATE_COOKIE_NAME, { path: "/" });
  deleteCookie(c, OAUTH_NEXT_COOKIE_NAME, { path: "/" });

  if (!code || !state || !expectedState) {
    return c.json({ error: "Invalid or missing OAuth state." }, 400);
  }

  const stateOk = await timingSafeEqualString(state, expectedState);
  if (!stateOk) {
    return c.json({ error: "OAuth state verification failed." }, 400);
  }

  try {
    const redirectUri = `${new URL(c.req.url).origin}/api/auth/callback`;
    const tokenRes = await exchangeOAuthCode({
      clientId,
      clientSecret,
      code,
      redirectUri,
    });
    const user = await getOAuthUser(tokenRes.access_token);
    const ttlSec = Math.min(
      SESSION_TTL_SECONDS,
      Math.max(60, (tokenRes.expires_in ?? SESSION_TTL_SECONDS) - 60),
    );
    const session: SessionData = {
      u: {
        id: user.id,
        username: user.username,
        globalName: user.global_name ?? null,
        avatar: user.avatar ?? null,
      },
      at: tokenRes.access_token,
      exp: Date.now() + ttlSec * 1000,
    };

    const encrypted = await encryptSessionPayload(clientSecret, session);
    setCookie(c, SESSION_COOKIE_NAME, encrypted, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: ttlSec,
      secure: isSecureRequest(c.req.url),
    });

    return c.redirect(isSafeOAuthNextPath(nextPath) ? nextPath : "/guilds", 302);
  } catch (error) {
    logError("Discord OAuth callback failed", { error: errorMessage(error) });
    return c.redirect(
      isSafeOAuthNextPath(nextPath) ? `${nextPath}?auth=error` : "/?auth=error",
      302,
    );
  }
});

authRoutes.post("/logout", (c) => {
  if (!verifyCsrfRequest(c.req.raw)) {
    return c.json({ error: "Forbidden CSRF check." }, 403);
  }
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
  return c.json({ ok: true });
});
