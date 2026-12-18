import type { ReplyWhy } from "../card/ReplyCardPayload.js";
import type { ToolOutcome } from "../notices/PairingOutcome.js";
import type { WhatsAppContext } from "../tools/WhatsAppTool.js";
import { replyKey } from "./ReplyKey.js";
import { REPLY_TEXT_MAX, replyText } from "./ReplyText.js";
import { replyWindow } from "./ReplyWindow.js";

/** How the person's yes ended: sent, not sent and why, or not confirmed. */
export type ReplyEnding = Extract<
  ToolOutcome,
  { kind: "reply_sent" | "reply_not_sent" | "reply_unconfirmed" }
>;

/**
 * Sends the reply a person said yes to: with a press on Send in the card,
 * or with Accept in their app's own prompt. The two arrive by different
 * roads and are held to the same rules here.
 *
 * It sends one reply to the one customer its ticket names, and only what
 * the ticket still allows: the same connection, the same chat, the same
 * customer message, inside the 24 hours. The reply's id is worked out from
 * those and its words (`replyKey`), so a second yes to the same reply is
 * answered from the runtime's record and nothing is sent twice.
 *
 * It always says which of three things happened, and never throws on a
 * refusal: whoever asked must not be left guessing whether a message left.
 */
export async function deliverReply(
  yes: { readonly ticket: string; readonly text: string },
  context: WhatsAppContext,
  now: number,
): Promise<ReplyEnding> {
  const no = (why: ReplyWhy) => ({ kind: "reply_not_sent", why }) as const;
  const { replies, team } = context;
  if (!replies || !team) return no("refused");
  const opened = replies.tickets.open(yes.ticket, now);
  if ("refused" in opened) {
    return no(opened.refused === "expired" ? "expired" : "refused");
  }
  const { draft } = opened;
  // A ticket is for the connection it was issued to, and no other.
  if (draft.team !== team || draft.person !== replies.person) {
    return no("refused");
  }
  const text = replyText(yes.text);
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
