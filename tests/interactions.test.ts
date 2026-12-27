import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/env";
import { upsertGuildConfig } from "../src/worker/db/guilds";
import { createFaq } from "../src/worker/db/faqs";
import { createRolePanel } from "../src/worker/db/role-panels";
import { createCustomCommand } from "../src/worker/db/custom-commands";
import { createStreamSource } from "../src/worker/db/streams";
import { closeTicket, createTicket } from "../src/worker/db/tickets";

const GUILD_ID = "111111111111111111";
const CHANNEL_ID = "222222222222222222";
const LOG_CHANNEL_ID = "333333333333333333";
const CATEGORY_ID = "444444444444444444";
const USER_ID = "555555555555555555";
const TARGET_ID = "666666666666666666";
const ROLE_ALLOWED_ID = "777777777777777777";
const ROLE_FORBIDDEN_ID = "888888888888888888";

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function generateEd25519Keypair() {
  const pair = (await crypto.subtle.generateKey(
    { name: "Ed25519" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const rawPub = await crypto.subtle.exportKey("raw", pair.publicKey);
  return {
    privateKey: pair.privateKey,
    publicKeyHex: toHex(rawPub as ArrayBuffer),
  };
}

async function signedPost(
  path: string,
  payload: Record<string, unknown>,
  privateKey: CryptoKey,
  overrideSig?: string,
): Promise<Request> {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sigBuf = await crypto.subtle.sign(
    { name: "Ed25519" },
    privateKey,
    new TextEncoder().encode(timestamp + body),
  );
  return new Request(`https://bot.example${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-signature-ed25519": overrideSig ?? toHex(sigBuf),
      "x-signature-timestamp": timestamp,
    },
    body,
  });
}

function makeEnv(publicKeyHex: string): AppEnv {
  return {
    ...env,
    DISCORD_PUBLIC_KEY: publicKeyHex,
    DISCORD_BOT_TOKEN: "test-bot-token",
    DISCORD_CLIENT_ID: "999999999999999999",
    DISCORD_CLIENT_SECRET: "test-client-secret",
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Discord Interactions Router", () => {
  it("rejects invalid Ed25519 signatures with 401 and accepts PING on / and /api/interactions", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);

    const badCtx = createExecutionContext();
    const badRes = await worker.fetch(
      await signedPost("/", { type: 1 }, privateKey, "00".repeat(64)),
      testEnv,
      badCtx,
    );
    await waitOnExecutionContext(badCtx);
    expect(badRes.status).toBe(401);

    for (const path of ["/", "/api/interactions"]) {
      const ctx = createExecutionContext();
      const res = await worker.fetch(
        await signedPost(path, { type: 1 }, privateKey),
        testEnv,
        ctx,
      );
      await waitOnExecutionContext(ctx);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ type: 1 });
    }
  });

  it("serves /ping, /help, /faq autocomplete, and custom guild commands", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);

    await createFaq(testEnv.DB, {
      guildId: GUILD_ID,
      question: "How do stream alerts work?",
      answer: "Alerts poll every 5 minutes.",
      category: "Streams",
    });

    await createCustomCommand(testEnv.DB, {
      guildId: GUILD_ID,
      name: "socials",
      description: "Server socials",
      responseType: "text",
      responseContent: "Follow us everywhere!",
      embed: null,
      ephemeral: true,
      discordCommandId: "123123123123123123",
    });

    // /ping (public-safe: Response Time + Server Status only, no internal infra names)
    const pingCtx = createExecutionContext();
    const pingRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { type: 1, name: "ping" },
        },
        privateKey,
      ),
      testEnv,
      pingCtx,
    );
    await waitOnExecutionContext(pingCtx);
    const pingJson = (await pingRes.json()) as {
      type: number;
      data: { embeds: Array<{ title: string; fields: Array<{ name: string; value: string }> }> };
    };
    expect(pingJson.type).toBe(4);
    expect(pingJson.data.embeds[0].title).toBe("Pong!");
    expect(pingJson.data.embeds[0].fields.map((f) => f.name)).toEqual([
      "Response Time",
      "Server Status",
    ]);
    expect(pingJson.data.embeds[0].fields[0].value).toMatch(/^\d+ ms$/);
    expect(pingJson.data.embeds[0].fields[1].value).toContain("Online");
    const pingRaw = JSON.stringify(pingJson);
    expect(pingRaw).not.toContain("Cloudflare");
    expect(pingRaw).not.toContain("D1");
    expect(pingRaw).not.toContain("KV");

    // /help for regular member hides mod/stream commands and Dashboard button
    const helpMemberCtx = createExecutionContext();
    const helpMemberRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { type: 1, name: "help" },
        },
        privateKey,
      ),
      testEnv,
      helpMemberCtx,
    );
    await waitOnExecutionContext(helpMemberCtx);
    const helpMemberJson = (await helpMemberRes.json()) as {
      data: {
        embeds: Array<{ fields: Array<{ value: string }> }>;
        components?: Array<{ components: Array<{ url: string }> }>;
      };
    };
    expect(helpMemberJson.data.components).toBeUndefined();
    const memberValues = helpMemberJson.data.embeds[0].fields.map((f) => f.value).join("\n");
    expect(memberValues).toContain("/socials");
    expect(memberValues).not.toContain("/mod");
    expect(memberValues).not.toContain("/stream");

    // /help for manager includes Dashboard button, /stream, /mod, and Temp Voice lobby when enabled
    await upsertGuildConfig(testEnv.DB, GUILD_ID, {
      companion: {
        welcome: {
          enabled: false,
          channelId: null,
          message: "Welcome {user}!",
          useEmbed: true,
          embedColor: 0x6366f1,
          autoRoleIds: [],
          goodbyeEnabled: false,
          goodbyeChannelId: null,
          goodbyeMessage: "Goodbye {username}.",
        },
        automod: {
          enabled: false,
          antiSpamEnabled: true,
          spamMaxMessages: 5,
          spamIntervalSeconds: 6,
          spamTimeoutSeconds: 300,
          blockInvites: true,
          blockLinks: false,
          allowedDomains: [],
          exemptRoleIds: [],
          exemptChannelIds: [],
          logViolations: true,
        },
        tempVoice: {
          enabled: true,
          lobbyChannelId: "700000000000000099",
          categoryId: CATEGORY_ID,
          nameTemplate: "🔊 {username}'s VC",
          defaultUserLimit: 0,
        },
      },
    });
    const helpMgrCtx = createExecutionContext();
    const helpMgrRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "admin" }, permissions: "32", roles: [] },
          data: { type: 1, name: "help" },
        },
        privateKey,
      ),
      testEnv,
      helpMgrCtx,
    );
    await waitOnExecutionContext(helpMgrCtx);
    const helpMgrJson = (await helpMgrRes.json()) as {
      data: {
        embeds: Array<{ fields: Array<{ value: string }> }>;
        components: Array<{ components: Array<{ url: string }> }>;
      };
    };
    expect(helpMgrJson.data.components[0].components[0].url).toBe("https://bot.example");
    const mgrValues = helpMgrJson.data.embeds[0].fields.map((f) => f.value).join("\n");
    expect(mgrValues).toContain("/socials");
    expect(mgrValues).toContain("/stream");
    expect(mgrValues).toContain("/mod");
    expect(mgrValues).toContain("<#700000000000000099>");

    // /faq autocomplete
    const faqAcCtx = createExecutionContext();
    const faqAcRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 4,
          guild_id: GUILD_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { name: "faq", options: [{ name: "query", type: 3, value: "stream", focused: true }] },
        },
        privateKey,
      ),
      testEnv,
      faqAcCtx,
    );
    await waitOnExecutionContext(faqAcCtx);
    const faqAcJson = (await faqAcRes.json()) as { type: number; data: { choices: Array<{ value: string }> } };
    expect(faqAcJson.type).toBe(8);
    expect(faqAcJson.data.choices.length).toBeGreaterThan(0);

    // /socials custom command
    const customCtx = createExecutionContext();
    const customRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { type: 1, name: "socials" },
        },
        privateKey,
      ),
      testEnv,
      customCtx,
    );
    await waitOnExecutionContext(customCtx);
    const customJson = (await customRes.json()) as { data: { content: string; flags: number } };
    expect(customJson.data.content).toBe("Follow us everywhere!");
    expect(customJson.data.flags).toBe(64);
  });

  it("handles stateless ticket panel -> modal -> open -> close uploading .md transcript to Discord (zero transcript in D1)", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);
    await upsertGuildConfig(testEnv.DB, GUILD_ID, {
      ticketCategoryId: CATEGORY_ID,
      ticketLogChannelId: LOG_CHANNEL_ID,
    });

    let capturedTranscriptFilename = "";
    let capturedTranscriptContent = "";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/users/@me")) {
        return Response.json({ id: "900000000000000000", username: "Matthew's Bot" });
      }
      if (url.endsWith(`/channels/${CATEGORY_ID}`)) {
        return Response.json({ id: CATEGORY_ID, type: 4, guild_id: GUILD_ID, permission_overwrites: [] });
      }
      if (url.endsWith(`/guilds/${GUILD_ID}/channels`) && init?.method === "POST") {
        return Response.json({ id: "700000000000000001", type: 0 });
      }
      if (url.includes("/channels/700000000000000001/messages") && (!init?.method || init.method === "GET")) {
        return Response.json([
          {
            id: "1",
            channel_id: "700000000000000001",
            content: "Hello I need help!",
            timestamp: new Date().toISOString(),
            author: { id: USER_ID, username: "alice" },
          },
        ]);
      }
      if (url.endsWith(`/channels/${LOG_CHANNEL_ID}/messages`) && init?.method === "POST") {
        const body = init.body;
        if (body instanceof FormData) {
          const file = body.get("files[0]") as File | null;
          if (file) {
            capturedTranscriptFilename = file.name;
            capturedTranscriptContent = await file.text();
          }
        }
        return Response.json({ id: "msg-transcript" });
      }
      return Response.json({ id: "ok" });
    });

    // 1. Click stateless ticket:open button -> returns modal
    const btnCtx = createExecutionContext();
    const btnRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: "ticket:open" },
        },
        privateKey,
      ),
      testEnv,
      btnCtx,
    );
    await waitOnExecutionContext(btnCtx);
    const modalJson = (await btnRes.json()) as { type: number; data: { custom_id: string } };
    expect(modalJson.type).toBe(9);
    expect(modalJson.data.custom_id).toBe("ticket:modal:general");

    // 2. Submit modal -> creates ticket channel + D1 row
    const subCtx = createExecutionContext();
    const subRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 5,
          application_id: "999999999999999999",
          token: "tok",
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: {
            custom_id: "ticket:modal",
            components: [
              { type: 1, components: [{ type: 4, custom_id: "subject", value: "Billing Help" }] },
              { type: 1, components: [{ type: 4, custom_id: "details", value: "Need invoice copy" }] },
            ],
          },
        },
        privateKey,
      ),
      testEnv,
      subCtx,
    );
    await waitOnExecutionContext(subCtx);
    expect(subRes.status).toBe(200);
    expect(((await subRes.json()) as { type: number }).type).toBe(5);

    const row = await testEnv.DB.prepare("SELECT * FROM tickets WHERE opener_id = ?")
      .bind(USER_ID)
      .first<{ id: string; status: string }>();
    expect(row?.status).toBe("open");
    expect("transcript" in (row ?? {})).toBe(false);

    // 3. Close ticket via button -> uploads .md transcript to Discord
    const closeCtx = createExecutionContext();
    const closeRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          application_id: "999999999999999999",
          token: "tok2",
          guild_id: GUILD_ID,
          channel_id: "700000000000000001",
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `ticket:close:${row!.id}` },
        },
        privateKey,
      ),
      testEnv,
      closeCtx,
    );
    await waitOnExecutionContext(closeCtx);
    expect(closeRes.status).toBe(200);
    expect(capturedTranscriptFilename).toMatch(/^ticket-billing-help-.*\.md$/);
    expect(capturedTranscriptContent).toContain("Hello I need help!");

    const closed = await testEnv.DB.prepare("SELECT status, closed_at FROM tickets WHERE id = ?")
      .bind(row!.id)
      .first<{ status: string; closed_at: number | null }>();
    expect(closed?.status).toBe("closed");
    expect(closed?.closed_at).toBeTruthy();
  });

  it("enforces role-panel allowlist, /mod warn permissions, /report context menu, and module disables", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);

    const panel = await createRolePanel(testEnv.DB, {
      guildId: GUILD_ID,
      channelId: CHANNEL_ID,
      title: "Roles",
      description: "Pick",
      color: 0x6366f1,
      roles: [{ roleId: ROLE_ALLOWED_ID, label: "Alerts", style: 1 }],
    });

    const roleCalls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      roleCalls.push(`${init?.method ?? "GET"} ${url}`);
      return Response.json({ id: "msg-1" });
    });

    // Allowed role adds successfully
    const okRoleCtx = createExecutionContext();
    const okRoleRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `role:${panel.id}:${ROLE_ALLOWED_ID}` },
        },
        privateKey,
      ),
      testEnv,
      okRoleCtx,
    );
    await waitOnExecutionContext(okRoleCtx);
    expect(((await okRoleRes.json()) as { data: { content: string } }).data.content).toContain("Added");

    // Unauthorized role NOT in panel allowlist is rejected without hitting Discord API
    const badRoleCallsBefore = roleCalls.length;
    const badRoleCtx = createExecutionContext();
    const badRoleRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `role:${panel.id}:${ROLE_FORBIDDEN_ID}` },
        },
        privateKey,
      ),
      testEnv,
      badRoleCtx,
    );
    await waitOnExecutionContext(badRoleCtx);
    expect(((await badRoleRes.json()) as { data: { content: string } }).data.content).toContain("not configured");
    expect(roleCalls.length).toBe(badRoleCallsBefore);

    // /mod warn denied without permission, succeeds with MODERATE_MEMBERS
    const deniedModCtx = createExecutionContext();
    const deniedModRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: {
            type: 1,
            name: "mod",
            options: [{ type: 1, name: "warn", options: [{ name: "user", value: TARGET_ID }, { name: "reason", value: "Spam" }] }],
          },
        },
        privateKey,
      ),
      testEnv,
      deniedModCtx,
    );
    await waitOnExecutionContext(deniedModCtx);
    expect(((await deniedModRes.json()) as { data: { content: string } }).data.content).toContain("Moderate Members");

    const okModCtx = createExecutionContext();
    const okModRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: {
            user: { id: USER_ID, username: "mod" },
            permissions: (1n << 40n).toString(),
            roles: [],
          },
          data: {
            type: 1,
            name: "mod",
            options: [{ type: 1, name: "warn", options: [{ name: "user", value: TARGET_ID }, { name: "reason", value: "Spam" }] }],
            resolved: { users: { [TARGET_ID]: { id: TARGET_ID, username: "spammer" } } },
          },
        },
        privateKey,
      ),
      testEnv,
      okModCtx,
    );
    await waitOnExecutionContext(okModCtx);
    expect(((await okModRes.json()) as { data: { content: string } }).data.content).toContain("Case #1");

    // /stream pause when module disabled returns disabled notice
    await createStreamSource(testEnv.DB, {
      guildId: GUILD_ID,
      platform: "twitch",
      externalId: "999",
      handle: "novaplays",
      displayName: "NovaPlays",
      channelUrl: "https://www.twitch.tv/novaplays",
      notifyLive: true,
      notifyVideos: true,
    });
    await upsertGuildConfig(testEnv.DB, GUILD_ID, { modules: { streams: false } });
    const disCtx = createExecutionContext();
    const disRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "admin" }, permissions: "32", roles: [] },
          data: { type: 1, name: "stream", options: [{ type: 1, name: "list" }] },
        },
        privateKey,
      ),
      testEnv,
      disCtx,
    );
    await waitOnExecutionContext(disCtx);
    expect(((await disRes.json()) as { data: { content: string } }).data.content).toContain("disabled");

    // Report Message context menu launches modal
    const ctxMenu = createExecutionContext();
    const ctxMenuRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: {
            type: 3,
            name: "Report Message",
            target_id: "123456789012345678",
            resolved: {
              messages: {
                "123456789012345678": { author: { id: TARGET_ID } },
              },
            },
          },
        },
        privateKey,
      ),
      testEnv,
      ctxMenu,
    );
    await waitOnExecutionContext(ctxMenu);
    const ctxMenuJson = (await ctxMenuRes.json()) as { type: number; data: { custom_id: string } };
    expect(ctxMenuJson.type).toBe(9);
    expect(ctxMenuJson.data.custom_id).toBe(`report:modal:${CHANNEL_ID}:123456789012345678:${TARGET_ID}`);
  });

  it("creates native Discord polls via /poll with zero D1 writes and respects module toggles", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);

    const ticketsBefore = await testEnv.DB.prepare("SELECT COUNT(*) as c FROM tickets").first<{ c: number }>();
    const postsBefore = await testEnv.DB.prepare("SELECT COUNT(*) as c FROM scheduled_announcements").first<{ c: number }>();

    const pollCtx = createExecutionContext();
    const pollRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: {
            type: 1,
            name: "poll",
            options: [
              { name: "question", type: 3, value: "Next stream game?" },
              { name: "options", type: 3, value: "Minecraft, Valorant, Elden Ring" },
              { name: "hours", type: 4, value: 48 },
              { name: "multiselect", type: 5, value: true },
            ],
          },
        },
        privateKey,
      ),
      testEnv,
      pollCtx,
    );
    await waitOnExecutionContext(pollCtx);
    const pollJson = (await pollRes.json()) as {
      type: number;
      data: {
        poll: {
          question: { text: string };
          answers: Array<{ answer_id: number; poll_media: { text: string } }>;
          duration: number;
          allow_multiselect: boolean;
        };
      };
    };
    expect(pollJson.type).toBe(4);
    expect(pollJson.data.poll.question.text).toBe("Next stream game?");
    expect(pollJson.data.poll.answers.map((a) => a.poll_media.text)).toEqual([
      "Minecraft",
      "Valorant",
      "Elden Ring",
    ]);
    expect(pollJson.data.poll.duration).toBe(48);
    expect(pollJson.data.poll.allow_multiselect).toBe(true);

    // Zero D1 rows written by /poll
    const ticketsCount = await testEnv.DB.prepare("SELECT COUNT(*) as c FROM tickets").first<{ c: number }>();
    const postsCount = await testEnv.DB.prepare("SELECT COUNT(*) as c FROM scheduled_announcements").first<{ c: number }>();
    expect(ticketsCount?.c).toBe(ticketsBefore?.c);
    expect(postsCount?.c).toBe(postsBefore?.c);

    // Disabled polls module rejects cleanly
    await upsertGuildConfig(testEnv.DB, GUILD_ID, { modules: { polls: false } });
    const disCtx = createExecutionContext();
    const disRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: {
            type: 1,
            name: "poll",
            options: [
              { name: "question", type: 3, value: "Test?" },
              { name: "options", type: 3, value: "Yes, No" },
            ],
          },
        },
        privateKey,
      ),
      testEnv,
      disCtx,
    );
    await waitOnExecutionContext(disCtx);
    expect(((await disRes.json()) as { data: { content: string } }).data.content).toContain("disabled");
  });

  it("handles multi-category stateless ticket buttons (ticket:open:appeal -> ticket-appeal-alice)", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);
    await upsertGuildConfig(testEnv.DB, GUILD_ID, {
      ticketCategoryId: CATEGORY_ID,
      ticketLogChannelId: LOG_CHANNEL_ID,
    });

    let createdChannelName = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/users/@me")) {
        return Response.json({ id: "900000000000000000", username: "Matthew's Bot" });
      }
      if (url.endsWith(`/channels/${CATEGORY_ID}`)) {
        return Response.json({ id: CATEGORY_ID, type: 4, guild_id: GUILD_ID, permission_overwrites: [] });
      }
      if (url.endsWith(`/guilds/${GUILD_ID}/channels`) && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { name: string };
        createdChannelName = body.name;
        return Response.json({ id: "700000000000000009", type: 0 });
      }
      return Response.json({ id: "ok" });
    });

    const btnCtx = createExecutionContext();
    const btnRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: "ticket:open:appeal" },
        },
        privateKey,
      ),
      testEnv,
      btnCtx,
    );
    await waitOnExecutionContext(btnCtx);
    const modalJson = (await btnRes.json()) as { type: number; data: { custom_id: string } };
    expect(modalJson.type).toBe(9);
    expect(modalJson.data.custom_id).toBe("ticket:modal:appeal");

    const subCtx = createExecutionContext();
    await worker.fetch(
      await signedPost(
        "/",
        {
          type: 5,
          application_id: "999999999999999999",
          token: "tok-appeal",
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: {
            custom_id: "ticket:modal:appeal",
            components: [
              { type: 1, components: [{ type: 4, custom_id: "subject", value: "Timeout Review" }] },
              { type: 1, components: [{ type: 4, custom_id: "details", value: "Please review" }] },
            ],
          },
        },
        privateKey,
      ),
      testEnv,
      subCtx,
    );
    await waitOnExecutionContext(subCtx);

    expect(createdChannelName).toBe("ticket-appeal-alice");
    const row = await testEnv.DB.prepare("SELECT subject FROM tickets WHERE channel_id = ?")
      .bind("700000000000000009")
      .first<{ subject: string }>();
    expect(row?.subject).toBe("[Appeal] Timeout Review");
  });

  it("interpolates {user}, {username}, {channel}, and {server} in custom commands", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);

    await createCustomCommand(testEnv.DB, {
      guildId: GUILD_ID,
      name: "welcome",
      description: "Welcome message",
      responseType: "text",
      responseContent: "Welcome {user} ({username}) to {server} in {channel}!",
      embed: null,
      ephemeral: false,
      discordCommandId: "555666777888999000",
    });

    await createCustomCommand(testEnv.DB, {
      guildId: GUILD_ID,
      name: "serverinfo",
      description: "Server info",
      responseType: "text",
      responseContent: "You are in {server} ({channel}).",
      embed: null,
      ephemeral: true,
      discordCommandId: "555666777888999001",
    });

    const ctx1 = createExecutionContext();
    const res1 = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          guild: { name: "Creator Lounge" },
          member: { user: { id: USER_ID, username: "alice", global_name: "Alice" }, permissions: "0", roles: [] },
          data: { type: 1, name: "welcome" },
        },
        privateKey,
      ),
      testEnv,
      ctx1,
    );
    await waitOnExecutionContext(ctx1);
    const json1 = (await res1.json()) as {
      data: { content: string; allowed_mentions: { parse: string[]; users?: string[] } };
    };
    expect(json1.data.content).toBe(`Welcome <@${USER_ID}> (Alice) to Creator Lounge in <#${CHANNEL_ID}>!`);
    expect(json1.data.allowed_mentions).toEqual({ parse: [], users: [USER_ID] });

    const ctx2 = createExecutionContext();
    const res2 = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          guild: { name: "Creator Lounge" },
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { type: 1, name: "serverinfo" },
        },
        privateKey,
      ),
      testEnv,
      ctx2,
    );
    await waitOnExecutionContext(ctx2);
    const json2 = (await res2.json()) as {
      data: { content: string; allowed_mentions: { parse: string[]; users?: string[] } };
    };
    expect(json2.data.content).toBe(`You are in Creator Lounge (<#${CHANNEL_ID}>).`);
    expect(json2.data.allowed_mentions).toEqual({ parse: [] });
  });

  it("DMs moderated members with appeal link on /mod warn and still kicks if DM fails with 403", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);

    await upsertGuildConfig(testEnv.DB, GUILD_ID, {
      modDmEnabled: true,
      modAppealUrl: "https://example.com/appeal",
    });

    let failDm = false;
    let dmPayload: { components?: Array<{ components?: Array<{ label?: string; url?: string }> }> } | null = null;
    let kickCalled = false;
    let followupText = "";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/users/@me/channels") && init?.method === "POST") {
        if (failDm) return Response.json({ message: "Cannot send messages to this user" }, { status: 403 });
        return Response.json({ id: "dm-channel-1" });
      }
      if (url.endsWith("/channels/dm-channel-1/messages") && init?.method === "POST") {
        dmPayload = JSON.parse(String(init.body));
        return Response.json({ id: "dm-msg-1" });
      }
      if (url.endsWith(`/guilds/${GUILD_ID}/members/${TARGET_ID}`) && init?.method === "DELETE") {
        kickCalled = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/webhooks/999999999999999999/tok-kick") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { content: string };
        followupText = body.content;
        return Response.json({ id: "fu-1" });
      }
      return Response.json({ id: "ok" });
    });

    // /mod warn sends DM with Submit Appeal link button
    const warnCtx = createExecutionContext();
    const warnRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          guild: { name: "Creator Lounge" },
          member: {
            user: { id: USER_ID, username: "mod" },
            permissions: (1n << 40n).toString(),
            roles: [],
          },
          data: {
            type: 1,
            name: "mod",
            options: [{ type: 1, name: "warn", options: [{ name: "user", value: TARGET_ID }, { name: "reason", value: "Warning test" }] }],
          },
        },
        privateKey,
      ),
      testEnv,
      warnCtx,
    );
    await waitOnExecutionContext(warnCtx);
    expect(((await warnRes.json()) as { data: { content: string } }).data.content).toContain("Case #2");
    expect(dmPayload?.components?.[0]?.components?.[0]).toMatchObject({
      label: "Submit Appeal",
      url: "https://example.com/appeal",
    });

    // /mod kick proceeds cleanly even when DM returns 403
    failDm = true;
    const kickCtx = createExecutionContext();
    const kickRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          application_id: "999999999999999999",
          token: "tok-kick",
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          guild: { name: "Creator Lounge" },
          member: {
            user: { id: USER_ID, username: "mod" },
            permissions: (1n << 1n).toString(), // KICK_MEMBERS
            roles: [],
          },
          data: {
            type: 1,
            name: "mod",
            options: [{ type: 1, name: "kick", options: [{ name: "user", value: TARGET_ID }, { name: "reason", value: "Closed DMs" }] }],
          },
        },
        privateKey,
      ),
      testEnv,
      kickCtx,
    );
    await waitOnExecutionContext(kickCtx);
    expect(kickRes.status).toBe(200);
    expect(kickCalled).toBe(true);
    expect(followupText).toContain("Kicked");
  });

  it("renders Delete Ticket on closed controls and enforces moderator-only deletion (including 404 channel cleanup)", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);
    await upsertGuildConfig(testEnv.DB, GUILD_ID, {
      ticketLogChannelId: LOG_CHANNEL_ID,
      modules: { tickets: true },
    });

    const openTicket = await createTicket(testEnv.DB, {
      guildId: GUILD_ID,
      channelId: "700000000000000021",
      openerId: USER_ID,
      openerTag: "alice",
      subject: "Delete Flow",
    });

    const deletedChannels: string[] = [];
    let editedControlsBody: {
      components?: Array<{ components?: Array<{ custom_id?: string; label?: string }> }>;
    } | null = null;
    let return404OnDelete = false;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/channels/700000000000000021/messages") && (!init?.method || init.method === "GET")) {
        return Response.json([]);
      }
      if (url.endsWith("/channels/700000000000000021/messages/ctrl-msg-21") && init?.method === "PATCH") {
        editedControlsBody = JSON.parse(String(init.body));
        return Response.json({ id: "ctrl-msg-21" });
      }
      if (init?.method === "DELETE" && url.includes("/channels/")) {
        const match = /\/channels\/(\d+)/.exec(url);
        if (match) deletedChannels.push(match[1]);
        if (return404OnDelete) {
          return Response.json({ message: "Unknown Channel" }, { status: 404 });
        }
        return new Response(null, { status: 204 });
      }
      return Response.json({ id: "ok" });
    });

    const modPerms = (1n << 40n).toString(); // MODERATE_MEMBERS

    // 1. Non-moderator clicking delete on open ticket -> denied
    const nonModOpenCtx = createExecutionContext();
    const nonModOpenRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: "700000000000000021",
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `ticket:delete:${openTicket.id}` },
        },
        privateKey,
      ),
      testEnv,
      nonModOpenCtx,
    );
    await waitOnExecutionContext(nonModOpenCtx);
    expect(((await nonModOpenRes.json()) as { data: { content: string } }).data.content).toContain(
      "Only moderators or ticket staff can delete closed tickets.",
    );
    expect(deletedChannels).toHaveLength(0);

    // 2. Moderator clicking delete on OPEN ticket -> denied
    const modOpenCtx = createExecutionContext();
    const modOpenRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: "700000000000000021",
          member: { user: { id: TARGET_ID, username: "mod" }, permissions: modPerms, roles: [] },
          data: { custom_id: `ticket:delete:${openTicket.id}` },
        },
        privateKey,
      ),
      testEnv,
      modOpenCtx,
    );
    await waitOnExecutionContext(modOpenCtx);
    expect(((await modOpenRes.json()) as { data: { content: string } }).data.content).toContain(
      "Only closed tickets can be deleted",
    );
    expect(deletedChannels).toHaveLength(0);

    // 3. Close ticket -> edited controls contain ticket:delete:<id> button
    const closeCtx = createExecutionContext();
    const closeRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          application_id: "999999999999999999",
          token: "tok-close-21",
          guild_id: GUILD_ID,
          channel_id: "700000000000000021",
          message: { id: "ctrl-msg-21" },
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `ticket:close:${openTicket.id}` },
        },
        privateKey,
      ),
      testEnv,
      closeCtx,
    );
    await waitOnExecutionContext(closeCtx);
    expect(closeRes.status).toBe(200);
    const buttons = editedControlsBody?.components?.[0]?.components ?? [];
    expect(buttons.some((b) => b.custom_id === `ticket:delete:${openTicket.id}` && b.label === "Delete Ticket")).toBe(
      true,
    );

    // 4. Ticket opener (non-moderator) clicking delete on CLOSED ticket -> denied
    const nonModClosedCtx = createExecutionContext();
    const nonModClosedRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: "700000000000000021",
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `ticket:delete:${openTicket.id}` },
        },
        privateKey,
      ),
      testEnv,
      nonModClosedCtx,
    );
    await waitOnExecutionContext(nonModClosedCtx);
    expect(((await nonModClosedRes.json()) as { data: { content: string } }).data.content).toContain(
      "Only moderators or ticket staff can delete closed tickets.",
    );
    expect(deletedChannels).toHaveLength(0);
    expect(
      await testEnv.DB.prepare("SELECT id FROM tickets WHERE id = ?").bind(openTicket.id).first(),
    ).toBeTruthy();

    // 5. Moderator clicking delete on CLOSED ticket -> deletes channel and D1 row
    const modDelCtx = createExecutionContext();
    const modDelRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          application_id: "999999999999999999",
          token: "tok-del-21",
          guild_id: GUILD_ID,
          channel_id: "700000000000000021",
          member: { user: { id: TARGET_ID, username: "mod" }, permissions: modPerms, roles: [] },
          data: { custom_id: `ticket:delete:${openTicket.id}` },
        },
        privateKey,
      ),
      testEnv,
      modDelCtx,
    );
    await waitOnExecutionContext(modDelCtx);
    expect(modDelRes.status).toBe(200);
    expect(deletedChannels).toEqual(["700000000000000021"]);
    expect(
      await testEnv.DB.prepare("SELECT id FROM tickets WHERE id = ?").bind(openTicket.id).first(),
    ).toBeNull();

    // 6. Already-deleted Discord channel (404) still cleans up D1 row
    const missingChanTicket = await createTicket(testEnv.DB, {
      guildId: GUILD_ID,
      channelId: "700000000000000022",
      openerId: USER_ID,
      openerTag: "alice",
      subject: "Already Gone",
    });
    await closeTicket(testEnv.DB, GUILD_ID, missingChanTicket.id);
    return404OnDelete = true;

    const del404Ctx = createExecutionContext();
    const del404Res = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          application_id: "999999999999999999",
          token: "tok-del-22",
          guild_id: GUILD_ID,
          channel_id: "700000000000000022",
          member: { user: { id: TARGET_ID, username: "mod" }, permissions: modPerms, roles: [] },
          data: { custom_id: `ticket:delete:${missingChanTicket.id}` },
        },
        privateKey,
      ),
      testEnv,
      del404Ctx,
    );
    await waitOnExecutionContext(del404Ctx);
    expect(del404Res.status).toBe(200);
    expect(
      await testEnv.DB.prepare("SELECT id FROM tickets WHERE id = ?").bind(missingChanTicket.id).first(),
    ).toBeNull();
  });

  it("handles stateless Temp Voice channel controls (lock/unlock, rename, limit, kick)", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);
    const voiceChannelId = "700000000000000088";
    const ownerId = USER_ID;
    const connectBit = 1n << 20n;
    const viewBit = 1n << 10n;

    let currentlyLocked = false;
    const permPuts: Array<{ target: string; body: { type: number; allow: string; deny: string } }> = [];
    const channelPatches: Array<Record<string, unknown>> = [];
    const memberPatches: Array<{ userId: string; body: Record<string, unknown> }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith(`/channels/${voiceChannelId}`) && (!init?.method || init.method === "GET")) {
        return Response.json({
          id: voiceChannelId,
          type: 2,
          user_limit: 0,
          permission_overwrites: currentlyLocked
            ? [{ id: GUILD_ID, type: 0, allow: "0", deny: connectBit.toString() }]
            : [],
        });
      }
      if (url.includes(`/channels/${voiceChannelId}/permissions/`) && init?.method === "PUT") {
        const target = url.split("/permissions/")[1]!;
        const body = JSON.parse(String(init.body)) as { type: number; allow: string; deny: string };
        permPuts.push({ target, body });
        return new Response(null, { status: 204 });
      }
      if (url.endsWith(`/channels/${voiceChannelId}`) && init?.method === "PATCH") {
        channelPatches.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return Response.json({ id: voiceChannelId, type: 2 });
      }
      if (url.includes(`/guilds/${GUILD_ID}/members/`) && init?.method === "PATCH") {
        const userId = url.split("/members/")[1]!;
        memberPatches.push({ userId, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return Response.json({ user: { id: userId } });
      }
      return Response.json({ id: "ok" });
    });

    // 1. Non-owner without Manage Channels is denied
    const deniedCtx = createExecutionContext();
    const deniedRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: TARGET_ID, username: "bob" }, permissions: "0", roles: [] },
          data: { custom_id: `tvc:lock:${ownerId}` },
        },
        privateKey,
      ),
      testEnv,
      deniedCtx,
    );
    await waitOnExecutionContext(deniedCtx);
    expect(((await deniedRes.json()) as { data: { content: string } }).data.content).toContain(
      "Only the voice room owner or a moderator",
    );
    expect(permPuts).toHaveLength(0);

    // 2. Owner locks room -> denies CONNECT for @everyone and ensures owner keeps VIEW + CONNECT
    const lockCtx = createExecutionContext();
    const lockRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: ownerId, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `tvc:lock:${ownerId}` },
        },
        privateKey,
      ),
      testEnv,
      lockCtx,
    );
    await waitOnExecutionContext(lockCtx);
    const lockJson = (await lockRes.json()) as {
      type: number;
      data: { components: Array<{ components: Array<{ label: string }> }> };
    };
    expect(lockJson.type).toBe(7);
    expect(lockJson.data.components[0].components[0].label).toBe("Unlock");
    expect(permPuts[0].target).toBe(GUILD_ID);
    expect((BigInt(permPuts[0].body.deny) & connectBit) !== 0n).toBe(true);
    expect(permPuts[1].target).toBe(ownerId);
    expect((BigInt(permPuts[1].body.allow) & (viewBit | connectBit)) === (viewBit | connectBit)).toBe(true);

    // 3. Owner unlocks room
    currentlyLocked = true;
    const unlockCtx = createExecutionContext();
    const unlockRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: ownerId, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `tvc:lock:${ownerId}` },
        },
        privateKey,
      ),
      testEnv,
      unlockCtx,
    );
    await waitOnExecutionContext(unlockCtx);
    const unlockJson = (await unlockRes.json()) as {
      type: number;
      data: { components: Array<{ components: Array<{ label: string }> }> };
    };
    expect(unlockJson.type).toBe(7);
    expect(unlockJson.data.components[0].components[0].label).toBe("Lock");
    expect((BigInt(permPuts[2].body.deny) & connectBit) === 0n).toBe(true);

    // 4. Rename button -> modal -> submit patches channel name
    const renBtnCtx = createExecutionContext();
    const renBtnRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: ownerId, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `tvc:rename:${ownerId}` },
        },
        privateKey,
      ),
      testEnv,
      renBtnCtx,
    );
    await waitOnExecutionContext(renBtnCtx);
    expect(((await renBtnRes.json()) as { type: number; data: { custom_id: string } })).toMatchObject({
      type: 9,
      data: { custom_id: `tvc:modal:rename:${ownerId}` },
    });

    const renSubCtx = createExecutionContext();
    const renSubRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 5,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: ownerId, username: "alice" }, permissions: "0", roles: [] },
          data: {
            custom_id: `tvc:modal:rename:${ownerId}`,
            components: [{ type: 1, components: [{ type: 4, custom_id: "name", value: "Chill Stream Chat" }] }],
          },
        },
        privateKey,
      ),
      testEnv,
      renSubCtx,
    );
    await waitOnExecutionContext(renSubCtx);
    expect(((await renSubRes.json()) as { data: { content: string } }).data.content).toContain("Chill Stream Chat");
    expect(channelPatches[0]).toEqual({ name: "Chill Stream Chat" });

    // 5. User Limit button -> modal -> invalid rejected, valid patches user_limit
    const limBtnCtx = createExecutionContext();
    const limBtnRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: ownerId, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `tvc:limit:${ownerId}` },
        },
        privateKey,
      ),
      testEnv,
      limBtnCtx,
    );
    await waitOnExecutionContext(limBtnCtx);
    expect(((await limBtnRes.json()) as { type: number; data: { custom_id: string } })).toMatchObject({
      type: 9,
      data: { custom_id: `tvc:modal:limit:${ownerId}` },
    });

    const limBadCtx = createExecutionContext();
    const limBadRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 5,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: ownerId, username: "alice" }, permissions: "0", roles: [] },
          data: {
            custom_id: `tvc:modal:limit:${ownerId}`,
            components: [{ type: 1, components: [{ type: 4, custom_id: "limit", value: "abc" }] }],
          },
        },
        privateKey,
      ),
      testEnv,
      limBadCtx,
    );
    await waitOnExecutionContext(limBadCtx);
    expect(((await limBadRes.json()) as { data: { content: string } }).data.content).toContain("whole number between");

    const limOkCtx = createExecutionContext();
    const limOkRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 5,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: ownerId, username: "alice" }, permissions: "0", roles: [] },
          data: {
            custom_id: `tvc:modal:limit:${ownerId}`,
            components: [{ type: 1, components: [{ type: 4, custom_id: "limit", value: "8" }] }],
          },
        },
        privateKey,
      ),
      testEnv,
      limOkCtx,
    );
    await waitOnExecutionContext(limOkCtx);
    expect(((await limOkRes.json()) as { data: { content: string } }).data.content).toContain("**8**");
    expect(channelPatches[1]).toEqual({ user_limit: 8 });

    // 6. Kick button -> ephemeral user select -> selecting member denies CONNECT and disconnects
    const kickBtnCtx = createExecutionContext();
    const kickBtnRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: ownerId, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `tvc:kick:${ownerId}` },
        },
        privateKey,
      ),
      testEnv,
      kickBtnCtx,
    );
    await waitOnExecutionContext(kickBtnCtx);
    const kickBtnJson = (await kickBtnRes.json()) as {
      data: { flags: number; components: Array<{ components: Array<{ type: number; custom_id: string }> }> };
    };
    expect(kickBtnJson.data.flags).toBe(64);
    expect(kickBtnJson.data.components[0].components[0]).toMatchObject({
      type: 5,
      custom_id: `tvc:kickselect:${ownerId}`,
    });

    const kickSelCtx = createExecutionContext();
    const kickSelRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: voiceChannelId,
          member: { user: { id: ownerId, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `tvc:kickselect:${ownerId}`, values: [TARGET_ID] },
        },
        privateKey,
      ),
      testEnv,
      kickSelCtx,
    );
    await waitOnExecutionContext(kickSelCtx);
    expect(((await kickSelRes.json()) as { data: { content: string } }).data.content).toContain(`<@${TARGET_ID}>`);
    expect(permPuts[3]).toMatchObject({
      target: TARGET_ID,
      body: { type: 1, allow: "0", deny: connectBit.toString() },
    });
    expect(memberPatches[0]).toEqual({ userId: TARGET_ID, body: { channel_id: null } });
  });

  it("auto-links built-in appeal form in /mod DMs and handles stateless Discord appeal review modals (approve & unban, deny)", async () => {
    const { privateKey, publicKeyHex } = await generateEd25519Keypair();
    const testEnv = makeEnv(publicKeyHex);
    const appealMsg1 = "800000000000000001";
    const appealMsg2 = "800000000000000002";

    await upsertGuildConfig(testEnv.DB, GUILD_ID, {
      modDmEnabled: true,
      modAppealUrl: null,
      appeals: {
        enabled: true,
        channelId: LOG_CHANNEL_ID,
        requireBan: false,
        cooldownHours: 24,
        introText: "Appeal form instructions",
        questions: [{ label: "Why should we accept your appeal?", required: true }],
      },
    });

    let warnDmUrl = "";
    let unbanCalled = false;
    const editedMessages: Array<{
      id: string;
      body: {
        embeds?: Array<{ color?: number; fields?: Array<{ name: string; value: string }> }>;
        components?: Array<{ components?: Array<{ label?: string; disabled?: boolean }> }>;
      };
    }> = [];
    const followups: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/users/@me/channels") && init?.method === "POST") {
        return Response.json({ id: "dm-appeal-1" });
      }
      if (url.endsWith("/channels/dm-appeal-1/messages") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as {
          components?: Array<{ components?: Array<{ label?: string; url?: string }> }>;
        };
        const btn = body.components?.[0]?.components?.[0];
        if (btn?.label === "Submit Appeal" && btn.url) warnDmUrl = btn.url;
        return Response.json({ id: "dm-msg-appeal" });
      }
      if (url.endsWith(`/guilds/${GUILD_ID}/bans/${TARGET_ID}`) && init?.method === "DELETE") {
        unbanCalled = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes(`/channels/${LOG_CHANNEL_ID}/messages/`) && init?.method === "PATCH") {
        const id = url.split("/messages/")[1]!;
        editedMessages.push({
          id,
          body: JSON.parse(String(init.body)),
        });
        return Response.json({ id });
      }
      if (url.includes("/webhooks/999999999999999999/") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { content: string };
        followups.push(body.content);
        return Response.json({ id: "fu-appeal" });
      }
      return Response.json({ id: "ok" });
    });

    // 1. /mod warn auto-links built-in /appeal/:guildId when modAppealUrl is blank
    const warnCtx = createExecutionContext();
    const warnRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 2,
          guild_id: GUILD_ID,
          channel_id: CHANNEL_ID,
          guild: { name: "Creator Lounge" },
          member: {
            user: { id: USER_ID, username: "mod" },
            permissions: (1n << 40n).toString(),
            roles: [],
          },
          data: {
            type: 1,
            name: "mod",
            options: [{ type: 1, name: "warn", options: [{ name: "user", value: TARGET_ID }, { name: "reason", value: "Auto-link test" }] }],
          },
        },
        privateKey,
      ),
      testEnv,
      warnCtx,
    );
    await waitOnExecutionContext(warnCtx);
    expect(warnRes.status).toBe(200);
    expect(warnDmUrl).toBe(`https://bot.example/appeal/${GUILD_ID}`);

    // 2. Non-moderator clicking Approve & Unban -> denied
    const deniedCtx = createExecutionContext();
    const deniedRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: LOG_CHANNEL_ID,
          message: { id: appealMsg1 },
          member: { user: { id: USER_ID, username: "alice" }, permissions: "0", roles: [] },
          data: { custom_id: `appeal:act:unban:${TARGET_ID}:AB12CD34` },
        },
        privateKey,
      ),
      testEnv,
      deniedCtx,
    );
    await waitOnExecutionContext(deniedCtx);
    expect(((await deniedRes.json()) as { data: { content: string } }).data.content).toContain("Ban Members");

    // 3. Moderator with BAN_MEMBERS clicking Approve & Unban -> returns modal
    const banPerm = (1n << 2n).toString();
    const btnCtx = createExecutionContext();
    const btnRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 3,
          guild_id: GUILD_ID,
          channel_id: LOG_CHANNEL_ID,
          message: { id: appealMsg1 },
          member: { user: { id: USER_ID, username: "mod" }, permissions: banPerm, roles: [] },
          data: { custom_id: `appeal:act:unban:${TARGET_ID}:AB12CD34` },
        },
        privateKey,
      ),
      testEnv,
      btnCtx,
    );
    await waitOnExecutionContext(btnCtx);
    const modalJson = (await btnRes.json()) as { type: number; data: { custom_id: string } };
    expect(modalJson.type).toBe(9);
    expect(modalJson.data.custom_id).toBe(`appeal:review:unban:${TARGET_ID}:AB12CD34:${appealMsg1}`);

    // 4. Submit Approve & Unban modal -> unbans, logs mod case, edits message green + disabled button
    const approveCtx = createExecutionContext();
    const approveRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 5,
          application_id: "999999999999999999",
          token: "tok-appeal-approve",
          guild_id: GUILD_ID,
          channel_id: LOG_CHANNEL_ID,
          guild: { name: "Creator Lounge" },
          message: { id: appealMsg1, embeds: [{ title: "⚖️ Moderation Appeal · #AB12CD34", fields: [] }] },
          member: { user: { id: USER_ID, username: "mod" }, permissions: banPerm, roles: [] },
          data: {
            custom_id: `appeal:review:unban:${TARGET_ID}:AB12CD34:${appealMsg1}`,
            components: [{ type: 1, components: [{ type: 4, custom_id: "note", value: "Welcome back!" }] }],
          },
        },
        privateKey,
      ),
      testEnv,
      approveCtx,
    );
    await waitOnExecutionContext(approveCtx);
    expect(approveRes.status).toBe(200);
    expect(unbanCalled).toBe(true);
    const unbanRow = await testEnv.DB.prepare(
      "SELECT action, reason FROM moderation_cases WHERE guild_id = ? AND target_id = ? AND action = 'unban'",
    )
      .bind(GUILD_ID, TARGET_ID)
      .first<{ action: string; reason: string }>();
    expect(unbanRow?.action).toBe("unban");
    expect(unbanRow?.reason).toContain("Welcome back!");
    expect(editedMessages[0]?.id).toBe(appealMsg1);
    expect(editedMessages[0]?.body.embeds?.[0]?.color).toBe(0x22c55e);
    expect(editedMessages[0]?.body.components?.[0]?.components?.[0]).toMatchObject({
      label: "Approved & Unbanned",
      disabled: true,
    });
    expect(followups[0]).toContain("Approved & unbanned");

    // 5. Submit Deny modal -> edits message crimson + disabled Denied button without unbanning
    unbanCalled = false;
    const denyCtx = createExecutionContext();
    const denyRes = await worker.fetch(
      await signedPost(
        "/",
        {
          type: 5,
          application_id: "999999999999999999",
          token: "tok-appeal-deny",
          guild_id: GUILD_ID,
          channel_id: LOG_CHANNEL_ID,
          guild: { name: "Creator Lounge" },
          message: { id: appealMsg2, embeds: [{ title: "⚖️ Moderation Appeal · #EF56GH78", fields: [] }] },
          member: { user: { id: USER_ID, username: "mod" }, permissions: banPerm, roles: [] },
          data: {
            custom_id: `appeal:review:deny:${TARGET_ID}:EF56GH78:${appealMsg2}`,
            components: [{ type: 1, components: [{ type: 4, custom_id: "note", value: "Try again in 30 days." }] }],
          },
        },
        privateKey,
      ),
      testEnv,
      denyCtx,
    );
    await waitOnExecutionContext(denyCtx);
    expect(denyRes.status).toBe(200);
    expect(unbanCalled).toBe(false);
    expect(editedMessages[1]?.id).toBe(appealMsg2);
    expect(editedMessages[1]?.body.embeds?.[0]?.color).toBe(0xef4444);
    expect(editedMessages[1]?.body.components?.[0]?.components?.[0]).toMatchObject({
      label: "Denied",
      disabled: true,
    });
    expect(followups[1]).toContain("Denied appeal");
  });
});
