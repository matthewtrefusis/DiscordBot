import type { CompanionAutoModConfig } from "./types.js";

const INVITE_REGEX =
  /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite|dsc\.gg)\/[A-Za-z0-9-]+/i;

const URL_REGEX = /https?:\/\/[^\s<>()]+/gi;

export function formatWelcomeText(
  template: string,
  vars: {
    userId: string;
    username: string;
    serverName: string;
    memberCount: number;
  },
): string {
  return template
    .replaceAll("{user}", `<@${vars.userId}>`)
    .replaceAll("{username}", vars.username)
    .replaceAll("{server}", vars.serverName)
    .replaceAll("{memberCount}", String(vars.memberCount));
}

export function containsDiscordInvite(content: string): boolean {
  return INVITE_REGEX.test(content);
}

export function findDisallowedExternalLink(
  content: string,
  allowedDomains: string[],
): string | null {
  const normalizedAllowed = allowedDomains
    .map((d) => d.trim().toLowerCase().replace(/^www\./, ""))
    .filter(Boolean);

  const matches = content.match(URL_REGEX);
  if (!matches) return null;

  for (const rawUrl of matches) {
    let host: string;
    try {
      host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      continue;
    }
    const allowed = normalizedAllowed.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
    if (!allowed) {
      return host;
    }
  }
  return null;
}

export class SlidingWindowSpamTracker {
  private readonly buckets = new Map<string, number[]>();

  recordAndCheck(
    guildId: string,
    userId: string,
    now: number,
    maxMessages: number,
    intervalSeconds: number,
  ): boolean {
    const key = `${guildId}:${userId}`;
    const windowMs = intervalSeconds * 1000;
    const cutoff = now - windowMs;
    const existing = this.buckets.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);
    recent.push(now);
    this.buckets.set(key, recent);

    if (this.buckets.size > 5000) {
      this.prune(now, windowMs);
    }
    return recent.length >= maxMessages;
  }

  prune(now: number, maxAgeMs = 60_000): void {
    const cutoff = now - maxAgeMs;
    for (const [key, timestamps] of this.buckets.entries()) {
      const kept = timestamps.filter((ts) => ts > cutoff);
      if (kept.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, kept);
      }
    }
  }

  size(): number {
    return this.buckets.size;
  }
}

export type AutoModDecision =
  | { triggered: false }
  | { triggered: true; rule: "invite" | "link" | "spam"; reason: string };

export function evaluateAutoModMessage(params: {
  guildId: string;
  userId: string;
  content: string;
  now: number;
  config: CompanionAutoModConfig;
  spamTracker: SlidingWindowSpamTracker;
}): AutoModDecision {
  const { guildId, userId, content, now, config, spamTracker } = params;
  if (!config.enabled) return { triggered: false };

  if (config.blockInvites && containsDiscordInvite(content)) {
    return {
      triggered: true,
      rule: "invite",
      reason: "Discord invite links are not allowed in this server.",
    };
  }

  if (config.blockLinks) {
    const blockedHost = findDisallowedExternalLink(content, config.allowedDomains);
    if (blockedHost) {
      return {
        triggered: true,
        rule: "link",
        reason: `External link blocked (${blockedHost}).`,
      };
    }
  }

  if (
    config.antiSpamEnabled &&
    spamTracker.recordAndCheck(
      guildId,
      userId,
      now,
      config.spamMaxMessages,
      config.spamIntervalSeconds,
    )
  ) {
    return {
      triggered: true,
      rule: "spam",
      reason: `Sending messages too quickly (${config.spamMaxMessages}+ in ${config.spamIntervalSeconds}s).`,
    };
  }

  return { triggered: false };
}
