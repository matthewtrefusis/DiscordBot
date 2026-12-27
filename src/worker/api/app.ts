import { Hono } from "hono";
import type { AppEnv } from "../env";
import { handleDiscordInteractionRequest } from "../discord/router";
import { errorMessage, logError } from "../lib/logger";
import { authRoutes } from "./auth";
import { announcementsRoutes } from "./routes/announcements";
import { appealsRoutes } from "./routes/appeals";
import { companionRoutes } from "./routes/companion";
import { customCommandsRoutes } from "./routes/custom-commands";
import { faqsRoutes } from "./routes/faqs";
import { guildsRoutes } from "./routes/guilds";
import { moderationRoutes } from "./routes/moderation";
import { reportsRoutes } from "./routes/reports";
import { rolePanelsRoutes } from "./routes/role-panels";
import { streamsRoutes } from "./routes/streams";
import { ticketsRoutes } from "./routes/tickets";

export const app = new Hono<{ Bindings: AppEnv }>();

// Keep existing Discord Developer Portal Interactions Endpoint URL working (POST /)
// as well as POST /api/interactions.
app.post("/", (c) =>
  handleDiscordInteractionRequest(c.req.raw, c.env, c.executionCtx),
);
app.post("/api/interactions", (c) =>
  handleDiscordInteractionRequest(c.req.raw, c.env, c.executionCtx),
);

app.get("/api/health", (c) =>
  c.json({ status: "ok", service: "discordbot", storage: "d1-minimal", kv: false }),
);

app.route("/api/auth", authRoutes);
app.route("/api/appeals", appealsRoutes);
app.route("/api/companion", companionRoutes);
app.route("/api/guilds", guildsRoutes);
app.route("/api/guilds/:guildId/streams", streamsRoutes);
app.route("/api/guilds/:guildId/tickets", ticketsRoutes);
app.route("/api/guilds/:guildId/reports", reportsRoutes);
app.route("/api/guilds/:guildId/moderation", moderationRoutes);
app.route("/api/guilds/:guildId/announcements", announcementsRoutes);
app.route("/api/guilds/:guildId/role-panels", rolePanelsRoutes);
app.route("/api/guilds/:guildId/faqs", faqsRoutes);
app.route("/api/guilds/:guildId/custom-commands", customCommandsRoutes);

app.all("/api/*", (c) => c.json({ error: "Not found." }, 404));

// All GET/non-API routes (including GET /) fall through to Workers Static Assets SPA
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

app.onError((error, c) => {
  logError("Unhandled Worker error", {
    path: new URL(c.req.url).pathname,
    method: c.req.method,
    error: errorMessage(error),
  });
  return c.json({ error: "Internal server error." }, 500);
});
