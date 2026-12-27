import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/env";
import { encryptSessionPayload } from "../src/worker/lib/crypto";
import { SESSION_COOKIE_NAME } from "../src/worker/api/auth";
import { closeTicket, createTicket } from "../src/worker/db/tickets";
import { createModerationCase } from "../src/worker/db/moderation";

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

async function sessionCookieHeader(
  accessToken = "discord-user-access-token",
  userId = "555555555555555555",
  username = "matthew",
): Promise<string> {
  const token = await encryptSessionPayload(CLIENT_SECRET, {
    u: { id: userId, username, globalName: username, avatar: null },
    at: accessToken,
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

  it("reports missing channel permissions and role-hierarchy conflicts on /health", async () => {
    const testEnv = makeEnv();
    const cookie = await sessionCookieHeader();
    const headers = {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Requested-With": "fetch",
    };

    const HIGH_ROLE_ID = "777777777777777777";
    const BOT_ROLE_ID = "888888888888888888";
    const VIEW_SEND_EMBED = (
      (1n << 10n) |
      (1n << 11n) |
      (1n << 14n)
    ).toString();
    const MANAGE_ROLES = (1n << 28n).toString();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/users/@me/guilds")) {
        return Response.json([
          { id: GUILD_ID, name: "My Server", permissions: "32", owner: true },
        ]);
      }
      if (url.endsWith("/users/@me")) {
        return Response.json({ id: "900000000000000000", username: "Matthew's Bot" });
      }
      if (url.endsWith(`/guilds/${GUILD_ID}/channels`)) {
        return Response.json([
          {
            id: CHANNEL_ID,
            name: "transcripts",
            type: 0,
            permission_overwrites: [], // lacks ATTACH_FILES (bit 15)
          },
        ]);
      }
      if (url.endsWith(`/guilds/${GUILD_ID}/roles`)) {
        return Response.json([
          { id: GUILD_ID, name: "@everyone", color: 0, position: 0, permissions: "0" },
          {
            id: BOT_ROLE_ID,
            name: "Matthew's Bot",
            color: 0,
            position: 5,
            permissions: (BigInt(VIEW_SEND_EMBED) | BigInt(MANAGE_ROLES)).toString(),
          },
          { id: HIGH_ROLE_ID, name: "VIP", color: 0, position: 10, permissions: "0" },
        ]);
      }
      if (url.endsWith(`/guilds/${GUILD_ID}/members/900000000000000000`)) {
        return Response.json({ roles: [BOT_ROLE_ID] });
      }
      return Response.json({ id: "ok" });
    });

    await call(testEnv, `/api/guilds/${GUILD_ID}/config`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ ticketLogChannelId: CHANNEL_ID }),
    });
    await call(testEnv, `/api/guilds/${GUILD_ID}/role-panels`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        channelId: CHANNEL_ID,
        title: "VIP Panel",
        description: "Pick VIP",
        color: 0x6366f1,
        roles: [{ roleId: HIGH_ROLE_ID, label: "VIP", style: 1 }],
      }),
    });

    const healthRes = await call(testEnv, `/api/guilds/${GUILD_ID}/health`, {
      headers: { Cookie: cookie },
    });
    expect(healthRes.status).toBe(200);
    const body = (await healthRes.json()) as {
      checks: Array<{ id: string; status: string; detail: string }>;
    };

    const transcriptCheck = body.checks.find((c) => c.id === "ticket-logs");
    expect(transcriptCheck?.status).toBe("error");
    expect(transcriptCheck?.detail).toContain("Attach Files");

    const roleCheck = body.checks.find((c) => c.id === "role-panels");
    expect(roleCheck?.status).toBe("error");
    expect(roleCheck?.detail).toContain("@VIP");
  });

  it("supports JSON backup export/import round-trip and multi-button ticket panel deployment", async () => {
    const testEnv = makeEnv();
    const cookie = await sessionCookieHeader("backup-export-import-token");
    const headers = {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Requested-With": "fetch",
    };

    const SRC_GUILD_ID = "666666666666666666";
    const DST_GUILD_ID = "999999999999999998";

    let capturedPanelBody: { components?: Array<{ components?: Array<{ custom_id?: string; label?: string }> }> } | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/users/@me/guilds")) {
        return Response.json([
          { id: SRC_GUILD_ID, name: "Source", permissions: "32", owner: true },
          { id: DST_GUILD_ID, name: "Target", permissions: "32", owner: true },
        ]);
      }
      if (init?.method === "POST" && url.endsWith(`/channels/${CHANNEL_ID}/messages`)) {
        capturedPanelBody = JSON.parse(String(init.body));
        return Response.json({ id: "panel-msg-1" });
      }
      if (url.includes("/applications/") && url.includes("/commands") && init?.method === "POST") {
        return Response.json({ id: "cmd-id-1" });
      }
      return Response.json({ id: "ok" });
    });

    // Multi-button stateless ticket panel (3 category buttons)
    const deployRes = await call(testEnv, `/api/guilds/${SRC_GUILD_ID}/tickets/panels/deploy`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        channelId: CHANNEL_ID,
        title: "Support Hub",
        description: "Choose a topic",
        color: 0x6366f1,
        buttons: [
          { label: "General", category: "general", emoji: "💬", style: 1 },
          { label: "Collab", category: "collab", emoji: "🤝", style: 3 },
          { label: "Appeal", category: "appeal", emoji: "⚖️", style: 4 },
        ],
      }),
    });
    expect(deployRes.status).toBe(200);
    const buttons = capturedPanelBody!.components?.[0]?.components ?? [];
    expect(buttons).toHaveLength(3);
    expect(buttons.map((b) => b.custom_id)).toEqual([
      "ticket:open:general",
      "ticket:open:collab",
      "ticket:open:appeal",
    ]);

    // Seed guild data for export
    await call(testEnv, `/api/guilds/${SRC_GUILD_ID}/config`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        modDmEnabled: true,
        modAppealUrl: "https://example.com/appeal",
        modules: { polls: false },
      }),
    });
    await call(testEnv, `/api/guilds/${SRC_GUILD_ID}/faqs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        question: "How to appeal?",
        answer: "Click Appeal in #support.",
        category: "Moderation",
      }),
    });
    await call(testEnv, `/api/guilds/${SRC_GUILD_ID}/role-panels`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        channelId: CHANNEL_ID,
        title: "Alerts",
        description: "Pick pings",
        color: 0x8b5cf6,
        roles: [{ roleId: ROLE_ID, label: "Streams", style: 1 }],
      }),
    });
    await call(testEnv, `/api/guilds/${SRC_GUILD_ID}/custom-commands`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "hi",
        description: "Say hi",
        responseType: "text",
        responseContent: "Hey {user}!",
        ephemeral: false,
      }),
    });

    // Export from source guild
    const exportRes = await call(testEnv, `/api/guilds/${SRC_GUILD_ID}/export`, {
      headers: { Cookie: cookie },
    });
    expect(exportRes.status).toBe(200);
    const backup = (await exportRes.json()) as {
      version: number;
      config: { modDmEnabled: boolean; modAppealUrl: string; modules: { polls: boolean } };
      faqs: unknown[];
      rolePanels: unknown[];
      customCommands: unknown[];
    };
    expect(backup.version).toBe(2);
    expect(backup.config.modDmEnabled).toBe(true);
    expect(backup.config.modAppealUrl).toBe("https://example.com/appeal");
    expect(backup.config.modules.polls).toBe(false);
    expect(backup.faqs).toHaveLength(1);
    expect(backup.rolePanels).toHaveLength(1);
    expect(backup.customCommands).toHaveLength(1);

    // Import into target guild
    const importRes = await call(testEnv, `/api/guilds/${DST_GUILD_ID}/import`, {
      method: "POST",
      headers,
      body: JSON.stringify(backup),
    });
    expect(importRes.status).toBe(200);
    const importJson = (await importRes.json()) as {
      ok: boolean;
      imported: { config: boolean; faqs: number; rolePanels: number; customCommands: number };
    };
    expect(importJson).toEqual({
      ok: true,
      imported: { config: true, faqs: 1, rolePanels: 1, customCommands: 1 },
    });

    const targetOv = await call(testEnv, `/api/guilds/${DST_GUILD_ID}/overview`, {
      headers: { Cookie: cookie },
    });
    const targetData = (await targetOv.json()) as {
      config: { modDmEnabled: boolean; modAppealUrl: string; modules: { polls: boolean } };
      stats: { faqs: number; rolePanels: number; customCommands: number };
    };
    expect(targetData.config.modDmEnabled).toBe(true);
    expect(targetData.config.modAppealUrl).toBe("https://example.com/appeal");
    expect(targetData.config.modules.polls).toBe(false);
    expect(targetData.stats).toMatchObject({ faqs: 1, rolePanels: 1, customCommands: 1 });
  });

  it("rejects deleting open tickets via API and deletes closed ticket channel + D1 row", async () => {
    const testEnv = makeEnv();
    const cookie = await sessionCookieHeader("ticket-delete-token");
    const headers = {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Requested-With": "fetch",
    };

    const deletedChannels: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/users/@me/guilds")) {
        return Response.json([
          { id: GUILD_ID, name: "My Server", permissions: "32", owner: true },
        ]);
      }
      if (init?.method === "DELETE" && url.includes("/channels/")) {
        const match = /\/channels\/(\d+)/.exec(url);
        if (match) deletedChannels.push(match[1]);
        return new Response(null, { status: 204 });
      }
      return Response.json({ id: "ok" });
    });

    const ticket = await createTicket(testEnv.DB, {
      guildId: GUILD_ID,
      channelId: "700000000000000031",
      openerId: "555555555555555555",
      openerTag: "matthew",
      subject: "API Delete Test",
    });

    // Open ticket rejected with 400
    const openDel = await call(testEnv, `/api/guilds/${GUILD_ID}/tickets/${ticket.id}`, {
      method: "DELETE",
      headers,
    });
    expect(openDel.status).toBe(400);
    expect(deletedChannels).toHaveLength(0);

    // Closed ticket deletes Discord channel + D1 row
    await closeTicket(testEnv.DB, GUILD_ID, ticket.id);
    const closedDel = await call(testEnv, `/api/guilds/${GUILD_ID}/tickets/${ticket.id}`, {
      method: "DELETE",
      headers,
    });
    expect(closedDel.status).toBe(200);
    expect(await closedDel.json()).toEqual({ ok: true });
    expect(deletedChannels).toEqual(["700000000000000031"]);
    expect(
      await testEnv.DB.prepare("SELECT id FROM tickets WHERE id = ?").bind(ticket.id).first(),
    ).toBeNull();
  });

  it("secures /api/companion sync/heartbeat with Bearer secret, ETag 304, and dashboard controls", async () => {
    const baseEnv = makeEnv();
    const syncSecret = "companion-sync-secret-for-tests";
    const envWithSecret: AppEnv = {
      ...baseEnv,
      COMPANION_SYNC_SECRET: syncSecret,
    };

    // Without secret configured -> 503
    const unconfRes = await call(baseEnv, "/api/companion/sync", {
      headers: { Authorization: `Bearer ${syncSecret}` },
    });
    expect(unconfRes.status).toBe(503);

    // Wrong bearer token -> 401
    const unauthRes = await call(envWithSecret, "/api/companion/sync", {
      headers: { Authorization: "Bearer wrong-token" },
    });
    expect(unauthRes.status).toBe(401);

    const cookie = await sessionCookieHeader("companion-dashboard-token");
    const adminHeaders = {
      Cookie: cookie,
      "Content-Type": "application/json",
      "X-Requested-With": "fetch",
    };

    let postedWelcomePayload: {
      content?: string;
      embeds?: Array<{ title?: string; description?: string; footer?: { text?: string } }>;
      allowed_mentions?: { parse: string[] };
    } | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/users/@me/guilds")) {
        return Response.json([
          { id: GUILD_ID, name: "My Server", permissions: "32", owner: true },
        ]);
      }
      if (url.includes(`/guilds/${GUILD_ID}?with_counts=true`)) {
        return Response.json({
          id: GUILD_ID,
          name: "Creator Lounge",
          approximate_member_count: 148,
        });
      }
      if (url.endsWith(`/channels/${CHANNEL_ID}/messages`) && init?.method === "POST") {
        postedWelcomePayload = JSON.parse(String(init.body));
        return Response.json({ id: "welcome-preview-1" });
      }
      return Response.json({ id: "ok" });
    });

    // Update guild companion welcome + automod + tempVoice config
    const cfgRes = await call(envWithSecret, `/api/guilds/${GUILD_ID}/config`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({
        companion: {
          welcome: {
            enabled: true,
            channelId: CHANNEL_ID,
            message: "Welcome {user} ({username}) to {server} #{memberCount}!",
            useEmbed: true,
            embedColor: 0x6366f1,
            autoRoleIds: [ROLE_ID],
            goodbyeEnabled: false,
            goodbyeChannelId: null,
            goodbyeMessage: "Bye {username}",
          },
          automod: {
            enabled: true,
            antiSpamEnabled: true,
            spamMaxMessages: 6,
            spamIntervalSeconds: 5,
            spamTimeoutSeconds: 120,
            blockInvites: true,
            blockLinks: true,
            allowedDomains: ["youtube.com", "twitch.tv"],
            exemptRoleIds: [],
            exemptChannelIds: [],
            logViolations: true,
          },
          tempVoice: {
            enabled: true,
            lobbyChannelId: CHANNEL_ID,
            categoryId: null,
            nameTemplate: "🔊 {username}'s VC",
            defaultUserLimit: 4,
          },
        },
      }),
    });
    expect(cfgRes.status).toBe(200);

    // Test Welcome returns 400 when no channel is selected
    const badTestRes = await call(envWithSecret, `/api/guilds/${GUILD_ID}/companion/test-welcome`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        welcome: {
          enabled: true,
          channelId: null,
          message: "Hi {user}!",
          useEmbed: true,
          embedColor: 0x6366f1,
          autoRoleIds: [],
          goodbyeEnabled: false,
          goodbyeChannelId: null,
          goodbyeMessage: "Bye {username}",
        },
      }),
    });
    expect(badTestRes.status).toBe(400);

    // Test Welcome returns 200 and posts formatted [Test Preview] without pinging
    const okTestRes = await call(envWithSecret, `/api/guilds/${GUILD_ID}/companion/test-welcome`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({}),
    });
    expect(okTestRes.status).toBe(200);
    expect(await okTestRes.json()).toEqual({ ok: true, channelId: CHANNEL_ID });
    expect(postedWelcomePayload?.content).toContain("[Test Preview]");
    expect(postedWelcomePayload?.allowed_mentions).toEqual({ parse: [] });
    expect(postedWelcomePayload?.embeds?.[0]?.title).toBe("Welcome to Creator Lounge!");
    expect(postedWelcomePayload?.embeds?.[0]?.description).toContain("Creator Lounge #148!");

    // Update global presence via dashboard endpoint
    const presRes = await call(envWithSecret, `/api/guilds/${GUILD_ID}/companion/presence`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({
        status: "dnd",
        activityType: "playing",
        activityText: "with Oracle Free",
      }),
    });
    expect(presRes.status).toBe(200);

    // Initial sync returns 200 + weak W/"..." ETag + updated presence/guild config
    const sync1 = await call(envWithSecret, "/api/companion/sync", {
      headers: { Authorization: `Bearer ${syncSecret}` },
    });
    expect(sync1.status).toBe(200);
    const etag = sync1.headers.get("etag");
    expect(etag).toMatch(/^W\/"[a-f0-9]+"$/);
    const syncBody = (await sync1.json()) as {
      presence: { status: string; activityType: string; activityText: string };
      guilds: Record<
        string,
        {
          companion: {
            welcome: { autoRoleIds: string[] };
            automod: { spamMaxMessages: number };
            tempVoice: { enabled: boolean; lobbyChannelId: string | null; defaultUserLimit: number };
          };
        }
      >;
    };
    expect(syncBody.presence).toEqual({
      status: "dnd",
      activityType: "playing",
      activityText: "with Oracle Free",
    });
    expect(syncBody.guilds[GUILD_ID].companion.welcome.autoRoleIds).toEqual([ROLE_ID]);
    expect(syncBody.guilds[GUILD_ID].companion.automod.spamMaxMessages).toBe(6);
    expect(syncBody.guilds[GUILD_ID].companion.tempVoice).toMatchObject({
      enabled: true,
      lobbyChannelId: CHANNEL_ID,
      defaultUserLimit: 4,
    });

    // Matching weak ETag returns 304 Not Modified
    const sync304Weak = await call(envWithSecret, "/api/companion/sync", {
      headers: {
        Authorization: `Bearer ${syncSecret}`,
        "If-None-Match": etag!,
      },
    });
    expect(sync304Weak.status).toBe(304);

    // Matching strong ETag (without W/) also returns 304 Not Modified
    const strongEtag = etag!.replace(/^W\//i, "");
    const sync304Strong = await call(envWithSecret, "/api/companion/sync", {
      headers: {
        Authorization: `Bearer ${syncSecret}`,
        "If-None-Match": strongEtag,
      },
    });
    expect(sync304Strong.status).toBe(304);

    // Heartbeat persists and surfaces in GET /api/guilds/:guildId/companion
    const hbRes = await call(envWithSecret, "/api/companion/heartbeat", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${syncSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        hostname: "oci-arm-1",
        arch: "arm64",
        guildsCount: 2,
        pingMs: 38,
        uptimeSec: 1200,
        memoryMb: 92.4,
        version: "1.0.0",
      }),
    });
    expect(hbRes.status).toBe(200);

    const statusRes = await call(envWithSecret, `/api/guilds/${GUILD_ID}/companion`, {
      headers: { Cookie: cookie },
    });
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      syncConfigured: boolean;
      status: { hostname: string; arch: string; memoryMb: number } | null;
      presence: { status: string };
    };
    expect(statusJson.syncConfigured).toBe(true);
    expect(statusJson.status?.hostname).toBe("oci-arm-1");
    expect(statusJson.status?.arch).toBe("arm64");
    expect(statusJson.status?.memoryMb).toBe(92.4);
    expect(statusJson.presence.status).toBe("dnd");
  });

  it("handles public Appeal Form config, OAuth next redirect, eligibility/cooldown checks, and Discord submission", async () => {
    const syncSecret = "appeal-sync-secret-for-tests";
    const testEnv: AppEnv = {
      ...makeEnv(),
      COMPANION_SYNC_SECRET: syncSecret,
    };
    const appealGuildId = "121212121212121212";
    const reviewChannelId = "343434343434343434";
    const bannedUserId = "676767676767676767";
    const cleanUserId = "787878787878787878";

    // 1. OAuth login ?next=... only allows /appeal/:guildId
    const encodedAppealPath = encodeURIComponent(`/appeal/${appealGuildId}`);
    const safeLogin = await call(testEnv, `/api/auth/login?next=/appeal/${appealGuildId}`);
    expect(safeLogin.status).toBe(302);
    expect(safeLogin.headers.get("set-cookie") ?? "").toContain(`discordbot_oauth_next=${encodedAppealPath}`);

    for (const badNext of ["https://evil.com", "//evil.com", "/guilds"]) {
      const badLogin = await call(testEnv, `/api/auth/login?next=${encodeURIComponent(badNext)}`);
      expect(badLogin.status).toBe(302);
      const setCookie = badLogin.headers.get("set-cookie") ?? "";
      expect(setCookie).not.toContain(`discordbot_oauth_next=${badNext}`);
      expect(setCookie).not.toContain(`discordbot_oauth_next=${encodeURIComponent(badNext)}`);
    }

    const adminCookie = await sessionCookieHeader("appeal-admin-tok", "555555555555555555", "matthew");
    const bannedCookie = await sessionCookieHeader("appeal-banned-tok", bannedUserId, "banneduser");
    const cleanCookie = await sessionCookieHeader("appeal-clean-tok", cleanUserId, "cleanuser");

    let postedAppealPayload: {
      embeds?: Array<{ title?: string; fields?: Array<{ name: string; value: string }> }>;
      components?: Array<{ components?: Array<{ custom_id?: string; label?: string }> }>;
    } | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/oauth2/token")) {
        return Response.json({
          access_token: "cb-tok",
          expires_in: 3600,
          token_type: "Bearer",
        });
      }
      if (url.endsWith("/users/@me")) {
        return Response.json({ id: bannedUserId, username: "banneduser" });
      }
      if (url.includes("/users/@me/guilds")) {
        return Response.json([
          { id: appealGuildId, name: "Appeal Lounge", permissions: "32", owner: true },
        ]);
      }
      if (url.includes(`/guilds/${appealGuildId}?with_counts=true`)) {
        return Response.json({
          id: appealGuildId,
          name: "Appeal Lounge",
          icon: null,
          approximate_member_count: 50,
        });
      }
      if (url.endsWith(`/guilds/${appealGuildId}/bans/${bannedUserId}`)) {
        return Response.json({
          reason: "Spamming links",
          user: { id: bannedUserId, username: "banneduser" },
        });
      }
      if (url.endsWith(`/guilds/${appealGuildId}/bans/${cleanUserId}`)) {
        return Response.json({ message: "Unknown Ban" }, { status: 404 });
      }
      if (url.endsWith(`/guilds/${appealGuildId}/members/${cleanUserId}`)) {
        return Response.json({ roles: [], communication_disabled_until: null });
      }
      if (url.endsWith(`/channels/${reviewChannelId}/messages`) && init?.method === "POST") {
        postedAppealPayload = JSON.parse(String(init.body));
        return Response.json({ id: "appeal-msg-1" });
      }
      return Response.json({ id: "ok" });
    });

    const cbRes = await call(testEnv, "/api/auth/callback?code=abc&state=st1", {
      headers: {
        Cookie: `discordbot_oauth_state=st1; discordbot_oauth_next=${encodedAppealPath}`,
      },
    });
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.get("location")).toBe(`/appeal/${appealGuildId}`);

    // Seed a moderation case for bannedUserId (verify moderator info is NOT exposed publicly)
    await createModerationCase(testEnv.DB, {
      guildId: appealGuildId,
      action: "ban",
      targetId: bannedUserId,
      targetTag: "banneduser",
      moderatorId: "999999999999999991",
      moderatorTag: "secretmod",
      reason: "Spamming links",
    });

    // 2. Save appeals config via guild config PATCH
    const cfgRes = await call(testEnv, `/api/guilds/${appealGuildId}/config`, {
      method: "PATCH",
      headers: {
        Cookie: adminCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "fetch",
      },
      body: JSON.stringify({
        appeals: {
          enabled: true,
          channelId: reviewChannelId,
          requireBan: true,
          cooldownHours: 12,
          introText: "Explain your appeal below.",
          questions: [
            { label: "Why were you banned?", required: true },
            { label: "Why should we unban you?", required: true },
          ],
        },
      }),
    });
    expect(cfgRes.status).toBe(200);

    // Export includes appeals; /api/companion/sync MUST NOT leak appeals
    const exportRes = await call(testEnv, `/api/guilds/${appealGuildId}/export`, {
      headers: { Cookie: adminCookie },
    });
    expect(exportRes.status).toBe(200);
    const exportJson = (await exportRes.json()) as {
      config: { appeals?: { enabled: boolean; channelId: string } };
    };
    expect(exportJson.config.appeals?.enabled).toBe(true);
    expect(exportJson.config.appeals?.channelId).toBe(reviewChannelId);

    const syncRes = await call(testEnv, "/api/companion/sync", {
      headers: { Authorization: `Bearer ${syncSecret}` },
    });
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as {
      guilds: Record<string, { companion: Record<string, unknown> }>;
    };
    expect("appeals" in syncJson.guilds[appealGuildId].companion).toBe(false);

    // 3. Public GET unauthenticated -> returns enabled + questions, never leaks channelId
    const pubRes = await call(testEnv, `/api/appeals/${appealGuildId}`);
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as Record<string, unknown>;
    expect(pubJson.enabled).toBe(true);
    expect(pubJson.authenticated).toBe(false);
    expect("channelId" in pubJson).toBe(false);
    expect(JSON.stringify(pubJson)).not.toContain(reviewChannelId);

    // 4. Non-banned user sees canSubmit: false and gets 403 on POST
    const cleanGet = await call(testEnv, `/api/appeals/${appealGuildId}`, {
      headers: { Cookie: cleanCookie },
    });
    expect(cleanGet.status).toBe(200);
    const cleanJson = (await cleanGet.json()) as {
      eligibility: { isBanned: boolean; canSubmit: boolean };
    };
    expect(cleanJson.eligibility.isBanned).toBe(false);
    expect(cleanJson.eligibility.canSubmit).toBe(false);

    const cleanPost = await call(testEnv, `/api/appeals/${appealGuildId}`, {
      method: "POST",
      headers: {
        Cookie: cleanCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "fetch",
      },
      body: JSON.stringify({
        appealType: "ban",
        answers: ["I was not banned honestly", "Just testing the form submission"],
      }),
    });
    expect(cleanPost.status).toBe(403);

    // 5. Banned user sees live ban reason + recent case WITHOUT moderator tag/id
    const bannedGet = await call(testEnv, `/api/appeals/${appealGuildId}`, {
      headers: { Cookie: bannedCookie },
    });
    expect(bannedGet.status).toBe(200);
    const bannedRaw = await bannedGet.text();
    expect(bannedRaw).not.toContain("secretmod");
    expect(bannedRaw).not.toContain("999999999999999991");
    const bannedJson = JSON.parse(bannedRaw) as {
      eligibility: {
        isBanned: boolean;
        banReason: string | null;
        canSubmit: boolean;
        recentCases: Array<{ action: string }>;
      };
    };
    expect(bannedJson.eligibility.isBanned).toBe(true);
    expect(bannedJson.eligibility.banReason).toBe("Spamming links");
    expect(bannedJson.eligibility.canSubmit).toBe(true);
    expect(bannedJson.eligibility.recentCases[0]?.action).toBe("ban");

    // 6. Missing required answer -> 400
    const badPost = await call(testEnv, `/api/appeals/${appealGuildId}`, {
      method: "POST",
      headers: {
        Cookie: bannedCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "fetch",
      },
      body: JSON.stringify({
        appealType: "ban",
        answers: ["Short", ""],
      }),
    });
    expect(badPost.status).toBe(400);

    // 7. Valid submission -> 201, posts embed + stateless Approve & Unban / Approve Only / Deny buttons
    const okPost = await call(testEnv, `/api/appeals/${appealGuildId}`, {
      method: "POST",
      headers: {
        Cookie: bannedCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "fetch",
      },
      body: JSON.stringify({
        appealType: "ban",
        answers: [
          "My account got compromised and posted spam links.",
          "I enabled 2FA and changed my password.",
        ],
      }),
    });
    expect(okPost.status).toBe(201);
    const okBody = (await okPost.json()) as {
      ok: boolean;
      appealId: string;
      cooldownUntil: number;
    };
    expect(okBody.ok).toBe(true);
    expect(okBody.appealId).toMatch(/^[A-F0-9]{8}$/);
    expect(okBody.cooldownUntil).toBeGreaterThan(Date.now());
    const submittedButtons =
      (postedAppealPayload as {
        components?: Array<{ components?: Array<{ custom_id?: string; label?: string }> }>;
      } | null)?.components?.[0]?.components ?? [];
    expect(submittedButtons.map((b) => b.custom_id)).toEqual([
      `appeal:act:unban:${bannedUserId}:${okBody.appealId}`,
      `appeal:act:approve:${bannedUserId}:${okBody.appealId}`,
      `appeal:act:deny:${bannedUserId}:${okBody.appealId}`,
    ]);

    // 8. Immediate duplicate submission blocked by Edge Cache cooldown -> 429
    const dupPost = await call(testEnv, `/api/appeals/${appealGuildId}`, {
      method: "POST",
      headers: {
        Cookie: bannedCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "fetch",
      },
      body: JSON.stringify({
        appealType: "ban",
        answers: [
          "Trying again immediately after submitting.",
          "Should be blocked by cooldown cache.",
        ],
      }),
    });
    expect(dupPost.status).toBe(429);
  });
});
