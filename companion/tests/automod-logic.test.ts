import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SlidingWindowSpamTracker,
  containsDiscordInvite,
  evaluateAutoModMessage,
  findDisallowedExternalLink,
  formatWelcomeText,
} from "../src/automod-logic.js";
import { DEFAULT_GUILD_CONFIG } from "../src/types.js";

describe("Companion Welcome & AutoMod Logic", () => {
  it("interpolates welcome and goodbye placeholders", () => {
    const out = formatWelcomeText(
      "Welcome {user} ({username}) to **{server}**! Member #{memberCount}.",
      {
        userId: "123456789012345678",
        username: "Matthew",
        serverName: "Creator Lounge",
        memberCount: 42,
      },
    );
    assert.equal(
      out,
      "Welcome <@123456789012345678> (Matthew) to **Creator Lounge**! Member #42.",
    );
  });

  it("detects Discord invite links across domains", () => {
    assert.equal(containsDiscordInvite("Join https://discord.gg/abc123!"), true);
    assert.equal(containsDiscordInvite("check discord.com/invite/my-server"), true);
    assert.equal(containsDiscordInvite("old discordapp.com/invite/test"), true);
    assert.equal(containsDiscordInvite("short dsc.gg/cool"), true);
    assert.equal(containsDiscordInvite("normal message with no invite"), false);
  });

  it("blocks disallowed external links while allowing exact domains and subdomains", () => {
    const allowed = ["youtube.com", "youtu.be", "twitch.tv"];
    assert.equal(findDisallowedExternalLink("https://www.youtube.com/watch?v=1", allowed), null);
    assert.equal(findDisallowedExternalLink("https://clips.twitch.tv/clip", allowed), null);
    assert.equal(findDisallowedExternalLink("https://youtu.be/abc", allowed), null);
    assert.equal(findDisallowedExternalLink("https://evil-youtube.com/phish", allowed), "evil-youtube.com");
    assert.equal(findDisallowedExternalLink("https://spam.example.org/drop", allowed), "spam.example.org");
  });

  it("tracks sliding-window spam per guild and user, expires windows, and prunes cleanly", () => {
    const tracker = new SlidingWindowSpamTracker();
    const t0 = 1_000_000;

    assert.equal(tracker.recordAndCheck("g1", "u1", t0, 3, 5), false);
    assert.equal(tracker.recordAndCheck("g1", "u1", t0 + 1000, 3, 5), false);
    // Different guild or user does not collide
    assert.equal(tracker.recordAndCheck("g2", "u1", t0 + 1500, 3, 5), false);
    assert.equal(tracker.recordAndCheck("g1", "u2", t0 + 1500, 3, 5), false);
    // Third message in same guild/user within 5s triggers spam
    assert.equal(tracker.recordAndCheck("g1", "u1", t0 + 2000, 3, 5), true);

    // After window expires, count resets
    assert.equal(tracker.recordAndCheck("g1", "u1", t0 + 10_000, 3, 5), false);

    tracker.prune(t0 + 120_000, 60_000);
    assert.equal(tracker.size(), 0);
  });

  it("evaluates AutoMod rules in order and respects master enable switch", () => {
    const tracker = new SlidingWindowSpamTracker();
    const base = { ...DEFAULT_GUILD_CONFIG.automod };

    assert.deepEqual(
      evaluateAutoModMessage({
        guildId: "g1",
        userId: "u1",
        content: "https://discord.gg/spam",
        now: 1000,
        config: { ...base, enabled: false },
        spamTracker: tracker,
      }),
      { triggered: false },
    );

    const inviteHit = evaluateAutoModMessage({
      guildId: "g1",
      userId: "u1",
      content: "Join https://discord.gg/spam",
      now: 1000,
      config: { ...base, enabled: true, blockInvites: true },
      spamTracker: tracker,
    });
    assert.equal(inviteHit.triggered, true);
    if (inviteHit.triggered) assert.equal(inviteHit.rule, "invite");

    const linkHit = evaluateAutoModMessage({
      guildId: "g1",
      userId: "u2",
      content: "Check https://sketchy.example/free",
      now: 1000,
      config: { ...base, enabled: true, blockInvites: false, blockLinks: true },
      spamTracker: tracker,
    });
    assert.equal(linkHit.triggered, true);
    if (linkHit.triggered) assert.equal(linkHit.rule, "link");
  });
});
