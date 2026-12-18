import type { ReplyWhy } from "../card/ReplyCardPayload.js";

/**
 * What the assistant is told about a reply. Never the person: they read the
 * card, or the assistant's own words.
 *
 * Every sentence says first what happened to the message, because the one
 * thing an assistant must never get wrong is whether something was sent.
 */

/** The customer by name, or as "the customer" when the boards have none. */
export function customer(name: string): string {
  return name.trim() || "the customer";
}

/** Where the host draws the reply card, and the draft can be sent from it. */
export function draftShown(name: string): string {
  return `A draft reply to ${customer(name)} is on screen. Nothing has been sent: it is sent only if the user presses Send in the card.`;
}

/** Said to the assistant, never to the person, beside the card. */
export const BESIDE_THE_REPLY_CARD =
  "The card shows the customer's last message, the draft and the Send button, and the user may change the draft there. Say `summary` once and stop. Do not repeat the draft, do not say it was sent, and do not call this tool again for the same reply: the card tells the user when it is sent.";

/** Where the host draws no card: the draft is handed over, and nothing can be sent. */
export function draftHandedOver(name: string, link: string): string {
  return `Nothing was sent. This app cannot show the Send button, so the reply to ${customer(name)} is sent from Calypso. Give the user the draft as written and this link to the boards, where they paste and send it: ${link}`;
}

/** The longest stretch of the customer's message quoted in the app's prompt. */
const QUOTED_MAX = 280;

/**
 * What the person is asked in their app's own prompt, where the app draws no
 * card but can ask. These are the only words here a person reads, and they
 * read them beside the reply itself, in a box they can change.
 */
export function replyQuestion(name: string, lastMessage?: string): string {
  const who = customer(name);
  const question = `Send this WhatsApp reply to ${who}?`;
  const wrote = (lastMessage ?? "").replace(/\s+/g, " ").trim();
  if (!wrote) return question;
  const quoted =
    wrote.length > QUOTED_MAX ? `${wrote.slice(0, QUOTED_MAX - 1)}…` : wrote;
  const writer = name.trim() || "The customer";
  return `${question}\n\n${writer} wrote: “${quoted}”`;
}

/** Beside the box the reply is in, in the app's prompt. */
export const REPLY_BOX =
  "The reply as the customer will read it. You can change it before you accept.";

/** The person was asked, and said no or closed the question. */
export const REPLY_DECLINED =
  "Nothing was sent. The user chose not to send it.";

/** The person accepted, and the reply left: now, or on an earlier yes. */
export function replySent(again: boolean): string {
  return again
    ? "This reply had already been sent, so nothing was sent twice. Do not send it again."
    : "Sent. The user confirmed it in this app, and `reply` is the message as it left. Do not send it again.";
}

/** The person accepted, and nothing left. */
export function replyNotSent(why: ReplyWhy, link: string): string {
  return why === "expired"
    ? "Nothing was sent. The draft waited too long for an answer. Ask the user if they want to try again."
    : cannotReply(why, "", link);
}

/** The person accepted, and no answer says whether it left. */
export function replyUnconfirmed(link: string): string {
  return `It may or may not have been sent. Tell the user to look at the chat before sending again, and do not call this tool again for this reply: ${link}`;
}

const CANNOT: Readonly<Record<ReplyWhy, (name: string) => string>> = {
  window_closed: (name) =>
    `More than 24 hours have passed since ${customer(name)}'s last message, so this chat can no longer be answered from here.`,
  never_wrote: (name) =>
    `${customer(name)} has not written in this chat, so it cannot be answered from here. A first message is written in Calypso.`,
  group: () => "This is a group chat. Groups are not answered from here.",
  business_line: () =>
    "This chat is on a WhatsApp Business line, which cannot send from here yet.",
  not_linked: () =>
    "No WhatsApp is linked, so nothing can be sent. whatsapp-connection-status says how to link it.",
  limit: () =>
    "This workspace has reached its limit of replies sent from here for now.",
  plan: () => "This workspace's plan does not allow sending from here.",
  busy: () => "The reply could not be prepared just now.",
  expired: () => "The draft waited too long.",
  refused: () => "This reply cannot be sent from here.",
};

/** Why no reply can be sent, with where the user can still send it. */
export function cannotReply(why: ReplyWhy, name: string, link: string): string {
  return `Nothing was sent. ${CANNOT[why](name)} The user can reply on the boards in Calypso: ${link}`;
}
