# Matthew's Bot — Minimal-Storage Discord Bot & Dashboard on Cloudflare Workers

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
  - Ticket panel deployment (1–5 category buttons), native `/poll` messages, and immediate embed sends write **0 D1 rows**.
  - Scheduled announcements are **deleted immediately from D1** after successful delivery.
  - Stream alert history lives directly in Discord (no alert log table); live alert message IDs are overwritten in place on `stream_sources` so ended streams can auto-edit to offline.
  - Strict per-guild caps: **10** stream sources, **10** role panels, **50** FAQs, **25** custom commands, **25** pending scheduled posts, **100** reports, **100** moderation cases.
  - Automatic daily prune at **03:00 UTC** removes closed tickets (`>7d`), resolved/dismissed reports (`>14d`), moderation cases (`>30d`), and failed scheduled posts (`>3d`).

## Built-in Commands (9 Total)

All 66 legacy flat commands are replaced with 9 cohesive application commands (plus any per-guild custom commands you create in the dashboard):

| Command | Description |
| --- | --- |
| `/ping` | Bot status, D1 health, and storage mode. |
| `/help` | Dynamic overview of enabled modules, custom commands, and a link to the Web Dashboard. |
| `/stream` | `list`, `test`, `pause`, `resume` (with source autocomplete; Manage Server). |
| `/ticket` | `open`, `close` (uploads `.md` transcript to Discord), `add`, `remove`. |
| `/report` | Submit a report with reason, optional user, and optional message link. |
| `Report Message` | Message context menu (right-click a message → Apps → Report Message) launching a modal. |
| `/mod` | `warn`, `timeout`, `untimeout`, `kick`, `ban`, `unban`, `purge`, `cases` (exact per-action permission checks, optional DM + appeal button, and rolling 30-day case log). |
| `/faq` | Search and view server FAQs with autocomplete. |
| `/poll` | Native Discord poll with 2–10 choices, duration (1–168h), and multiselect (**0 D1 writes**). |

## Web Dashboard

Visit `https://<your-worker-url>/` in a browser and click **Log in with Discord**:

- **Overview**: Module toggles (including Native Polls), core channel/role wiring, **Bot Permissions & Channel Health Check** (verifies required channel permissions + role hierarchy against role panels), recent activity, live **Cloudflare Storage Footprint** meter, one-click **Prune Archived Records**, and **JSON Backup Export / Import** (version 2 config, FAQs, role panels, custom commands).
- **Stream Alerts**: Default announcement channel/role/template with live Discord preview + add/pause/resume/test/delete YouTube & Twitch sources (seeds initial state so old uploads don't spam), **YouTube Shorts filter** (`<=60s`), **Edit alert on offline** (replaces live alert with a `STREAM ENDED` embed), and inline **Edit Overrides** per creator.
- **Embed Composer**: Visual embed builder with 4 one-click **Starter Templates**, sticky live dark-mode Discord preview, instant zero-storage send, and ephemeral scheduled queue.
- **Tickets & Mod**: Stateless **multi-category ticket panel designer** (1–5 buttons with presets and custom slugs), optional **DM Moderated Members** toggle + **Appeal URL** link button, active tickets table with close + Discord transcript upload, moderator-only **Delete Ticket** button, report triage queue, and rolling moderation case log.
- **Community Tools**: Role button panel builder & live Discord deploy/sync, FAQ manager, and native guild custom slash command editor with **variable interpolation** (`{user}`, `{username}`, `{channel}`, `{server}`).
- **Gateway Server (Oracle Always Free)**: Live companion heartbeat card, **Welcome / Goodbye & Auto-Roles**, **Real-Time AutoMod** (anti-spam, invites, link allowlist), and **Global Bot Presence** synced over HTTPS + `ETag` with zero KV and zero open firewall ports (see [companion/README.md](companion/README.md)).

## Upgrade / Clean-Slate Setup

### Preserved Resources & Secrets
No existing Cloudflare resource IDs or secret names were changed:
- Worker name: `discordbot`
- D1 database: `discordbot-scheduler` (`f168be31-c218-4b23-a82d-cda2e1f2c09e`)
- Existing migrations `0001`–`0003` are preserved untouched; the Hybrid OCI companion config adds a single column via `migrations/0004_companion_gateway.sql` (0 new tables).
- Reused Worker secrets: `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_TOKEN`, `YOUTUBE_API_KEY`, `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`.
- Optional secret for the Oracle Always Free companion: `COMPANION_SYNC_SECRET`.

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

### 2. Apply D1 migrations, deploy, and sync slash commands
```sh
npm ci
npm run db:migrate:remote
npm run deploy
cp .env.example .env   # fill in DISCORD_APPLICATION_ID and DISCORD_BOT_TOKEN
npm run register
```

### 3. Optional GitHub Actions Auto-Deploy
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs `npm run build`, `npm test`, and `npx wrangler deploy --dry-run` on every pull request and push to `main`. On pushes to `main` (or manual `workflow_dispatch`), it automatically migrates D1 and deploys when these repository secrets are configured:

| Secret | Required? | Purpose |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Yes (for deploy) | API token with Workers Scripts Edit & D1 Edit permissions. |
| `CLOUDFLARE_ACCOUNT_ID` | Optional | Cloudflare account ID if not inferred automatically. |
| `DISCORD_APPLICATION_ID` | Optional | Enables automatic global command sync (`register-commands.mjs`). |
| `DISCORD_BOT_TOKEN` | Optional | Used with `DISCORD_APPLICATION_ID` for automatic command sync. |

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
