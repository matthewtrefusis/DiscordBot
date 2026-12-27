import {
  DEFAULT_STREAM_ALERT_TEMPLATE,
  DEFAULT_STREAM_VIDEO_TEMPLATE,
} from "../../shared/discord-constants";
import type { StreamPlatform, StreamSource } from "../../shared/types";
import { getAppState, setAppState } from "../db/app-state";
import { getGuildConfig } from "../db/guilds";
import { listActiveStreamSources, updateStreamPollState } from "../db/streams";
import type { AppEnv } from "../env";
import { editChannelMessage, sendChannelMessage } from "../lib/discord-api";
import { renderStreamAlertTemplate } from "../lib/discord-format";
import { errorMessage, logError, logInfo } from "../lib/logger";

const STREAM_POLL_INTERVAL_MINUTES = 5;
const TWITCH_TOKEN_KEY = "twitch_token";

export type ParsedStreamInput =
  | {
      platform: "youtube";
      kind: "id" | "handle" | "username";
      value: string;
      canonicalUrl: string;
    }
  | {
      platform: "twitch";
      login: string;
      canonicalUrl: string;
    };

export function parseStreamUrl(
  rawInput: string,
  platformHint?: StreamPlatform,
): ParsedStreamInput {
  const input = rawInput.trim();
  if (!input) {
    throw new Error("Enter a YouTube or Twitch channel URL or handle.");
  }

  // Handle bare @handle as YouTube handle
  if (/^@[A-Za-z0-9._-]{2,60}$/.test(input)) {
    const handle = input.slice(1);
    return {
      platform: "youtube",
      kind: "handle",
      value: handle,
      canonicalUrl: `https://www.youtube.com/@${handle}`,
    };
  }

  // Handle bare YouTube channel ID
  if (/^UC[A-Za-z0-9_-]{22}$/.test(input)) {
    return {
      platform: "youtube",
      kind: "id",
      value: input,
      canonicalUrl: `https://www.youtube.com/channel/${input}`,
    };
  }

  // Try parsing as URL
  if (/^https?:\/\//i.test(input)) {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      throw new Error("Invalid URL format.");
    }
    const host = url.hostname.toLowerCase().replace(/^www\.|^m\./, "");
    const parts = url.pathname.split("/").filter(Boolean);

    if (host === "youtube.com") {
      if (parts[0]?.startsWith("@") && parts[0].length > 1) {
        const handle = parts[0].slice(1);
        return {
          platform: "youtube",
          kind: "handle",
          value: handle,
          canonicalUrl: `https://www.youtube.com/@${handle}`,
        };
      }
      if (parts[0] === "channel" && parts[1] && /^UC[A-Za-z0-9_-]{22}$/.test(parts[1])) {
        return {
          platform: "youtube",
          kind: "id",
          value: parts[1],
          canonicalUrl: `https://www.youtube.com/channel/${parts[1]}`,
        };
      }
      if (parts[0] === "user" && parts[1]) {
        return {
          platform: "youtube",
          kind: "username",
          value: parts[1],
          canonicalUrl: `https://www.youtube.com/user/${parts[1]}`,
        };
      }
      throw new Error("Use a YouTube /@handle, /channel/UC..., or /user/name URL.");
    }

    if (host === "twitch.tv") {
      const login = parts[0]?.toLowerCase();
      if (!login || !/^[a-z0-9_]{3,25}$/.test(login)) {
        throw new Error("Use a valid Twitch URL like https://www.twitch.tv/username.");
      }
      return {
        platform: "twitch",
        login,
        canonicalUrl: `https://www.twitch.tv/${login}`,
      };
    }

    throw new Error("Only YouTube and Twitch URLs are supported.");
  }

  // Fallback bare username
  if (platformHint === "youtube") {
    return {
      platform: "youtube",
      kind: "handle",
      value: input,
      canonicalUrl: `https://www.youtube.com/@${input}`,
    };
  }
  const login = input.toLowerCase();
  if (!/^[a-z0-9_]{3,25}$/.test(login)) {
    throw new Error("Enter a valid Twitch username or full YouTube/Twitch URL.");
  }
  return {
    platform: "twitch",
    login,
    canonicalUrl: `https://www.twitch.tv/${login}`,
  };
}

