import {
  type McpCard,
  McpTool,
  type ToolArgs,
} from "@calypsohq/elephant-mcp-server/kit";
import { z } from "zod";
import {
  REPLY_SENT_KEY,
  type ReplySendPayload,
  SEND_TOOL,
} from "../card/ReplyCardPayload.js";
import { REPLY } from "../groups.js";
import { deliverReply } from "../reply/ReplyDelivery.js";
import { REPLY_TEXT_MAX } from "../reply/ReplyText.js";
import type { WhatsAppContext } from "./WhatsAppTool.js";

const inputSchema = {
  ticket: z
    .string()
    .min(16)
    .max(1024)
    .describe(
      "The ticket the draft came with. The card sends it back as it is.",
    ),
  text: z
    .string()
    .min(1)
    .max(REPLY_TEXT_MAX * 4)
    .describe("The reply as the user left it in the card."),
};

type SendArgs = ToolArgs<typeof inputSchema>;

/**
 * `whatsapp-send-reply`: the person's press on Send.
 *
 * For the card alone: a host calls it for the card and never offers it to
 * the model. What it may send, and that it sends at most once, is
 * `deliverReply`'s to hold.
 *
 * It always answers, and always says which of three things happened: sent,
 * not sent and why, or not confirmed. A thrown error would leave the card
 * guessing, so nothing here throws on a refusal.
 */
export class SendReplyTool extends McpTool<
  WhatsAppContext,
  typeof inputSchema
> {
  constructor(override readonly card: McpCard) {
    super();
  }

  readonly name = SEND_TOOL;
  readonly title = "Send the reply";
  readonly description =
    "Used by the WhatsApp reply card only, on the user's own press. Sends the reply the card shows to the one customer it was drafted for.";
  readonly inputSchema = inputSchema;
  readonly group = REPLY;
  override readonly audience = "card" as const;
  readonly annotations = {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  };
  protected readonly failure = "Could not send the reply.";

  protected async run(args: SendArgs, context: WhatsAppContext) {
    const now = Date.now();
    const ended = await deliverReply(args, context, now);
    context.outcomes?.record(args, ended);
    const payload: ReplySendPayload = {
      v: 1,
      serverNowMs: now,
      ...(ended.kind === "reply_sent"
        ? ended.again
          ? { outcome: "sent", again: true }
          : { outcome: "sent", sentAtMs: now }
        : ended.kind === "reply_not_sent"
          ? { outcome: "not_sent", why: ended.why }
          : { outcome: "unconfirmed" }),
    };
    return {
      json: {
        state: payload.outcome,
        ...(payload.why ? { reason: payload.why } : {}),
      },
      forCard: { [REPLY_SENT_KEY]: payload },
    };
  }
}
