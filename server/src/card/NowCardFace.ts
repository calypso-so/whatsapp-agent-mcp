import type { NowCardPayload, WaitingChat } from "./NowCardPayload.js";

/**
 * How the "right now" card says a wait. Pure, and compiled into the page.
 *
 * The card is a picture of one moment. While that moment is recent its
 * waits keep counting, so the number a person looks at is the true one; a
 * card opened again later (a host shows a kept conversation with the result
 * it kept) shows the waits as they were, and says when that was.
 */

/** A wait turns warm, then hot: a person scanning the list sees who is late. */
export const WARM_AFTER_MS = 10 * 60_000;
export const HOT_AFTER_MS = 30 * 60_000;
/** How long after it was written a card's waits keep counting. */
export const LIVE_FOR_MS = 15 * 60_000;

export type WaitTone = "calm" | "warm" | "hot";

export function waitTone(waitedMs: number): WaitTone {
  if (waitedMs >= HOT_AFTER_MS) return "hot";
  return waitedMs >= WARM_AFTER_MS ? "warm" : "calm";
}

/** "<1 min", "42 min", "1 h 5 min": the same in every language of the product. */
export function waitLabel(waitedMs: number): string {
  const minutes = Math.max(0, Math.floor(waitedMs / 60_000));
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest
    ? `${Math.floor(minutes / 60)} h ${rest} min`
    : `${Math.floor(minutes / 60)} h`;
}

/**
 * How long past the moment it was written the card may still count: what
 * has passed since, up to the limit. Past the limit it stops there, and a
 * card handed an old result has stopped before it was drawn.
 */
export function countedSince(
  payload: NowCardPayload,
  /** The viewer's clock when the card was handed the result. */
  receivedAtMs: number,
  nowMs: number,
): { readonly elapsedMs: number; readonly live: boolean } {
  const oldWhenReceived = Math.max(0, receivedAtMs - payload.serverNowMs);
  if (oldWhenReceived >= LIVE_FOR_MS) return { elapsedMs: 0, live: false };
  const elapsed = Math.max(0, nowMs - receivedAtMs);
  return elapsed >= LIVE_FOR_MS
    ? { elapsedMs: LIVE_FOR_MS, live: false }
    : { elapsedMs: elapsed, live: true };
}

/** How long a customer has waited, as the card shows it now. */
export function waitedMs(
  chat: WaitingChat,
  payload: NowCardPayload,
  elapsedMs: number,
): number {
  return Math.max(0, payload.serverNowMs - chat.waitingSinceMs) + elapsedMs;
}

/** Two letters for a name: its first, and the first of its last word. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => Array.from(word ?? "")[0] ?? "")
    .join("");
  return letters.toUpperCase() || "?";
}