interface StreamActivity {
  liveStream: { id: string; title: string; url: string } | null;
  videos: Array<{
    id: string;
    title: string;
    url: string;
    createdAt?: number;
    durationSeconds?: number;
    isLive: boolean;
    isLiveArchive: boolean;
    streamId?: string;
  }>;
}

export function parseIsoDurationSeconds(iso: string | undefined): number | null {
  if (!iso) return null;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = match[2] ? Number(match[2]) : 0;
  const seconds = match[3] ? Number(match[3]) : 0;
  return hours * 3600 + minutes * 60 + seconds;
}

async function readJson<T>(response: Response, label: string): Promise<T> {
  if (!response.ok) {
    throw new Error(`${label} returned HTTP ${response.status}.`);
  }
  return (await response.json()) as T;
}

async function getTwitchToken(env: AppEnv): Promise<string> {
  if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) {
    throw new Error("Twitch client credentials are not configured.");
  }
  const cached = await getAppState(env.DB, TWITCH_TOKEN_KEY);
  if (cached) {
    return cached;
  }

  const response = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.TWITCH_CLIENT_ID,
      client_secret: env.TWITCH_CLIENT_SECRET,
      grant_type: "client_credentials",
    }),
  });
  const data = await readJson<{ access_token?: string; expires_in?: number }>(
    response,
    "Twitch token request",
  );
  if (
    typeof data.access_token !== "string" ||
    typeof data.expires_in !== "number" ||
    data.expires_in <= 0
  ) {
    throw new Error("Twitch returned an invalid access token.");
  }
  const expiresAt = Date.now() + Math.max(60, data.expires_in - 60) * 1000;
  await setAppState(env.DB, TWITCH_TOKEN_KEY, data.access_token, expiresAt);
  return data.access_token;
}

