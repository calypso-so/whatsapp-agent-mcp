import type {
  OfferedPack,
  OfferedPlan,
  PlanCardPayload,
  UsageMeter,
} from "./PlanCardPayload.js";

/**
 * The card's part of the plan, made from what the API answered. Pure: the
 * answer and a clock in, the payload and the one line to say out.
 *
 * The API counts and decides: how many messages are used, whether the
 * boards are paused, the pace and the plan it fits. Nothing here works any
 * of that out again; it only turns the answer into what the card is handed.
 */

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function countOrNull(value: unknown): number | null {
  return typeof value === "number" && value > 0 ? Math.floor(value) : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** An ISO moment as milliseconds, or null when it is not one. */
function moment(value: unknown): number | null {
  const ms = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** Only a workspace counted by message has messages to show. */
function countedByMessage(usage: Record<string, unknown>): boolean {
  return usage.counted_in === "messages";
}

/**
 * The meter for the "right now" faces, from the overview's `usage`. None
 * for a workspace that is not counted by message, or whose overview carries
 * no usage: those faces then stay as they were.
 */
export function usageMeter(overview: unknown): UsageMeter | undefined {
  const usage = record(record(overview).usage);
  if (!countedByMessage(usage) || !count(usage.allowed)) return undefined;
  return {
    used: count(usage.used),
    allowed: count(usage.allowed),
    runsOutAtMs: moment(usage.runs_out_at),
  };
}

function offeredPlan(value: unknown): OfferedPlan | null {
  const plan = record(value);
  const id = text(plan.plan_id);
  const name = text(plan.name);
  if (!id || !name || !count(plan.messages)) return null;
  return {
    id,
    name,
    messages: count(plan.messages),
    people: count(plan.people),
    priceUsd: typeof plan.price_usd === "number" ? plan.price_usd : 0,
    logs: plan.logs === true,
  };
}

function offeredPack(value: unknown): OfferedPack | null {
  const pack = record(value);
  if (!count(pack.messages) || typeof pack.price_usd !== "number") return null;
  return { messages: count(pack.messages), priceUsd: pack.price_usd };
}

/**
 * The plan's standing for the card, from the API's usage answer. None for a
 * workspace that is not counted by message: it has no message plan to show.
 */
export function planCardPayload(
  answer: unknown,
  nowMs: number,
  link: string,
): PlanCardPayload | undefined {
  const usage = record(answer);
  const started = moment(usage.period_started_at);
  const ends = moment(usage.period_ends_at);
  if (!countedByMessage(usage) || !started || !ends) return undefined;
  return {
    v: 1,
    serverNowMs: nowMs,
    link,
    paused: usage.limit_reached === true,
    planId: text(usage.plan_id),
    plan: text(usage.plan),
    used: count(usage.used),
    allowed: count(usage.allowed),
    waiting: count(usage.waiting),
    periodStartedAtMs: started,
    periodEndsAtMs: ends,
    perDay: countOrNull(usage.per_day),
    perMonth: countOrNull(usage.per_month),
    fits: text(usage.fits) || null,
    plans: (Array.isArray(usage.plans) ? usage.plans : [])
      .map(offeredPlan)
      .filter((plan): plan is OfferedPlan => plan !== null),
    pack: offeredPack(usage.pack),
  };
}

const many = (value: number) => value.toLocaleString("en-US");

/** "March 4", in UTC: the model words the day for the person's own zone. */
function day(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * The one line to say with the plan faces: where the plan stands, and
 * nothing the card shows row by row.
 */
export function planSummary(payload: PlanCardPayload): string {
  const { used, allowed, waiting, perMonth, plans, fits } = payload;
  const plan = payload.plan ? `the ${payload.plan} plan` : "the plan";
  if (payload.paused) {
    const saved =
      waiting === 1
        ? " 1 message is saved and waiting."
        : waiting > 1
          ? ` ${many(waiting)} messages are saved and waiting.`
          : "";
    return `The boards are paused: all ${many(allowed)} messages in ${plan} are used.${saved} Nothing is lost. They open again on ${day(payload.periodEndsAtMs)}, or at once on a bigger plan.`;
  }
  const stands = `${many(used)} of ${many(allowed)} messages are used this period.`;
  if (!perMonth || !fits) return stands;
  const pace = `At about ${many(perMonth)} messages a month`;
  // The plan a pace fits may be the one they have, which is not on offer.
  if (fits === payload.planId) return `${stands} ${pace}, the plan fits.`;
  const fitting = plans.find((one) => one.id === fits);
  return fitting
    ? `${stands} ${pace}, ${fitting.name} is the plan that fits.`
    : stands;
}
