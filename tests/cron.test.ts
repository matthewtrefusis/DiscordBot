import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppEnv } from "../src/worker/env";
import { upsertGuildConfig, pruneAllArchivedData } from "../src/worker/db/guilds";
import { createStreamSource } from "../src/worker/db/streams";
import { createScheduledAnnouncement } from "../src/worker/db/announcements";
import { processDueAnnouncements } from "../src/worker/services/announcement-runner";
import { processStreamPolls } from "../src/worker/services/stream-poller";

const GUILD_ID = "111111111111111111";
const CHANNEL_ID = "222222222222222222";
const DAY_MS = 24 * 60 * 60 * 1000;

function makeEnv(): AppEnv {
  return {
    ...env,
    DISCORD_PUBLIC_KEY: "00".repeat(32),
    DISCORD_BOT_TOKEN: "test-bot-token",
    TWITCH_CLIENT_ID: "tw-client",
    TWITCH_CLIENT_SECRET: "tw-secret",
    YOUTUBE_API_KEY: "yt-key",
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Cron Jobs: Poller, Announcements & Auto-Pruning", () => {
  it("delivers due announcements and immediately deletes them from D1", async () => {
    const testEnv = makeEnv();
    const sent: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "POST" && url.includes(`/channels/${CHANNEL_ID}/messages`)) {
        sent.push(String(init.body));
        return Response.json({ id: "msg-sent" });
      }
      return Response.json({});
    });

    await createScheduledAnnouncement(testEnv.DB, {
      guildId: GUILD_ID,
      channelId: CHANNEL_ID,
      title: "Due now",
      content: "Heads up!",
      embed: { title: "Now" },
      scheduledFor: Date.now() - 1000,
      createdBy: "admin",
    });
    await createScheduledAnnouncement(testEnv.DB, {
      guildId: GUILD_ID,
      channelId: CHANNEL_ID,
      title: "Future",
      content: "Later",
      embed: { title: "Later" },
      scheduledFor: Date.now() + 3600_000,
      createdBy: "admin",
    });

    const result = await processDueAnnouncements(testEnv, Date.now());
    expect(result).toEqual({ sent: 1, failed: 0 });
    expect(sent).toHaveLength(1);

    const remaining = await testEnv.DB.prepare("SELECT title FROM scheduled_announcements").all<{ title: string }>();
    expect(remaining.results).toEqual([{ title: "Future" }]);
  });

  it("polls Twitch and YouTube, caches Twitch token in 1-row app_state, and suppresses duplicate VODs", async () => {
    const testEnv = makeEnv();
    await upsertGuildConfig(testEnv.DB, GUILD_ID, {
      streamDefaultChannelId: CHANNEL_ID,
    });
    await createStreamSource(testEnv.DB, {
      guildId: GUILD_ID,
      platform: "twitch",
      externalId: "42",
      handle: "novaplays",
      displayName: "NovaPlays",
      channelUrl: "https://www.twitch.tv/novaplays",
      notifyLive: true,
      notifyVideos: true,
      lastLiveId: null,
      lastVideoId: null,
    });
    await createStreamSource(testEnv.DB, {
      guildId: GUILD_ID,
      platform: "youtube",
      externalId: "UC1234567890123456789012",
      handle: "@novayt",
      displayName: "NovaYT",
      channelUrl: "https://www.youtube.com/@novayt",
      uploadsPlaylistId: "UU1234567890123456789012",
      notifyLive: true,
      notifyVideos: true,
      lastLiveId: null,
      lastVideoId: null,
    });

    const discordPosts: string[] = [];
    let tokenCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("id.twitch.tv/oauth2/token")) {
        tokenCalls += 1;
        return Response.json({ access_token: "cached-tw-tok", expires_in: 3600 });
      }
      if (url.includes("api.twitch.tv/helix/streams")) {
        return Response.json({ data: [{ id: "stream-99", title: "Live Ranked!" }] });
      }
      if (url.includes("api.twitch.tv/helix/videos")) {
        // Same stream_id as live stream -> MUST be suppressed!
        return Response.json({
          data: [
            {
              id: "vod-99",
              stream_id: "stream-99",
              title: "Live Ranked! (VOD)",
              url: "https://www.twitch.tv/videos/99",
              published_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes("googleapis.com/youtube/v3/playlistItems")) {
        return Response.json({
          items: [
            {
              contentDetails: {
                videoId: "vid-1",
                videoPublishedAt: new Date().toISOString(),
              },
            },
          ],
        });
      }
      if (url.includes("googleapis.com/youtube/v3/videos")) {
        return Response.json({
          items: [
            {
              id: "vid-1",
              snippet: { title: "New Patch Guide", liveBroadcastContent: "none" },
            },
          ],
        });
      }
      if (init?.method === "POST" && url.includes(`/channels/${CHANNEL_ID}/messages`)) {
        discordPosts.push(String(init.body));
        return Response.json({ id: "post-id" });
      }
      return Response.json({});
    });

    const first = await processStreamPolls(testEnv, Date.now(), { force: true });
    expect(first).toEqual({ checked: 2, alertsSent: 2 }); // 1 Twitch live (VOD suppressed!) + 1 YouTube upload
    expect(tokenCalls).toBe(1);
    expect(discordPosts[0]).toContain("Live Ranked!");
    expect(discordPosts[1]).toContain("New Patch Guide");

    // Second run reuses Twitch token from app_state and emits 0 duplicate alerts
    const second = await processStreamPolls(testEnv, Date.now() + 300_000, { force: true });
    expect(second).toEqual({ checked: 2, alertsSent: 0 });
    expect(tokenCalls).toBe(1);
  });

  it("prunes expired closed tickets, resolved reports, old mod cases, and failed announcements", async () => {
    const testEnv = makeEnv();
    const now = Date.now();

    await testEnv.DB.prepare(
      `INSERT INTO tickets (id, guild_id, channel_id, opener_id, opener_tag, subject, status, created_at, closed_at)
       VALUES ('t-old', ?, '100000000000000001', '555', 'a', 'Old', 'closed', ?, ?),
              ('t-fresh', ?, '100000000000000002', '555', 'a', 'Fresh', 'closed', ?, ?)`,
    )
      .bind(GUILD_ID, now - 10 * DAY_MS, now - 8 * DAY_MS, GUILD_ID, now - 2 * DAY_MS, now - 1 * DAY_MS)
      .run();

    await testEnv.DB.prepare(
      `INSERT INTO reports (id, guild_id, reporter_id, reporter_tag, reason, status, created_at, updated_at)
       VALUES ('r-old', ?, '555', 'a', 'Old', 'resolved', ?, ?),
              ('r-open', ?, '555', 'a', 'Still open', 'open', ?, ?)`,
    )
      .bind(GUILD_ID, now - 20 * DAY_MS, now - 16 * DAY_MS, GUILD_ID, now - 20 * DAY_MS, now - 20 * DAY_MS)
      .run();

    await testEnv.DB.prepare(
      `INSERT INTO moderation_cases (id, case_number, guild_id, action, target_id, moderator_id, reason, created_at)
       VALUES ('m-old', 1, ?, 'warn', '666', '555', 'Ancient', ?),
              ('m-new', 2, ?, 'warn', '666', '555', 'Recent', ?)`,
    )
      .bind(GUILD_ID, now - 40 * DAY_MS, GUILD_ID, now - 5 * DAY_MS)
      .run();

    await testEnv.DB.prepare(
      `INSERT INTO scheduled_announcements (id, guild_id, channel_id, title, content, embed_json, scheduled_for, status, created_by, created_at)
       VALUES ('a-old', ?, ?, 'Failed', '', '{}', ?, 'failed', 'admin', ?)`,
    )
      .bind(GUILD_ID, CHANNEL_ID, now - 5 * DAY_MS, now - 5 * DAY_MS)
      .run();

    const pruned = await pruneAllArchivedData(testEnv.DB, now);
    expect(pruned).toEqual({
      tickets: 1,
      reports: 1,
      modCases: 1,
      announcements: 1,
    });
  });

  it("filters YouTube Shorts when excludeShorts is enabled and advances last_video_id", async () => {
    const testEnv = makeEnv();
    await testEnv.DB.prepare("DELETE FROM stream_sources").run();
    await upsertGuildConfig(testEnv.DB, GUILD_ID, {
      streamDefaultChannelId: CHANNEL_ID,
    });
    await createStreamSource(testEnv.DB, {
      guildId: GUILD_ID,
      platform: "youtube",
      externalId: "UC9999999999999999999999",
      handle: "@shortstest",
      displayName: "ShortsTest",
      channelUrl: "https://www.youtube.com/@shortstest",
      uploadsPlaylistId: "UU9999999999999999999999",
      notifyLive: false,
      notifyVideos: true,
      excludeShorts: true,
      lastLiveId: null,
      lastVideoId: "prev-vid",
    });

    const discordPosts: string[] = [];
    let currentVideo = { id: "short-1", title: "Quick Clip #shorts", duration: "PT45S" };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("googleapis.com/youtube/v3/playlistItems")) {
        return Response.json({
          items: [
            {
              contentDetails: {
                videoId: currentVideo.id,
                videoPublishedAt: new Date().toISOString(),
              },
            },
          ],
        });
      }
      if (url.includes("googleapis.com/youtube/v3/videos")) {
        return Response.json({
          items: [
            {
              id: currentVideo.id,
              snippet: { title: currentVideo.title, liveBroadcastContent: "none" },
              contentDetails: { duration: currentVideo.duration },
            },
          ],
        });
      }
      if (init?.method === "POST" && url.includes(`/channels/${CHANNEL_ID}/messages`)) {
        discordPosts.push(String(init.body));
        return Response.json({ id: "yt-post" });
      }
      return Response.json({});
    });

    // Short (45s) is skipped, yet last_video_id advances so we don't re-check it forever
    const shortRun = await processStreamPolls(testEnv, Date.now(), { force: true });
    expect(shortRun).toEqual({ checked: 1, alertsSent: 0 });
    expect(discordPosts).toHaveLength(0);

    const rowAfterShort = await testEnv.DB.prepare(
      "SELECT last_video_id FROM stream_sources WHERE external_id = ?",
    )
      .bind("UC9999999999999999999999")
      .first<{ last_video_id: string | null }>();
    expect(rowAfterShort?.last_video_id).toBe("short-1");

    // Full video (5m10s) triggers alert
    currentVideo = { id: "full-1", title: "Full Tutorial", duration: "PT5M10S" };
    const fullRun = await processStreamPolls(testEnv, Date.now() + 300_000, { force: true });
    expect(fullRun).toEqual({ checked: 1, alertsSent: 1 });
    expect(discordPosts).toHaveLength(1);
    expect(discordPosts[0]).toContain("Full Tutorial");
  });

  it("captures live alert message ID and auto-edits it to STREAM ENDED when stream goes offline", async () => {
    const testEnv = makeEnv();
    await testEnv.DB.prepare("DELETE FROM stream_sources").run();
    await upsertGuildConfig(testEnv.DB, GUILD_ID, {
      streamDefaultChannelId: CHANNEL_ID,
    });
    await createStreamSource(testEnv.DB, {
      guildId: GUILD_ID,
      platform: "twitch",
      externalId: "50",
      handle: "offlinecheck",
      displayName: "OfflineCheck",
      channelUrl: "https://www.twitch.tv/offlinecheck",
      notifyLive: true,
      notifyVideos: false,
      editOnOffline: true,
      lastLiveId: null,
      lastVideoId: null,
    });

    let live = true;
    const editedPayloads: Array<{ url: string; body: string }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("id.twitch.tv/oauth2/token")) {
        return Response.json({ access_token: "tw-tok", expires_in: 3600 });
      }
      if (url.includes("api.twitch.tv/helix/streams")) {
        return Response.json({
          data: live ? [{ id: "stream-50", title: "Late Night Build" }] : [],
        });
      }
      if (url.includes("api.twitch.tv/helix/videos")) {
        return Response.json({ data: [] });
      }
      if (init?.method === "POST" && url.includes(`/channels/${CHANNEL_ID}/messages`)) {
        return Response.json({ id: "live-msg-50" });
      }
      if (init?.method === "PATCH" && url.includes(`/channels/${CHANNEL_ID}/messages/live-msg-50`)) {
        editedPayloads.push({ url, body: String(init.body) });
        return Response.json({ id: "live-msg-50" });
      }
      return Response.json({});
    });

    // Live poll saves alert message ID
    const liveRun = await processStreamPolls(testEnv, Date.now(), { force: true });
    expect(liveRun).toEqual({ checked: 1, alertsSent: 1 });
    const storedLive = await testEnv.DB.prepare(
      "SELECT last_alert_channel_id, last_alert_message_id FROM stream_sources WHERE external_id = '50'",
    ).first<{ last_alert_channel_id: string | null; last_alert_message_id: string | null }>();
    expect(storedLive).toEqual({
      last_alert_channel_id: CHANNEL_ID,
      last_alert_message_id: "live-msg-50",
    });

    // Offline poll edits live message and clears tracking IDs
    live = false;
    const offlineRun = await processStreamPolls(testEnv, Date.now() + 300_000, { force: true });
    expect(offlineRun).toEqual({ checked: 1, alertsSent: 0 });
    expect(editedPayloads).toHaveLength(1);
    expect(editedPayloads[0].body).toContain("STREAM ENDED");
    expect(editedPayloads[0].body).toContain("OfflineCheck is now offline");

    const storedOffline = await testEnv.DB.prepare(
      "SELECT last_alert_channel_id, last_alert_message_id FROM stream_sources WHERE external_id = '50'",
    ).first<{ last_alert_channel_id: string | null; last_alert_message_id: string | null }>();
    expect(storedOffline).toEqual({
      last_alert_channel_id: null,
      last_alert_message_id: null,
    });
  });
});