async function fetchYouTubeActivity(
  apiKey: string,
  uploadsPlaylistId: string,
): Promise<StreamActivity> {
  const playlistUrl = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
  playlistUrl.searchParams.set("part", "contentDetails");
  playlistUrl.searchParams.set("playlistId", uploadsPlaylistId);
  playlistUrl.searchParams.set("maxResults", "15");
  playlistUrl.searchParams.set("key", apiKey);

  const playlistData = await readJson<{
    items?: Array<{
      contentDetails?: { videoId?: string; videoPublishedAt?: string };
    }>;
  }>(await fetch(playlistUrl), "YouTube playlistItems");

  const entries = (playlistData.items ?? [])
    .flatMap((item) => {
      const id = item.contentDetails?.videoId;
      if (!id) return [];
      const ts = item.contentDetails?.videoPublishedAt
        ? Date.parse(item.contentDetails.videoPublishedAt)
        : NaN;
      return [{ id, createdAt: Number.isFinite(ts) ? ts : undefined }];
    })
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

  if (entries.length === 0) {
    return { liveStream: null, videos: [] };
  }

  const videosUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
  videosUrl.searchParams.set("part", "snippet,liveStreamingDetails,contentDetails");
  videosUrl.searchParams.set("id", entries.map((e) => e.id).join(","));
  videosUrl.searchParams.set("key", apiKey);

  type YouTubeVideoItem = {
    id?: string;
    snippet?: { title?: string; liveBroadcastContent?: string };
    contentDetails?: { duration?: string };
    liveStreamingDetails?: Record<string, unknown>;
  };

  const videosData = await readJson<{ items?: YouTubeVideoItem[] }>(
    await fetch(videosUrl),
    "YouTube videos",
  );

  const byId = new Map(
    (videosData.items ?? [])
      .filter((item): item is YouTubeVideoItem & { id: string } => typeof item.id === "string")
      .map((item) => [item.id, item]),
  );

  const videos: StreamActivity["videos"] = [];
  for (const entry of entries) {
    const item = byId.get(entry.id);
    const title = item?.snippet?.title;
    if (!item || !title) continue;
    const durationSeconds = parseIsoDurationSeconds(item.contentDetails?.duration);
    videos.push({
      id: entry.id,
      title,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(entry.id)}`,
      createdAt: entry.createdAt,
      ...(durationSeconds !== null ? { durationSeconds } : {}),
      isLive: item.snippet?.liveBroadcastContent === "live",
      isLiveArchive: Boolean(item.liveStreamingDetails),
    });
  }

  const live = videos.find((v) => v.isLive);
  return {
    liveStream: live ? { id: live.id, title: live.title, url: live.url } : null,
    videos,
  };
}

async function fetchTwitchActivity(
  env: AppEnv,
  externalId: string,
  handle: string,
): Promise<StreamActivity> {
  if (!env.TWITCH_CLIENT_ID) {
    throw new Error("Twitch client ID is not configured.");
  }
  const token = await getTwitchToken(env);
  const headers = {
    "Client-Id": env.TWITCH_CLIENT_ID,
    Authorization: `Bearer ${token}`,
  };

  const streamsUrl = new URL("https://api.twitch.tv/helix/streams");
  streamsUrl.searchParams.set("user_id", externalId);

  const videosUrl = new URL("https://api.twitch.tv/helix/videos");
  videosUrl.searchParams.set("user_id", externalId);
  videosUrl.searchParams.set("type", "archive");
  videosUrl.searchParams.set("sort", "time");
  videosUrl.searchParams.set("first", "15");

  const [streamsRes, videosRes] = await Promise.all([
    fetch(streamsUrl, { headers }),
    fetch(videosUrl, { headers }),
  ]);

  const [streamsData, videosData] = await Promise.all([
    readJson<{ data?: Array<{ id?: string; title?: string }> }>(streamsRes, "Twitch streams"),
    readJson<{
      data?: Array<{
        id?: string;
        title?: string;
        url?: string;
        published_at?: string;
        created_at?: string;
        stream_id?: string;
      }>;
    }>(videosRes, "Twitch videos"),
  ]);

  const stream = streamsData.data?.[0];
  const liveStream =
    stream?.id && stream?.title
      ? {
          id: stream.id,
          title: stream.title,
          url: `https://www.twitch.tv/${encodeURIComponent(handle)}`,
        }
      : null;

  const videos: StreamActivity["videos"] = [];
  for (const video of videosData.data ?? []) {
    if (!video.id || !video.title || !video.url) continue;
    const rawDate = video.published_at ?? video.created_at;
    const ts = rawDate ? Date.parse(rawDate) : NaN;
    videos.push({
      id: video.id,
      title: video.title,
      url: video.url,
      createdAt: Number.isFinite(ts) ? ts : undefined,
      isLive: false,
      isLiveArchive: true,
      streamId: video.stream_id,
    });
  }

  return { liveStream, videos };
}

export interface ResolvedStreamSource {
  platform: StreamPlatform;
  externalId: string;
  handle: string;
  displayName: string;
  channelUrl: string;
  uploadsPlaylistId: string | null;
  lastLiveId: string | null;
  lastVideoId: string | null;
}

export async function resolveStreamSource(
  env: AppEnv,
  rawInput: string,
  platformHint?: StreamPlatform,
): Promise<ResolvedStreamSource> {
  const parsed = parseStreamUrl(rawInput, platformHint);

  if (parsed.platform === "youtube") {
    if (!env.YOUTUBE_API_KEY) {
      throw new Error("YOUTUBE_API_KEY secret is not configured.");
    }
    const url = new URL("https://www.googleapis.com/youtube/v3/channels");
    url.searchParams.set("part", "snippet,contentDetails");
    url.searchParams.set("key", env.YOUTUBE_API_KEY);
    url.searchParams.set(
      parsed.kind === "id"
        ? "id"
        : parsed.kind === "handle"
          ? "forHandle"
          : "forUsername",
      parsed.value,
    );

    const data = await readJson<{
      items?: Array<{
        id?: string;
        snippet?: { title?: string; customUrl?: string };
        contentDetails?: { relatedPlaylists?: { uploads?: string } };
      }>;
    }>(await fetch(url), "YouTube channel lookup");

    const channel = data.items?.[0];
    const externalId = channel?.id;
    const displayName = channel?.snippet?.title;
    const uploadsPlaylistId = channel?.contentDetails?.relatedPlaylists?.uploads;
    if (!externalId || !displayName || !uploadsPlaylistId) {
      throw new Error("YouTube could not find a channel matching that URL or handle.");
    }

    // Seed initial state so newly added channels don't spam existing uploads
    let lastLiveId: string | null = null;
    let lastVideoId: string | null = null;
    try {
      const activity = await fetchYouTubeActivity(env.YOUTUBE_API_KEY, uploadsPlaylistId);
      lastLiveId = activity.liveStream?.id ?? null;
      lastVideoId = activity.videos[0]?.id ?? null;
    } catch {
      // Leave null if initial snapshot fails
    }

    return {
      platform: "youtube",
      externalId,
      handle: channel.snippet?.customUrl ?? parsed.value,
      displayName,
      channelUrl: parsed.canonicalUrl,
      uploadsPlaylistId,
      lastLiveId,
      lastVideoId,
    };
  }

  if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) {
    throw new Error("Twitch client credentials are not configured.");
  }
  const token = await getTwitchToken(env);
  const url = new URL("https://api.twitch.tv/helix/users");
  url.searchParams.set("login", parsed.login);

  const data = await readJson<{
    data?: Array<{ id?: string; login?: string; display_name?: string }>;
  }>(
    await fetch(url, {
      headers: {
        "Client-Id": env.TWITCH_CLIENT_ID,
        Authorization: `Bearer ${token}`,
      },
    }),
    "Twitch channel lookup",
  );

  const user = data.data?.[0];
  if (!user?.id || !user?.login || !user?.display_name) {
    throw new Error("Twitch could not find a channel matching that URL or username.");
  }

  let lastLiveId: string | null = null;
  let lastVideoId: string | null = null;
  try {
    const activity = await fetchTwitchActivity(env, user.id, user.login);
    lastLiveId = activity.liveStream?.id ?? null;
    lastVideoId = activity.videos[0]?.id ?? null;
  } catch {
    // Leave null if initial snapshot fails
  }

  return {
    platform: "twitch",
    externalId: user.id,
    handle: user.login,
    displayName: user.display_name,
    channelUrl: `https://www.twitch.tv/${user.login}`,
    uploadsPlaylistId: null,
    lastLiveId,
    lastVideoId,
  };
}

