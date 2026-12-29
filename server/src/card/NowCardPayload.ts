/**
 * What the "right now" card is handed, and nothing else it may rely on.
 *
 * The one contract between the server and that card. The server writes it
 * into the overview's result `_meta` under `NOW_CARD_KEY`; the host hands
 * that part to the card and keeps it from the model. This file is compiled
 * into both, so the two cannot drift.
 */

import { readUsageMeter, type UsageMeter } from "./PlanCardPayload.js";

/** The key the payload travels under in a result's `_meta`. */
export const NOW_CARD_KEY = "now";

/** How many waiting customers the card shows: the longest waits, not all. */
export const MOST_CHATS = 4;
/** The most of a customer's last message the card is handed. */
export const PREVIEW_CHARS = 90;

export type WaitingChat = {
  readonly name: string;
  /** The start of their last message: one line. */
  readonly preview: string;
  /** A teammate's name, "Calypso Agent", or "nobody". */
  readonly owner: string;
  /** When their wait began, on the server's clock. */
  readonly waitingSinceMs: number;
};

export type NowCardPayload = {
  readonly v: 1;
  /** The server's clock when this was written: the card sets its own by it. */
  readonly serverNowMs: number;
  /** The boards, in the console. */
  readonly link: string;
  /** False when no WhatsApp line is connected: there is nothing to show yet. */
  readonly connected: boolean;
  /** Customers waiting on the team: all of them, not only the ones listed. */
  readonly waiting: number;
  readonly open: number;
  readonly unread: number;
  /** The ones who have waited longest, longest first. */
  readonly chats: readonly WaitingChat[];
  /** The period's messages, for a workspace counted by message; else absent. */
  readonly usage?: UsageMeter;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function chat(value: unknown): WaitingChat | null {
  const found = record(value);
  if (
    !found ||
    typeof found.name !== "string" ||
    typeof found.preview !== "string" ||
    typeof found.owner !== "string" ||
    typeof found.waitingSinceMs !== "number" ||
    !(found.waitingSinceMs > 0)
  ) {
    return null;
  }
  return {
    name: found.name,
    preview: found.preview.slice(0, PREVIEW_CHARS),
    owner: found.owner,
    waitingSinceMs: found.waitingSinceMs,
  };
}

/**
 * The payload inside a tool result, or null when the result carries none
 * that can be trusted: a host that kept `_meta` back, an older server, a
 * shape this card does not know.
 */
export function readNowCardPayload(result: unknown): NowCardPayload | null {
  const found = record(record(record(result)?._meta)?.[NOW_CARD_KEY]);
  if (found?.v !== 1) return null;
  if (typeof found.serverNowMs !== "number") return null;
  if (typeof found.link !== "string" || !found.link.startsWith("https://")) {
    return null;
  }
  if (!count(found.waiting) || !count(found.open) || !count(found.unread)) {
    return null;
  }
  if (typeof found.connected !== "boolean") return null;
  if (!Array.isArray(found.chats)) return null;
  const chats = found.chats.slice(0, MOST_CHATS).map(chat);
  if (chats.some((one) => one === null)) return null;
  // A meter this card cannot read costs the card its line, never the rest.
  const usage = readUsageMeter(found.usage);
  return {
    v: 1,
    serverNowMs: found.serverNowMs,
    link: found.link,
    connected: found.connected,
    waiting: found.waiting,
    open: found.open,
    unread: found.unread,
    chats: chats as WaitingChat[],
    ...(usage ? { usage } : {}),
  };
}
