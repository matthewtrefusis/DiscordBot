import { Hono } from "hono";
import type { ReportStatus } from "../../../shared/types";
import { reportUpdateSchema } from "../../../shared/validation";
import { listReports, updateReportStatus } from "../../db/reports";
import { editChannelMessage } from "../../lib/discord-api";
import { formatReportEmbed } from "../../lib/discord-format";
import {
  formatZodError,
  requireAuth,
  requireGuildAdmin,
  type ApiEnv,
} from "../middleware";

export const reportsRoutes = new Hono<ApiEnv>();
reportsRoutes.use("*", requireAuth, requireGuildAdmin);

reportsRoutes.get("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const statusParam = c.req.query("status");
  const status =
    statusParam === "open" ||
    statusParam === "reviewing" ||
    statusParam === "resolved" ||
    statusParam === "dismissed"
      ? (statusParam as ReportStatus)
      : undefined;
  const reports = await listReports(c.env.DB, guildId, status);
  return c.json({ reports });
});

reportsRoutes.patch("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const session = c.get("session");
  const raw = await c.req.json().catch(() => null);
  const parsed = reportUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }

  const report = await updateReportStatus(c.env.DB, guildId, id, {
    status: parsed.data.status,
    moderatorId: session.u.id,
    moderatorNote: parsed.data.moderatorNote,
  });
  if (!report) return c.json({ error: "Report not found." }, 404);

  if (
    c.env.DISCORD_BOT_TOKEN &&
    report.alertChannelId &&
    report.alertMessageId
  ) {
    await editChannelMessage(
      c.env.DISCORD_BOT_TOKEN,
      report.alertChannelId,
      report.alertMessageId,
      formatReportEmbed(report) as unknown as Record<string, unknown>,
    ).catch(() => {});
  }

  return c.json({ report });
});
