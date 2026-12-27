import { Hono } from "hono";
import { faqUpsertSchema } from "../../../shared/validation";
import {
  createFaq,
  deleteFaq,
  listFaqs,
  updateFaq,
} from "../../db/faqs";
import { errorMessage } from "../../lib/logger";
import {
  formatZodError,
  requireAuth,
  requireGuildAdmin,
  type ApiEnv,
} from "../middleware";

export const faqsRoutes = new Hono<ApiEnv>();
faqsRoutes.use("*", requireAuth, requireGuildAdmin);

faqsRoutes.get("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const faqs = await listFaqs(c.env.DB, guildId);
  return c.json({ faqs });
});

faqsRoutes.post("/", async (c) => {
  const guildId = c.req.param("guildId")!;
  const raw = await c.req.json().catch(() => null);
  const parsed = faqUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  try {
    const faq = await createFaq(c.env.DB, { guildId, ...parsed.data });
    return c.json({ faq }, 201);
  } catch (error) {
    const msg = errorMessage(error);
    return c.json(
      { error: msg.includes("UNIQUE") ? "An FAQ with that slug already exists." : msg },
      msg.includes("UNIQUE") ? 409 : 400,
    );
  }
});

faqsRoutes.put("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const raw = await c.req.json().catch(() => null);
  const parsed = faqUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error.issues) }, 400);
  }
  try {
    const faq = await updateFaq(c.env.DB, guildId, id, parsed.data);
    if (!faq) return c.json({ error: "FAQ not found." }, 404);
    return c.json({ faq });
  } catch (error) {
    const msg = errorMessage(error);
    return c.json(
      { error: msg.includes("UNIQUE") ? "An FAQ with that slug already exists." : msg },
      msg.includes("UNIQUE") ? 409 : 400,
    );
  }
});

faqsRoutes.delete("/:id", async (c) => {
  const guildId = c.req.param("guildId")!;
  const id = c.req.param("id");
  const deleted = await deleteFaq(c.env.DB, guildId, id);
  if (!deleted) return c.json({ error: "FAQ not found." }, 404);
  return c.json({ ok: true });
});
