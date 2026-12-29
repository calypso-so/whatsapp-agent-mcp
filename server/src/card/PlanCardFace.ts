import {
  LOW_FROM,
  type OfferedPlan,
  type PlanCardPayload,
  type UsageMeter,
} from "./PlanCardPayload.js";

/**
 * How the card reads the plan. Pure, and compiled into the page.
 *
 * The API decides what is used, what is paused and which plan fits; these
 * rules only decide how that is drawn: when the meter turns, how each plan
 * is marked, which one is put forward, and how long the card keeps looking
 * for the boards to open.
 */

/** How full the meter is, as a share of 1, never past it. */
export function meterShare(meter: UsageMeter): number {
  return meter.allowed > 0 ? Math.min(1, meter.used / meter.allowed) : 0;
}

/** Messages still to use this period. */
export function messagesLeft(meter: UsageMeter): number {
  return Math.max(0, meter.allowed - meter.used);
}

/** Few are left, and some still are: the moment to say so. */
export function runningLow(meter: UsageMeter): boolean {
  return meterShare(meter) >= LOW_FROM && messagesLeft(meter) > 0;
}

/** How a plan stands beside the workspace's own pace. */
export type PlanMark = "yours" | "fits" | "small" | "none";

export function planMark(
  plan: OfferedPlan,
  payload: PlanCardPayload,
): PlanMark {
  if (plan.id === payload.planId) return "yours";
  if (plan.id === payload.fits) return "fits";
  // Too small is said of a pace that is known, never guessed.
  if (payload.perMonth !== null && plan.messages < payload.perMonth) {
    return "small";
  }
  return "none";
}

/**
 * The plan to put forward: the one the pace fits, when it is a step up;
 * else the smallest one with more messages than the workspace has now.
 * None when it is already on the largest.
 */
export function planToOffer(payload: PlanCardPayload): OfferedPlan | null {
  const bigger = payload.plans.filter(
    (plan) => plan.id !== payload.planId && plan.messages > payload.allowed,
  );
  return bigger.find((plan) => plan.id === payload.fits) ?? bigger[0] ?? null;
}

/** The whole days the pace is taken from: at least one. */
export function daysObserved(payload: PlanCardPayload): number {
  const days = (payload.serverNowMs - payload.periodStartedAtMs) / 86_400_000;
  return Math.max(1, Math.floor(days));
}

/** What the plan faces can show. */
export type PlanFace = "paused" | "fit" | "open";

/**
 * Which face a new standing brings, given the one on screen. Boards that
 * were paused and no longer are have opened again: that is said once, on a
 * face of its own.
 */
export function nextPlanFace(
  showing: PlanFace | null,
  payload: PlanCardPayload,
): PlanFace {
  if (payload.paused) return "paused";
  return showing === "paused" || showing === "open" ? "open" : "fit";
}

/** How often the card looks while it waits for the boards to open. */
export const WATCH_EVERY_MS = 10_000;
/** How long it keeps looking after the person went to choose a plan. */
export const WATCH_FOR_MS = 15 * 60_000;

/**
 * Whether the card should look again. It looks only while paused, and only
 * for a while after the person left for the console: a card left open for a
 * day asks the server nothing.
 */
export function shouldWatch(
  showing: PlanFace | null,
  leftForConsoleAtMs: number | null,
  nowMs: number,
): boolean {
  if (showing !== "paused" || leftForConsoleAtMs === null) return false;
  return nowMs - leftForConsoleAtMs < WATCH_FOR_MS;
}
