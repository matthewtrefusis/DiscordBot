import { Hono } from "hono";
import type { TicketStatus } from "../../../shared/types";
import { ticketPanelDeploySchema } from "../../../shared/validation";
import { getTicketById, listTickets } from "../../db/tickets";
import { sendChannelMessage } from "../../lib/discord-api";
import { formatTicketPanelMessage } from "../../lib/discord-format";
import { errorMessage } from "../../lib/logger";
import { closeTicketChannel, deleteTicketChannel } from "../../services/ticket-service";
import {
  formatZodError,
  requireAuth,
  requireGuildAdmin,
  type ApiEnv,
} from "../middleware";

export const ticketsRoutes = new Hono<ApiEnv>();
ticketsRoutes.use("*", requireAuth, requireGuildAdmin);

// Stateless panel deployment: posts directly to Discord, zero D1 rows created!
ticketsRoutes.post("/panels/deploy", async (c) => {
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "DISCORD_BOT_TOKEN is not configured." }, 503);
  }
  const raw = await c.req.json().catch(() => null);
  const parsed = ticketPanelDeploySchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  try {
    const posted = await sendChannelMessage(
      c.env.DISCORD_BOT_TOKEN,
      parsed.data.channelId,
      formatTicketPanelMessage(parsed.data),
    );
    return c.json({ ok: true, messageId: posted.id, channelId: parsed.data.channelId });
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 502);
  }
});

ticketsRoutes.get("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const statusParam = c.req.query("status");
  const status =
    statusParam === "open" || statusParam === "claimed" || statusParam === "closed"
      ? (statusParam as TicketStatus)
      : undefined;
  const tickets = await listTickets(c.env.DB, guildId, status);
  return c.json({ tickets });
});

ticketsRoutes.patch("/:id/close", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const session = c.get("session");
  const ticket = await getTicketById(c.env.DB, guildId, id);
  if (!ticket) return c.json({ error: "Ticket not found." }, 404);
  if (ticket.status === "closed") {
    return c.json({ ticket });
  }
  try {
    const closedBy = session.u.globalName ?? session.u.username;
    const updated = await closeTicketChannel(c.env, ticket, `${closedBy} (Dashboard)`);
    return c.json({ ticket: updated });
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 502);
  }
});

ticketsRoutes.delete("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const session = c.get("session");
  const ticket = await getTicketById(c.env.DB, guildId, id);
  if (!ticket) return c.json({ error: "Ticket not found." }, 404);
  if (ticket.status !== "closed") {
    return c.json({ error: "Close the ticket before deleting it." }, 400);
  }
  try {
    const deletedBy = session.u.globalName ?? session.u.username;
    await deleteTicketChannel(c.env, ticket, `${deletedBy} (Dashboard)`);
    return c.json({ ok: true });
  } catch (error) {
    return c.json({ error: errorMessage(error) }, 502);
  }
});