export function buildStreamAlertPayload(params: {
  source: Pick<
    StreamSource,
    "platform" | "displayName" | "channelUrl" | "customTemplate" | "mentionRoleId"
  >;
  defaultTemplate: string | null;
  defaultRoleId: string | null;
  type: "live" | "video" | "test";
  title: string;
  url: string;
}): Record<string, unknown> {
  const platformLabel = params.source.platform === "youtube" ? "YouTube" : "Twitch";
  const color = params.source.platform === "youtube" ? 0xff3d3d : 0x9146ff;
  const roleId = params.source.mentionRoleId ?? params.defaultRoleId;
  const template =
    params.source.customTemplate ||
    params.defaultTemplate ||
    (params.type === "video"
      ? DEFAULT_STREAM_VIDEO_TEMPLATE
      : DEFAULT_STREAM_ALERT_TEMPLATE);

  const rendered = renderStreamAlertTemplate(template, {
    creator: params.source.displayName,
    title: params.title,
    url: params.url,
    platform: platformLabel,
    type:
      params.type === "live"
        ? "live stream"
        : params.type === "test"
          ? "test alert"
          : params.source.platform === "twitch"
            ? "VOD"
            : "video",
  });

  const mentionPrefix = roleId && params.type !== "test" ? `<@&${roleId}> ` : "";
  const badge =
    params.type === "live"
      ? `LIVE ON ${platformLabel.toUpperCase()}`
      : params.type === "test"
        ? `TEST ALERT · ${platformLabel.toUpperCase()}`
        : `NEW ${platformLabel.toUpperCase()} ${params.source.platform === "twitch" ? "VOD" : "UPLOAD"}`;

  return {
    content: `${mentionPrefix}${rendered}`.slice(0, 2000),
    embeds: [
      {
        author: { name: badge },
        title: params.title.slice(0, 256),
        url: params.url,
        description: `**${params.source.displayName}** on ${platformLabel}`,
        color,
        timestamp: new Date().toISOString(),
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: params.type === "video" ? "Watch Now" : `Watch on ${platformLabel}`,
            url: params.url,
          },
        ],
      },
    ],
    allowed_mentions:
      roleId && params.type !== "test" ? { parse: [], roles: [roleId] } : { parse: [] },
  };
}

