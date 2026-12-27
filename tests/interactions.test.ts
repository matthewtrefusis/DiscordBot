import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/env";
import { upsertGuildConfig } from "../src/worker/db/guilds";
import { createFaq } from "../src/worker/db/faqs";
import { createRolePanel } from "../src/worker/db/role-panels";
import { createCustomCommand } from "../src/worker/db/custom-commands";
import { createStreamSource } from "../src/worker/db/streams";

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

    // /ping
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
    const pingJson = (await pingRes.json()) as { type: number; data: { embeds: Array<{ title: string }> } };
    expect(pingJson.type).toBe(4);
    expect(pingJson.data.embeds[0].title).toBe("Pong!");

    // /help includes custom command & dashboard button
    const helpCtx = createExecutionContext();
    const helpRes = await worker.fetch(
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
      helpCtx,
    );
    await waitOnExecutionContext(helpCtx);
    const helpJson = (await helpRes.json()) as {
      data: { embeds: Array<{ fields: Array<{ value: string }> }>; components: Array<{ components: Array<{ url: string }> }> };
    };
    expect(helpJson.data.components[0].components[0].url).toBe("https://bot.example");
    expect(helpJson.data.embeds[0].fields.some((f) => f.value.includes("/socials"))).toBe(true);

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
        return Response.json({ id: "900000000000000000", username: "PulseBot" });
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
    expect(modalJson.data.custom_id).toBe("ticket:modal");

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
});
