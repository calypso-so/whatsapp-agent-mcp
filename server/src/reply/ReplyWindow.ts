/**
 * The reply window: a chat can be answered from here for 24 hours after the
 * customer's last message, on every kind of line.
 *
 * Meta sets this window for WhatsApp Business lines. Here it is the rule for
 * lines linked by QR code too, so there is one rule to learn and a message to
 * someone long silent is always written on the boards. Pure: two moments in,
 * one answer out.
 */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export type ReplyWindow = {
  readonly open: boolean;
  /** When it closes, or closed. Absent when the customer has never written. */
  readonly closesAtMs?: number;
};

export function replyWindow(
  lastCustomerAtMs: number | undefined,
  nowMs: number,
): ReplyWindow {
  if (!lastCustomerAtMs) return { open: false };
  const closesAtMs = lastCustomerAtMs + REPLY_WINDOW_MS;
  return { open: nowMs < closesAtMs, closesAtMs };
}
