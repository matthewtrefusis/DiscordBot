import { getGuildConfig } from "../../db/guilds";
import {
  ephemeralMessage,
  getInteractionOptions,
  readOption,
  type InteractionContext,
} from "../interaction-helpers";

export async function handlePollCommand(ctx: InteractionContext): Promise<Response> {
  if (!ctx.guildId) {
    return ephemeralMessage("Polls can only be created inside a server.");
  }
  const config = await getGuildConfig(ctx.env.DB, ctx.guildId);
  if (!config.modules.polls) {
    return ephemeralMessage("Native polls are currently disabled on this server.");
  }

  const options = getInteractionOptions(ctx.interaction);
  const questionRaw = readOption(options, "question");
  const optionsRaw = readOption(options, "options");
  const hoursRaw = readOption(options, "hours");
  const multiRaw = readOption(options, "multiselect");

  const question = typeof questionRaw === "string" ? questionRaw.trim() : "";
  if (question.length === 0 || question.length > 300) {
    return ephemeralMessage("Provide a poll question (1-300 characters).");
  }

  const choices =
    typeof optionsRaw === "string"
      ? optionsRaw
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
      : [];

  if (
    choices.length < 2 ||
    choices.length > 10 ||
    choices.some((choice) => choice.length > 55) ||
    new Set(choices.map((c) => c.toLowerCase())).size !== choices.length
  ) {
    return ephemeralMessage(
      "Provide 2-10 unique comma-separated options (up to 55 characters each).",
    );
  }

  const duration =
    typeof hoursRaw === "number" && Number.isInteger(hoursRaw)
      ? Math.min(168, Math.max(1, hoursRaw))
      : 24;
  const allowMultiselect = multiRaw === true;

  // Native Discord Poll — zero bytes stored in Cloudflare!
  return Response.json({
    type: 4,
    data: {
      poll: {
        question: { text: question },
        answers: choices.map((text, index) => ({
          answer_id: index + 1,
          poll_media: { text },
        })),
        duration,
        allow_multiselect: allowMultiselect,
        layout_type: 1,
      },
      allowed_mentions: { parse: [] },
    },
  });
}
