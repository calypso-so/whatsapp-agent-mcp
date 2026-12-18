import { createHash } from "node:crypto";
import { replyText } from "./ReplyText.js";

/**
 * The id of one reply: the chat, the customer message it answers and its
 * exact words.
 *
 * It is the send's idempotency key, and the channels app keeps a lasting
 * record of every key. So the same words can leave only once in answer to
 * the same customer message, however the send is asked for: a second press,
 * a retry, a card opened again, a client that repeats its request.
 */
export function replyKey(reply: {
  readonly team: string;
  readonly chat: string;
  readonly lastCustomerAtMs: number;
  readonly text: string;
}): string {
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        reply.team,
        reply.chat,
        reply.lastCustomerAtMs,
        replyText(reply.text),
      ]),
    )
    .digest("hex");
  // Letters, digits and a hyphen: the key becomes a document id downstream.
  return `reply-${digest.slice(0, 48)}`;
}
