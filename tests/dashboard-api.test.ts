import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/env";
import { encryptSessionPayload } from "../src/worker/lib/crypto";
import { SESSION_COOKIE_NAME } from "../src/worker/api/auth";

const GUILD_ID = "111111111111111111";
const OTHER_GUILD_ID = "222222222222222222";
const CHANNEL_ID = "333333333333333333";
const ROLE_ID = "444444444444444444";
const CLIENT_SECRET = "super-secret-oauth-key-for-testing";

function makeEnv(): AppEnv {
  return {
    ...env,
    DISCORD_PUBLIC_KEY: "00".repeat(32),
    DISCORD_BOT_TOKEN: "test-bot-token",
    DISCORD_CLIENT_ID: "999999999999999999",
    DISCORD_CLIENT_SECRET: CLIENT_SECRET,
    TWITCH_CLIENT_ID: "twitch-id",
    TWITCH_CLIENT_SECRET: "twitch-secret",
    YOUTUBE_API_KEY: "yt-key",
  };
}

async function sessionCookieHeader(): Promise<string> {
  const token = await encryptSessionPayload(CLIENT_SECRET, {
    u: { id: "555555555555555555", username: "matthew", globalName: "Matthew", avatar: null },
    at: "discord-user-access-token",
    exp: Date.now() + 3600_000,
  });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

async function call(
  testEnv: AppEnv,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`https://bot.example${path}`, init),
    testEnv,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Dashboard API & Stateless AES-GCM OAuth2", () => {
  it("exposes health endpoint, enforces 401 when unauthenticated, and rejects OAuth state mismatch", async () => {
    const testEnv = makeEnv();

    const health = await call(testEnv, "/api/health");
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: "ok", kv: false });

    const unauth = await call(testEnv, "/api/guilds");
    expect(unauth.status).toBe(401);

    const badCb = await call(testEnv, "/api/auth/callback?code=abc&state=wrong", {
      headers: { Cookie: "discordbot_oauth_state=expected" },
    });
    expect(badCb.status).toBe(400);
  });

  it("enforces CSRF and guild Manage Server authorization", async () => {
    const testEnv = makeEnv();
    const cookie = await sessionCookieHeader();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/users/@me/guilds")) {
        return Response.json([
          { id: GUILD_ID, name: "My Server", permissions: "32", owner: true },
        ]);
      }
      return Response.json([]);
    });

    // Missing CSRF header & Origin on PATCH rejected
    const csrfRes = await call(testEnv, `/api/guilds/${GUILD_ID}/config`, {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ modules: { faqs: false } }),
    });
    expect(csrfRes.status).toBe(403);

    // Non-managed guild denied with 403
    const denied = await call(testEnv, `/api/guilds/${OTHER_GUILD_ID}/overview`, {
      headers: { Cookie: cookie },
    });
    expect(denied.status).toBe(403);
  });

  it("supports full CRUD lifecycle with stateless panels, zero-storage sends, storage footprint, and prune", async () => {
    const testEnv = makeEnv();
    const cookie = await sessionCookieHeader();

    const headers = {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Requested-With": "fetch",
    };

    const discordRequests: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      discordRequests.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("/users/@me/guilds")) {
        return Response.json([
          { id: GUILD_ID, name: "My Server", permissions: "32", owner: true },
        ]);
      }
      if (url.includes("id.twitch.tv/oauth2/token")) {
        return Response.json({ access_token: "tw-tok", expires_in: 3600 });
      }
      if (url.includes("api.twitch.tv/helix/users")) {
        return Response.json({
          data: [{ id: "42", login: "novaplays", display_name: "NovaPlays" }],
        });
      }
      if (url.includes("api.twitch.tv/helix/streams")) {
        return Response.json({ data: [] });
      }
      if (url.includes("api.twitch.tv/helix/videos")) {
        return Response.json({ data: [] });
      }
      if (url.includes("/applications/") && url.includes("/commands") && init?.method === "POST") {
        return Response.json({ id: "777888999000111222" });
      }
      return Response.json({ id: "msg-123" });
    });

    // Update config
    const cfgRes = await call(testEnv, `/api/guilds/${GUILD_ID}/config`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ streamDefaultChannelId: CHANNEL_ID }),
    });
    expect(cfgRes.status).toBe(200);

    // Add Twitch stream source
    const streamRes = await call(testEnv, `/api/guilds/${GUILD_ID}/streams`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        input: "https://www.twitch.tv/novaplays",
        notifyLive: true,
        notifyVideos: true,
      }),
    });
    expect(streamRes.status).toBe(201);

    // Stateless ticket panel deploy (0 D1 rows added)
    const panelRes = await call(testEnv, `/api/guilds/${GUILD_ID}/tickets/panels/deploy`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        channelId: CHANNEL_ID,
        title: "Support",
        description: "Click below",
        buttonLabel: "Open",
        color: 0x6366f1,
      }),
    });
    expect(panelRes.status).toBe(200);

    // Immediate embed send (0 D1 rows added)
    const sendRes = await call(testEnv, `/api/guilds/${GUILD_ID}/announcements/send`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        channelId: CHANNEL_ID,
        content: "Hello!",
        embed: { title: "Announcement", description: "Live now", color: 0x6366f1 },
      }),
    });
    expect(sendRes.status).toBe(200);

    // Schedule announcement
    const schedRes = await call(testEnv, `/api/guilds/${GUILD_ID}/announcements/scheduled`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        channelId: CHANNEL_ID,
        title: "Later Post",
        content: "",
        embed: { title: "Soon", color: 0x6366f1 },
        scheduledFor: Date.now() + 3600_000,
      }),
    });
    expect(schedRes.status).toBe(201);

    // Create + deploy role panel
    const rpRes = await call(testEnv, `/api/guilds/${GUILD_ID}/role-panels`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        channelId: CHANNEL_ID,
        title: "Pings",
        description: "Pick roles",
        color: 0x8b5cf6,
        roles: [{ roleId: ROLE_ID, label: "Streams", style: 1 }],
      }),
    });
    expect(rpRes.status).toBe(201);
    const { panel } = (await rpRes.json()) as { panel: { id: string } };
    const rpDeploy = await call(testEnv, `/api/guilds/${GUILD_ID}/role-panels/${panel.id}/deploy`, {
      method: "POST",
      headers,
    });
    expect(rpDeploy.status).toBe(200);

    // Create FAQ
    const faqRes = await call(testEnv, `/api/guilds/${GUILD_ID}/faqs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        question: "Schedule?",
        answer: "Fridays at 8 PM UTC.",
        category: "General",
      }),
    });
    expect(faqRes.status).toBe(201);

    // Create custom command -> synced to Discord guild commands API
    const cmdRes = await call(testEnv, `/api/guilds/${GUILD_ID}/custom-commands`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "rules",
        description: "Show rules",
        responseType: "text",
        responseContent: "Be kind!",
        ephemeral: false,
      }),
    });
    expect(cmdRes.status).toBe(201);
    const cmdJson = (await cmdRes.json()) as { command: { discordCommandId: string } };
    expect(cmdJson.command.discordCommandId).toBe("777888999000111222");

    // Overview reports exact D1 storage footprint with kvBindings: 0
    const ovRes = await call(testEnv, `/api/guilds/${GUILD_ID}/overview`, {
      headers: { Cookie: cookie },
    });
    expect(ovRes.status).toBe(200);
    const ov = (await ovRes.json()) as {
      storageFootprint: { totalRows: number; kvBindings: number };
    };
    expect(ov.storageFootprint.kvBindings).toBe(0);
    expect(ov.storageFootprint.totalRows).toBe(6); // config, stream, scheduled, rolePanel, faq, customCommand

    // Prune endpoint works cleanly
    const pruneRes = await call(testEnv, `/api/guilds/${GUILD_ID}/prune`, {
      method: "POST",
      headers,
    });
    expect(pruneRes.status).toBe(200);
  });
});
