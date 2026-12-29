/**
 * What the card is handed about the workspace's plan, and nothing else it
 * may rely on.
 *
 * Two things travel: the meter, a line on the "right now" faces that says
 * how many of the period's messages are used; and the plan's standing, which
 * the plan faces draw (paused at the limit, which plan fits, open again).
 * This file is compiled into the server and into the page, so the two
 * cannot drift.
 */

/** The key the plan's standing travels under in a result's `_meta`. */
export const PLAN_CARD_KEY = "plan";

/** The tool a person's question about their messages or plan is answered by. */
export const USAGE_TOOL = "whatsapp-usage";
/** The card's own look at the plan, while it waits for the boards to open. */
export const USAGE_WATCH_TOOL = "whatsapp-usage-watch";

/** The buttons of the plan faces, as the card names a press to the server. */
export const PLAN_PRESSES = [
  "continue",
  "choose",
  "compare",
  "which_plan",
  "see_waiting",
] as const;
export type PlanPress = (typeof PLAN_PRESSES)[number];

/**
 * What the card may say it was showing: the "right now" faces, or one of
 * the plan faces.
 */
export const PLAN_SHOWING = ["now", "paused", "fit", "open"] as const;
export type PlanShowing = (typeof PLAN_SHOWING)[number];

/** From this share of the period's messages on, the meter says so. */
export const LOW_FROM = 0.8;

/** The messages of one billing period: a line on the "right now" faces. */
export type UsageMeter = {
  readonly used: number;
  /** The plan's messages and any pack added this period. */
  readonly allowed: number;
  /** When, at this pace, none will be left; null when that is after the period or not known. */
  readonly runsOutAtMs: number | null;
};

export type OfferedPlan = {
  readonly id: string;
  readonly name: string;
  readonly messages: number;
  readonly people: number;
  readonly priceUsd: number;
  readonly logs: boolean;
};

export type OfferedPack = {
  readonly messages: number;
  readonly priceUsd: number;
};

export type PlanCardPayload = {
  readonly v: 1;
  /** The server's clock when this was written. */
  readonly serverNowMs: number;
  /** Where the plan is chosen, in the console. */
  readonly link: string;
  /** True when every message of the period is used: the boards are paused. */
  readonly paused: boolean;
  /** The current plan's id and name; empty when the API does not know them. */
  readonly planId: string;
  readonly plan: string;
  readonly used: number;
  readonly allowed: number;
  /** Messages that arrived past the limit: saved, and waiting. */
  readonly waiting: number;
  readonly periodStartedAtMs: number;
  readonly periodEndsAtMs: number;
  /** The workspace's own pace, or null when there is nothing to go by yet. */
  readonly perDay: number | null;
  readonly perMonth: number | null;
  /** The id of the plan that pace fits, or null when it is not known. */
  readonly fits: string | null;
  /** The paid plans, smallest first. */
  readonly plans: readonly OfferedPlan[];
  /** More messages for this period alone, where the plan may add them. */
  readonly pack: OfferedPack | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function moment(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function countOrNull(value: unknown): value is number | null {
  return value === null || count(value);
}

/** The meter as it travels, or null when it is not one. */
export function readUsageMeter(value: unknown): UsageMeter | null {
  const found = record(value);
  if (!found || !count(found.used) || !count(found.allowed)) return null;
  if (found.runsOutAtMs !== null && !moment(found.runsOutAtMs)) return null;
  return {
    used: found.used,
    allowed: found.allowed,
    runsOutAtMs: found.runsOutAtMs as number | null,
  };
}

function plan(value: unknown): OfferedPlan | null {
  const found = record(value);
  if (
    !found ||
    typeof found.id !== "string" ||
    typeof found.name !== "string" ||
    !count(found.messages) ||
    !count(found.people) ||
    typeof found.priceUsd !== "number" ||
    !(found.priceUsd >= 0)
  ) {
    return null;
  }
  return {
    id: found.id,
    name: found.name,
    messages: found.messages,
    people: found.people,
    priceUsd: found.priceUsd,
    logs: found.logs === true,
  };
}

function pack(value: unknown): OfferedPack | null {
  const found = record(value);
  if (!found || !count(found.messages) || typeof found.priceUsd !== "number") {
    return null;
  }
  return { messages: found.messages, priceUsd: found.priceUsd };
}

/**
 * The plan's standing inside a tool result, or null when the result carries
 * none that can be trusted: a host that kept `_meta` back, an older server,
 * a shape this card does not know.
 */
export function readPlanCardPayload(result: unknown): PlanCardPayload | null {
  const found = record(record(record(result)?._meta)?.[PLAN_CARD_KEY]);
  if (found?.v !== 1) return null;
  if (typeof found.link !== "string" || !found.link.startsWith("https://")) {
    return null;
  }
  if (
    !moment(found.serverNowMs) ||
    !moment(found.periodStartedAtMs) ||
    !moment(found.periodEndsAtMs) ||
    typeof found.paused !== "boolean" ||
    typeof found.planId !== "string" ||
    typeof found.plan !== "string" ||
    !count(found.used) ||
    !count(found.allowed) ||
    !count(found.waiting) ||
    !countOrNull(found.perDay) ||
    !countOrNull(found.perMonth) ||
    !(found.fits === null || typeof found.fits === "string") ||
    !Array.isArray(found.plans)
  ) {
    return null;
  }
  const plans = found.plans.map(plan);
  if (plans.some((one) => one === null)) return null;
  return {
    v: 1,
    serverNowMs: found.serverNowMs,
    link: found.link,
    paused: found.paused,
    planId: found.planId,
    plan: found.plan,
    used: found.used,
    allowed: found.allowed,
    waiting: found.waiting,
    periodStartedAtMs: found.periodStartedAtMs,
    periodEndsAtMs: found.periodEndsAtMs,
    perDay: found.perDay,
    perMonth: found.perMonth,
    fits: found.fits,
    plans: plans as OfferedPlan[],
    pack: found.pack == null ? null : pack(found.pack),
  };
}
