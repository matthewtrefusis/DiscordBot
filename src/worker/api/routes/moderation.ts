import { Hono } from "hono";
import type { ModerationAction } from "../../../shared/types";
import {
  deleteModerationCase,
  listModerationCases,
} from "../../db/moderation";
import { requireAuth, requireGuildAdmin, type ApiEnv } from "../middleware";

const VALID_ACTIONS = new Set<ModerationAction>([
  "warn",
  "timeout",
  "untimeout",
  "kick",
  "ban",
  "unban",
  "purge",
]);

export const moderationRoutes = new Hono<ApiEnv>();
moderationRoutes.use("*", requireAuth, requireGuildAdmin);

moderationRoutes.get("/cases", async (c) => {
  const guildId = c.req.param("guildId")!;
  const actionParam = c.req.query("action") as ModerationAction | undefined;
  const targetIdParam = c.req.query("targetId");
  const action =
    actionParam && VALID_ACTIONS.has(actionParam) ? actionParam : undefined;
  const targetId =
    targetIdParam && /^\d{17,20}$/.test(targetIdParam) ? targetIdParam : undefined;

  const cases = await listModerationCases(c.env.DB, guildId, {
    action,
    targetId,
  });
  return c.json({ cases });
});

moderationRoutes.delete("/cases/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const deleted = await deleteModerationCase(c.env.DB, guildId, id);
  if (!deleted) return c.json({ error: "Moderation case not found." }, 404);
  return c.json({ ok: true });
});
