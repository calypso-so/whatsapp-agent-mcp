import {
  type McpCard,
  McpTool,
  type ToolArgs,
} from "@calypsohq/elephant-mcp-server/kit";
import { z } from "zod";
import {
  REPLY_SENT_KEY,
  type ReplySendPayload,
  type ReplyWhy,
  SEND_TOOL,
} from "../card/ReplyCardPayload.js";
import { REPLY } from "../groups.js";
import type { ToolOutcome } from "../notices/PairingOutcome.js";
import { replyKey } from "../reply/ReplyKey.js";
import { REPLY_TEXT_MAX, replyText } from "../reply/ReplyText.js";
import { replyWindow } from "../reply/ReplyWindow.js";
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
 * the model. It sends one reply to the one customer its ticket names, and
 * only what the ticket still allows: the same connection, the same chat, the
 * same customer message, inside the 24 hours. The reply's id is worked out
 * from those and its words (`replyKey`), so a second call for the same reply
 * is answered from the runtime's record and nothing is sent twice.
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
    const ended = await this.send(args, context, now);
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

  private async send(
    args: SendArgs,
    context: WhatsAppContext,
    now: number,
  ): Promise<Extract<ToolOutcome, { kind: `reply_${string}` }>> {
    const no = (why: ReplyWhy) => ({ kind: "reply_not_sent", why }) as const;
    const { replies, team } = context;
    if (!replies || !team) return no("refused");
    const opened = replies.tickets.open(args.ticket, now);
    if ("refused" in opened) {
      return no(opened.refused === "expired" ? "expired" : "refused");
    }
    const { draft } = opened;
    // A ticket is for the connection it was issued to, and no other.
    if (draft.team !== team || draft.person !== replies.person) {
      return no("refused");
    }
    const text = replyText(args.text);
    if (!text || text.length > REPLY_TEXT_MAX) return no("refused");
    // The ticket never outlives the window; this says the real reason.
    if (!replyWindow(draft.lastCustomerAtMs, now).open) {
      return no("window_closed");
    }
    const outcome = await replies.send.reply({
      chat: draft.chat,
      text,
      key: replyKey({
        team,
        chat: draft.chat,
        lastCustomerAtMs: draft.lastCustomerAtMs,
        text,
      }),
    });
    if (outcome.kind === "sent") {
      return { kind: "reply_sent", again: outcome.duplicate };
    }
    return outcome.kind === "not_sent"
      ? no(outcome.why)
      : { kind: "reply_unconfirmed" };
  }
}
