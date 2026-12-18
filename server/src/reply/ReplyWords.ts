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
