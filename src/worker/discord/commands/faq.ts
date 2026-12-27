import { getGuildConfig } from "../../db/guilds";
import { getFaqBySlug, searchFaqs } from "../../db/faqs";
import {
  autocompleteReply,
  embedMessage,
  ephemeralMessage,
  getFocusedOption,
  getInteractionOptions,
  readOption,
  type InteractionContext,
} from "../interaction-helpers";

export async function handleFaqAutocomplete(
  ctx: InteractionContext,
): Promise<Response> {
  if (!ctx.guildId) return autocompleteReply([]);
  const focused = getFocusedOption(ctx.interaction);
  const matches = await searchFaqs(ctx.env.DB, ctx.guildId, focused?.value ?? "", 25);
  return autocompleteReply(
    matches.map((faq) => ({
      name: `[${faq.category}] ${faq.question}`.slice(0, 100),
      value: faq.slug,
    })),
  );
}

export async function handleFaqCommand(ctx: InteractionContext): Promise<Response> {
  if (!ctx.guildId) {
    return ephemeralMessage("FAQs are only available inside a server.");
  }
  const config = await getGuildConfig(ctx.env.DB, ctx.guildId);
  if (!config.modules.faqs) {
    return ephemeralMessage("Server FAQs are disabled on this server.");
  }

  const options = getInteractionOptions(ctx.interaction);
  const queryRaw = readOption(options, "query");
  const query = typeof queryRaw === "string" ? queryRaw.trim() : "";

  if (!query) {
    const items = await searchFaqs(ctx.env.DB, ctx.guildId, "", 10);
    if (items.length === 0) {
      return ephemeralMessage("No FAQs added yet. Create FAQs in the Web Dashboard.");
    }
    return embedMessage(
      {
        title: "Server FAQs",
        color: 0x6366f1,
        description: items
          .map((item) => `**${item.question}** (\`${item.category}\`)`)
          .join("\n"),
        footer: { text: "Use /faq query:<topic> to read an answer." },
      },
      { ephemeral: true },
    );
  }

  const exact = await getFaqBySlug(ctx.env.DB, ctx.guildId, query.toLowerCase());
  const entry = exact ?? (await searchFaqs(ctx.env.DB, ctx.guildId, query, 1))[0];
  if (!entry) {
    return ephemeralMessage(`No FAQ matched \`${query}\`.`);
  }

  return embedMessage(
    {
      title: entry.question,
      description: entry.answer,
      color: 0x6366f1,
      footer: { text: `Category: ${entry.category}` },
    },
    { ephemeral: true },
  );
}
