import { Hono } from "hono";
import {
  DEFAULT_COMPANION_PRESENCE,
  normalizeCompanionPresence,
} from "../../../shared/discord-constants";
import type {
  CompanionHeartbeat,
  CompanionPresenceConfig,
} from "../../../shared/types";
import { companionHeartbeatSchema } from "../../../shared/validation";
import { getAppState, setAppState } from "../../db/app-state";
import { listAllCompanionGuildConfigs } from "../../db/guilds";
import type { AppEnv } from "../../env";
import { sha256Hex, timingSafeEqualString } from "../../lib/crypto";
import { formatZodError } from "../middleware";

const PRESENCE_KEY = "companion_presence";
const HEARTBEAT_KEY = "companion_heartbeat";
const HEARTBEAT_TTL_MS = 180_000;

export async function getCompanionPresence(
  db: D1Database,
): Promise<CompanionPresenceConfig> {
  const raw = await getAppState(db, PRESENCE_KEY);
  if (!raw) return { ...DEFAULT_COMPANION_PRESENCE };
  try {
    return normalizeCompanionPresence(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_COMPANION_PRESENCE };
  }
}

export async function setCompanionPresence(
  db: D1Database,
  presence: CompanionPresenceConfig,
): Promise<void> {
  await setAppState(db, PRESENCE_KEY, JSON.stringify(presence), null);
}

export async function getCompanionHeartbeat(
  db: D1Database,
): Promise<CompanionHeartbeat | null> {
  const raw = await getAppState(db, HEARTBEAT_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CompanionHeartbeat;
  } catch {
    return null;
  }
}

export async function setCompanionHeartbeat(
  db: D1Database,
  heartbeat: CompanionHeartbeat,
): Promise<void> {
  await setAppState(
    db,
    HEARTBEAT_KEY,
    JSON.stringify(heartbeat),
    Date.now() + HEARTBEAT_TTL_MS,
  );
}

export const companionRoutes = new Hono<{ Bindings: AppEnv }>();

companionRoutes.use("*", async (c, next) => {
  const expected = c.env.COMPANION_SYNC_SECRET;
  if (!expected) {
    return c.json(
      { error: "COMPANION_SYNC_SECRET is not configured." },
      503,
    );
  }
  const authHeader = c.req.header("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const provided = match ? match[1].trim() : "";
  if (!provided) {
    return c.json({ error: "Missing companion bearer token." }, 401);
  }
  const ok = await timingSafeEqualString(provided, expected);
  if (!ok) {
    return c.json({ error: "Invalid companion bearer token." }, 401);
  }
  await next();
});

function etagMatches(ifNoneMatch: string | undefined, expectedHash: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(",")
    .map((part) => part.trim())
    .some((tag) => {
      if (tag === "*") return true;
      const normalized = tag.replace(/^W\//i, "").replace(/^"|"$/g, "");
      return normalized === expectedHash;
    });
}

companionRoutes.get("/sync", async (c) => {
  const [presence, guilds] = await Promise.all([
    getCompanionPresence(c.env.DB),
    listAllCompanionGuildConfigs(c.env.DB),
  ]);
  const json = JSON.stringify({ presence, guilds });
  const hash = await sha256Hex(json);
  const etag = `W/"${hash}"`;
  if (etagMatches(c.req.header("if-none-match"), hash)) {
    return new Response(null, {
      status: 304,
      headers: { ETag: etag, "Cache-Control": "no-store" },
    });
  }
  return new Response(json, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ETag: etag,
      "Cache-Control": "no-store",
    },
  });
});

companionRoutes.post("/heartbeat", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = companionHeartbeatSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  await setCompanionHeartbeat(c.env.DB, {
    ...parsed.data,
    lastSeenAt: Date.now(),
  });
  return c.json({ ok: true });
});
