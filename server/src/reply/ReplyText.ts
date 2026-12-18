/**
 * A reply's words, as they are sent. Shared by the server and the card's
 * page, so both mean the same thing by "empty" and "too long".
 */

/** The longest reply that can be sent from here. */
export const REPLY_TEXT_MAX = 1000;

/** A reply as it is sent: line ends made one kind, and no space around it. */
export function replyText(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}
