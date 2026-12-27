import { Database, Radio, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { DiscordPreview } from "../components/DiscordPreview";

export function LandingPage({
  oauthConfigured,
  authError,
}: {
  oauthConfigured: boolean;
  authError: boolean;
}) {
  return (
    <div className="landing-shell">
      <header className="landing-nav">
        <div className="row">
          <div className="brand-mark">
            <Zap size={18} />
          </div>
          <div>
            <div className="brand-title">Matthew's Bot</div>
            <span className="brand-sub">Discord Control Deck</span>
          </div>
        </div>
        <a href="/api/auth/login" className="btn btn-discord btn-sm">
          Log in with Discord
        </a>
      </header>

      <section className="hero-grid">
        <div>
          <h1 className="hero-title">
            Your entire Discord bot, rebuilt lean and fast.
          </h1>
          <p className="hero-copy">
            Stream alerts for YouTube and Twitch, multi-category support tickets
            with Discord-native transcripts, native polls, moderation case
            tracking, rich embed scheduling, role panels, FAQs, and custom slash
            commands — running on Cloudflare Workers with zero KV storage.
          </p>

          <div className="row">
            <a href="/api/auth/login" className="btn btn-discord btn-lg">
              Log in with Discord
            </a>
            <a href="#features" className="btn btn-secondary btn-lg">
              Explore modules
            </a>
          </div>

          {authError ? (
            <div className="notice-box" role="alert">
              Discord login could not be completed. Please try again or verify
              your OAuth2 redirect URL matches{" "}
              <code className="mono">/api/auth/callback</code>.
            </div>
          ) : null}

          {!oauthConfigured ? (
            <div className="notice-box" role="alert">
              <strong>Setup needed:</strong> Add{" "}
              <code className="mono">DISCORD_CLIENT_ID</code> and{" "}
              <code className="mono">DISCORD_CLIENT_SECRET</code> Worker secrets
              to enable Discord OAuth2 sign-in.
            </div>
          ) : null}
        </div>

        <div className="stack-md">
          <DiscordPreview
            content="@[Stream Squad] 🔴 **NovaPlays** is live on Twitch!"
            embed={{
              authorName: "LIVE ON TWITCH",
              title: "Late-Night Ranked Climb w/ Viewers",
              url: "https://www.twitch.tv",
              description: "Hop in chat — custom matches start at 9:00 PM UTC.",
              color: 0x9146ff,
              timestamp: true,
              buttonLabel: "Watch on Twitch",
              buttonUrl: "https://www.twitch.tv",
            }}
          />
          <DiscordPreview
            embed={{
              title: "Support Ticket Panel",
              description:
                "Need help with perks, events, or a report? Pick a category below to open a private channel with staff.",
              color: 0x6366f1,
              footerText: "Transcripts upload straight to Discord on close.",
            }}
            buttons={[
              { label: "General", emoji: "💬", style: 1 },
              { label: "Collab", emoji: "🤝", style: 2 },
              { label: "Appeal", emoji: "⚖️", style: 4 },
            ]}
          />
        </div>
      </section>

      <section id="features" className="grid-4">
        <div className="card stack-sm">
          <Radio size={20} color="#9146ff" />
          <h3 className="card-title">Stream & Video Alerts</h3>
          <p className="card-desc">
            Reuses your YouTube and Twitch API keys with custom templates, role
            pings, pause/resume, and duplicate VOD suppression.
          </p>
        </div>

        <div className="card stack-sm">
          <ShieldCheck size={20} color="#6366f1" />
          <h3 className="card-title">Tickets & Moderation</h3>
          <p className="card-desc">
            Stateless ticket panels, modal forms, claim/close buttons, message
            context-menu reporting, and rolling 30-day mod cases.
          </p>
        </div>

        <div className="card stack-sm">
          <Sparkles size={20} color="#8b5cf6" />
          <h3 className="card-title">Embeds & Community</h3>
          <p className="card-desc">
            Visual embed composer with live preview, scheduled posts, role
            button panels, searchable FAQs, and custom slash commands.
          </p>
        </div>

        <div className="card stack-sm">
          <Database size={20} color="#22c55e" />
          <h3 className="card-title">Zero KV · Minimal D1</h3>
          <p className="card-desc">
            Stateless encrypted OAuth cookies, Edge Cache metadata, Discord
            file transcripts, strict row caps, and automatic daily pruning.
          </p>
        </div>
      </section>
    </div>
  );
}
