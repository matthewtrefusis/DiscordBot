# PulseBot — Minimal-Storage Discord Bot & Dashboard on Cloudflare Workers

A clean-slate rework of the Discord bot running entirely on **Cloudflare Workers + Workers Static Assets + minimal D1** with **zero Cloudflare KV usage**.

## Architecture

- **Single Worker Deployment (`discordbot`)** using Hono 5, Zod 4, TypeScript, and React 19 (built with Vite 8 and Vanilla CSS).
- **Interactions Endpoint compatibility**: Both `POST /` and `POST /api/interactions` verify Ed25519 signatures and dispatch Discord interactions, so your existing Interactions Endpoint URL continues working unchanged.
- **Zero KV Storage**:
  - Discord OAuth2 sessions are stored inside **AES-256-GCM encrypted `HttpOnly` cookies** derived from `DISCORD_CLIENT_SECRET`.
  - OAuth CSRF `state` uses a short-lived `HttpOnly` cookie compared with constant-time SHA-256 hashing.
  - Short-lived Discord guild/channel/role metadata is cached in free Workers Edge Cache (`caches.default`, 30–60s).
  - The Twitch app access token uses a single overwritten row in D1 `app_state`.
- **Discord-Native Archives & Auto-Pruning D1**:
  - Ticket transcripts are generated as Markdown and uploaded directly to Discord as `.md` file attachments on close (**0 bytes of transcript stored in D1**).
  - Ticket panel deployment and immediate embed sends write **0 D1 rows**.
  - Scheduled announcements are **deleted immediately from D1** after successful delivery.
  - Stream alert history lives directly in Discord (no alert log table).
  - Strict per-guild caps: **10** stream sources, **10** role panels, **50** FAQs, **25** custom commands, **25** pending scheduled posts, **100** reports, **100** moderation cases.
  - Automatic daily prune at **03:00 UTC** removes closed tickets (`>7d`), resolved/dismissed reports (`>14d`), moderation cases (`>30d`), and failed scheduled posts (`>3d`).

## Built-in Commands (8 Total)

All 66 legacy flat commands are replaced with 8 cohesive application commands (plus any per-guild custom commands you create in the dashboard):

| Command | Description |
| --- | --- |
| `/ping` | Bot status, D1 health, and storage mode. |
| `/help` | Dynamic overview of enabled modules, custom commands, and a link to the Web Dashboard. |
| `/stream` | `list`, `test`, `pause`, `resume` (with source autocomplete; Manage Server). |
| `/ticket` | `open`, `close` (uploads `.md` transcript to Discord), `add`, `remove`. |
| `/report` | Submit a report with reason, optional user, and optional message link. |
| `Report Message` | Message context menu (right-click a message → Apps → Report Message) launching a modal. |
| `/mod` | `warn`, `timeout`, `untimeout`, `kick`, `ban`, `unban`, `purge`, `cases` (exact per-action permission checks + rolling 30-day case log). |
| `/faq` | Search and view server FAQs with autocomplete. |

## Web Dashboard

Visit `https://<your-worker-url>/` in a browser and click **Log in with Discord**:

- **Overview**: Module toggles, core channel/role wiring, recent activity, live **Cloudflare Storage Footprint** meter, and one-click **Prune Archived Records**.
- **Stream Alerts**: Default announcement channel/role/template with live Discord preview + add/pause/resume/test/delete YouTube & Twitch sources (seeds initial state so old uploads don't spam).
- **Embed Composer**: Visual embed builder with sticky live dark-mode Discord preview, instant zero-storage send, and ephemeral scheduled queue.
- **Tickets & Mod**: Stateless ticket panel designer, active tickets table with close + Discord transcript upload, report triage queue, and rolling moderation case log.
- **Community Tools**: Role button panel builder & live Discord deploy/sync, FAQ manager, and native guild custom slash command editor (auto-synced with Discord).

## Upgrade / Clean-Slate Setup

### Preserved Resources & Secrets
No existing Cloudflare resource IDs or secret names were changed:
- Worker name: `discordbot`
- D1 database: `discordbot-scheduler` (`f168be31-c218-4b23-a82d-cda2e1f2c09e`)
- `migrations/0001_scheduled_items.sql` is preserved untouched; new schema applies via `migrations/0002_v2_schema.sql`.
- Reused Worker secrets: `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_TOKEN`, `YOUTUBE_API_KEY`, `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`.

*(Optional cleanup after verifying v2: the old KV namespace `FEEDBACK_CONFIG` is no longer bound in `wrangler.jsonc` and can be deleted in the Cloudflare Dashboard whenever you're ready.)*

### 1. Add the 2 new OAuth2 secrets
```sh
npx wrangler secret put DISCORD_CLIENT_ID
npx wrangler secret put DISCORD_CLIENT_SECRET
```

In the **Discord Developer Portal → OAuth2 → Redirects**, add:
```text
https://<your-worker-subdomain>.workers.dev/api/auth/callback
```

### 2. Apply the v2 D1 migration, deploy, and replace slash commands
```sh
npm ci
npm run db:migrate:remote
npm run deploy
cp .env.example .env   # fill in DISCORD_APPLICATION_ID and DISCORD_BOT_TOKEN
npm run register
```

## Local Development & Verification

```sh
npm run types        # regenerate worker-configuration.d.ts from wrangler.jsonc
npm run build        # build React SPA into dist/client + typecheck worker & web
npm run db:migrate:local
npm test             # run Vitest suites in real Miniflare Workers runtime (D1)
npx wrangler deploy --dry-run
```

For local interactive development, copy `.dev.vars.example` to `.dev.vars` (git-ignored) and run:
```sh
npm run build:web && npm run dev:worker
```
