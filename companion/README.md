# Matthew's Bot — Oracle Always Free Gateway Companion

A lightweight, outbound-only **Discord Gateway** service that pairs with your Cloudflare Worker (`discordbot`) in a **hybrid** architecture:

- **Cloudflare Worker (unchanged)**: Fast edge web dashboard, slash/button interactions, tickets + Discord `.md` transcripts, YouTube/Twitch stream polling, scheduled announcements, minimal D1 storage, **zero KV**.
- **OCI Always Free VM (`companion/`)**: Persistent Discord WebSocket connection for features HTTP-only Workers cannot handle:
  - **Always-Online Status & Custom Presence** (`online` / `idle` / `dnd` + `Playing` / `Watching` / `Listening` / `Competing`)
  - **Welcome / Goodbye Messages & Auto-Roles** (up to 5 roles on join, text or embed welcome)
  - **Real-Time AutoMod** (sliding-window anti-spam with optional timeouts, Discord invite blocker, external link allowlist, logs straight to your Discord mod-log channel with **0 D1 writes**)

Because it only makes **outbound** connections (Discord Gateway WSS + HTTPS polling to your Worker with `ETag` caching), you do **not** need to open any inbound firewall/security-list ports on Oracle Cloud.

---

## 1. Enable Privileged Gateway Intents

In the **Discord Developer Portal → Your App → Bot → Privileged Gateway Intents**, enable:
- **Server Members Intent** (for welcome/goodbye & auto-roles)
- **Message Content Intent** (for real-time AutoMod spam/invite/link detection)

---

## 2. Configure the Shared Sync Secret on Cloudflare

Generate a random secret and add it to your Worker:

```sh
openssl rand -hex 32
npx wrangler secret put COMPANION_SYNC_SECRET
```

Then deploy the Worker with migration `0004_companion_gateway.sql` from the repo root:

```sh
npm run db:migrate:remote
npm run deploy
```

---

## 3. Deploy on Oracle Cloud Always Free (ARM64 or AMD64)

Works on **Ampere A1 (ARM64)** and **AMD E2.1.Micro (1 GB RAM, AMD64)** running Ubuntu 22.04/24.04 or Oracle Linux 8/9.

### Option A: Docker Compose (Recommended)

```sh
git clone https://github.com/matthewtrefusis/DiscordBot.git
cd DiscordBot/companion
cp .env.example .env
nano .env   # fill in DISCORD_BOT_TOKEN, WORKER_BASE_URL, COMPANION_SYNC_SECRET
docker compose up -d --build
docker compose logs -f
```

### Option B: Direct Node.js + systemd (Lowest RAM for 1 GB AMD Micro)

```sh
git clone https://github.com/matthewtrefusis/DiscordBot.git
cd DiscordBot/companion
sudo bash deploy/setup-oci.sh
sudo nano /opt/matthews-bot-companion/.env
sudo systemctl restart matthews-bot-companion
sudo journalctl -u matthews-bot-companion -f
```

---

## Health & Troubleshooting

- **Local health endpoint**: `http://127.0.0.1:3001/healthz` (returns HTTP `200` with RSS memory, ping, guild count, and last sync timestamp when connected).
- **Dashboard heartbeat**: The **Gateway Server** tab flips to **Online** within ~60 seconds of startup (TTL is 3 minutes if stopped).
- **OCI Tips**:
  - If Ampere A1 shows "Out of host capacity" in your home region, AMD `E2.1.Micro` (1 GB RAM) runs this companion comfortably (~80–120 MB RSS with the built-in 256 MB heap cap).
  - Keeping an active Discord Gateway connection + minute heartbeat helps keep the instance active and prevents idle reclamation.

## Local Development

```sh
cd companion
npm install
npm run build
npm test
```