export async function sendStreamTestAlert(
  env: AppEnv,
  guildId: string,
  source?: StreamSource | null,
): Promise<string> {
  if (!env.DISCORD_BOT_TOKEN) {
    throw new Error("DISCORD_BOT_TOKEN is not configured.");
  }
  const config = await getGuildConfig(env.DB, guildId);
  const targetChannelId =
    source?.targetChannelId ?? config.streamDefaultChannelId;
  if (!targetChannelId) {
    throw new Error("No announcement channel configured for stream alerts.");
  }

  const fakeSource = source ?? {
    platform: "twitch" as const,
    displayName: "Your Channel",
    channelUrl: "https://www.twitch.tv",
    customTemplate: null,
    mentionRoleId: null,
  };

  await sendChannelMessage(
    env.DISCORD_BOT_TOKEN,
    targetChannelId,
    buildStreamAlertPayload({
      source: fakeSource,
      defaultTemplate: config.streamDefaultTemplate,
      defaultRoleId: config.streamDefaultRoleId,
      type: "test",
      title: "Stream Alert Configuration Test",
      url: fakeSource.channelUrl,
    }),
  );

  return targetChannelId;
}

export function buildStreamEndedPayload(
  source: Pick<StreamSource, "platform" | "displayName" | "channelUrl">,
): Record<string, unknown> {
  const platformLabel = source.platform === "youtube" ? "YouTube" : "Twitch";
  return {
    content: "",
    embeds: [
      {
        author: { name: `STREAM ENDED · ${platformLabel.toUpperCase()}` },
        title: `${source.displayName} is now offline`,
        url: source.channelUrl,
        description: "Thanks for watching! Check the channel for VODs and future streams.",
        color: 0x64748b,
        timestamp: new Date().toISOString(),
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: `Visit ${platformLabel}`,
            url: source.channelUrl,
          },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

export async function processStreamPolls(
  env: AppEnv,
  scheduledTime: number,
  options?: { force?: boolean },
): Promise<{ checked: number; alertsSent: number }> {
  if (!env.DISCORD_BOT_TOKEN) {
    return { checked: 0, alertsSent: 0 };
  }
  const minute = Math.floor(scheduledTime / 60_000);
  if (!options?.force && minute % STREAM_POLL_INTERVAL_MINUTES !== 0) {
    return { checked: 0, alertsSent: 0 };
  }

  const sources = await listActiveStreamSources(env.DB);
  if (sources.length === 0) {
    return { checked: 0, alertsSent: 0 };
  }

  const configCache = new Map<string, Awaited<ReturnType<typeof getGuildConfig>>>();
  let checked = 0;
  let alertsSent = 0;

  for (const source of sources) {
    try {
      let config = configCache.get(source.guildId);
      if (!config) {
        config = await getGuildConfig(env.DB, source.guildId);
        configCache.set(source.guildId, config);
      }
      if (!config.modules.streams) continue;
      const targetChannelId = source.targetChannelId ?? config.streamDefaultChannelId;
      if (!targetChannelId) continue;

      let activity: StreamActivity;
      if (source.platform === "youtube") {
        if (!env.YOUTUBE_API_KEY || !source.uploadsPlaylistId) continue;
        activity = await fetchYouTubeActivity(
          env.YOUTUBE_API_KEY,
          source.uploadsPlaylistId,
        );
      } else {
        if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) continue;
        activity = await fetchTwitchActivity(env, source.externalId, source.handle);
      }

      checked += 1;
      let nextLiveId = source.lastLiveId;
      let nextVideoId = source.lastVideoId;
      let nextAlertChannelId = source.lastAlertChannelId;
      let nextAlertMessageId = source.lastAlertMessageId;

      if (activity.liveStream && activity.liveStream.id !== source.lastLiveId) {
        if (source.notifyLive) {
          const posted = await sendChannelMessage(
            env.DISCORD_BOT_TOKEN,
            targetChannelId,
            buildStreamAlertPayload({
              source,
              defaultTemplate: config.streamDefaultTemplate,
              defaultRoleId: config.streamDefaultRoleId,
              type: "live",
              title: activity.liveStream.title,
              url: activity.liveStream.url,
            }),
          );
          nextAlertChannelId = targetChannelId;
          nextAlertMessageId = posted?.id ?? null;
          alertsSent += 1;
        }
        nextLiveId = activity.liveStream.id;
      } else if (
        !activity.liveStream &&
        source.lastAlertChannelId &&
        source.lastAlertMessageId
      ) {
        if (source.editOnOffline) {
          await editChannelMessage(
            env.DISCORD_BOT_TOKEN,
            source.lastAlertChannelId,
            source.lastAlertMessageId,
            buildStreamEndedPayload(source),
          ).catch((err) => {
            logError("Failed to edit ended stream alert", {
              sourceId: source.id,
              messageId: source.lastAlertMessageId,
              error: errorMessage(err),
            });
          });
        }
        nextAlertChannelId = null;
        nextAlertMessageId = null;
      }

      const newestVideo = activity.videos[0];
      if (newestVideo && newestVideo.id !== source.lastVideoId) {
        // Suppress Twitch archive VODs matching the live stream we already announced,
        // and YouTube live streams/recordings already covered by live notifications.
        const isDuplicateLive =
          source.platform === "twitch"
            ? Boolean(newestVideo.streamId && newestVideo.streamId === nextLiveId)
            : newestVideo.isLive || newestVideo.isLiveArchive;

        const isFilteredShort =
          source.platform === "youtube" &&
          source.excludeShorts &&
          !newestVideo.isLive &&
          newestVideo.durationSeconds !== undefined &&
          newestVideo.durationSeconds <= 60;

        if (source.notifyVideos && !isDuplicateLive && !isFilteredShort) {
          await sendChannelMessage(
            env.DISCORD_BOT_TOKEN,
            targetChannelId,
            buildStreamAlertPayload({
              source,
              defaultTemplate: config.streamDefaultTemplate,
              defaultRoleId: config.streamDefaultRoleId,
              type: "video",
              title: newestVideo.title,
              url: newestVideo.url,
            }),
          );
          alertsSent += 1;
        }
        nextVideoId = newestVideo.id;
      }

      await updateStreamPollState(env.DB, source.id, {
        lastLiveId: nextLiveId,
        lastVideoId: nextVideoId,
        lastAlertChannelId: nextAlertChannelId,
        lastAlertMessageId: nextAlertMessageId,
        lastCheckedAt: scheduledTime,
      });
    } catch (error) {
      logError("Stream poll failed for source", {
        sourceId: source.id,
        guildId: source.guildId,
        platform: source.platform,
        error: errorMessage(error),
      });
    }
  }

  if (checked > 0) {
    logInfo("Stream poll cycle complete", { checked, alertsSent });
  }
  return { checked, alertsSent };
}
