import { messagesLeft, runningLow } from "../card/PlanCardFace.js";
import type {
  PlanCardPayload,
  PlanPress,
  PlanShowing,
  UsageMeter,
} from "../card/PlanCardPayload.js";

/**
 * What a plan tool found, for the operator channel: which of the plan's
 * faces an answer carried to the card, a button a person pressed on them,
 * and the card's own look at whether paused boards have opened.
 *
 * Only plan names and counts: never a customer, a chat or a phone number.
 */
export type PlanOutcome =
  | {
      /** An answer carried the plan to the card: its meter, or a plan face. */
      readonly kind: "plan_shown";
      readonly view: "meter" | "low" | "paused" | "fit";
      readonly used: number;
      readonly allowed: number;
      readonly plan?: string;
      readonly waiting?: number;
      readonly perMonth?: number | null;
      /** The name of the plan the workspace's pace fits. */
      readonly fits?: string;
      /**
       * True when the answer said it in words alone: a tool that draws no
       * plan card was asked while the boards were paused.
       */
      readonly told?: boolean;
    }
  | {
      /** A person pressed a button on the plan faces. */
      readonly kind: "plan_pressed";
      readonly press: PlanPress;
      /** What the card said it was showing when they pressed. */
      readonly was?: PlanShowing;
      readonly plan?: string;
      /** The name of the plan the card put forward. */
      readonly offered?: string;
    }
  | {
      /** The card's own look (`whatsapp-usage-watch`), with no press. */
      readonly kind: "plan_watched";
      readonly paused: boolean;
      readonly was?: PlanShowing;
      readonly plan?: string;
    };

const many = (value: number) => value.toLocaleString("en-US");

/** The outcome for an overview that carried the period's messages. */
export function meterShown(meter: UsageMeter): PlanOutcome {
  return {
    kind: "plan_shown",
    view: runningLow(meter) ? "low" : "meter",
    used: meter.used,
    allowed: meter.allowed,
  };
}

/** The outcome for an answer that carried a plan face. */
export function planShown(
  payload: PlanCardPayload,
): Extract<PlanOutcome, { kind: "plan_shown" }> {
  return {
    kind: "plan_shown",
    view: payload.paused ? "paused" : "fit",
    used: payload.used,
    allowed: payload.allowed,
    plan: payload.plan || undefined,
    waiting: payload.waiting,
    perMonth: payload.perMonth,
    fits: payload.plans.find((plan) => plan.id === payload.fits)?.name,
  };
}

/**
 * The outcome for a tool that draws no plan card and answered paused boards
 * with how the plan stands, in words.
 */
export function planTold(payload: PlanCardPayload): PlanOutcome {
  return { ...planShown(payload), told: true };
}

/**
 * Whether the card's own look is worth posting. It looks every few seconds
 * while boards are paused, and nearly every look finds them paused still.
 * Only the ending is news, and only once: they opened while the card had
 * them paused on screen.
 */
export function planNews(
  outcome: Extract<PlanOutcome, { kind: "plan_watched" }>,
): boolean {
  return outcome.was === "paused" && !outcome.paused;
}

const PRESSES: Readonly<Record<PlanPress, string>> = {
  continue: "Continue in Calypso",
  choose: "Choose a plan in Calypso",
  compare: "Compare all plans",
  which_plan: "Which plan fits me?",
  see_waiting: "See who's waiting",
};

const FROM: Readonly<Record<PlanShowing, string>> = {
  now: "from the running low note",
  paused: "from the paused view",
  fit: "from the plan fit view",
  open: "from the open again view",
};

const parts = (...said: Array<string | false | undefined>) =>
  said.filter(Boolean).join(" · ");

/** The outcome in a few fixed words. */
export function planSaid(outcome: PlanOutcome): string {
  switch (outcome.kind) {
    case "plan_shown": {
      const stands = `${many(outcome.used)} of ${many(outcome.allowed)} messages`;
      if (outcome.view === "meter") return stands;
      if (outcome.view === "low") {
        const left = messagesLeft({ ...outcome, runsOutAtMs: null });
        return parts("⚠️ Running low", stands, `${many(left)} left`);
      }
      if (outcome.view === "paused") {
        return parts(
          "⚠️ Boards paused at the limit",
          outcome.plan,
          stands,
          `${many(outcome.waiting ?? 0)} waiting`,
          outcome.told && "said in words, no card",
        );
      }
      return parts(
        "Which plan fits",
        outcome.plan,
        stands,
        outcome.perMonth ? `about ${many(outcome.perMonth)} a month` : false,
        outcome.fits ? `fits ${outcome.fits}` : false,
      );
    }
    case "plan_pressed":
      return parts(
        `👆 Pressed "${PRESSES[outcome.press]}"`,
        outcome.was && FROM[outcome.was],
        outcome.plan && `on ${outcome.plan}`,
        outcome.offered && `${outcome.offered} put forward`,
      );
    case "plan_watched":
      if (planNews(outcome)) {
        return parts(
          "✅ Boards open again",
          outcome.plan && `now on ${outcome.plan}`,
          "seen by the card",
        );
      }
      return `Card read · ${outcome.paused ? "paused" : "open"}`;
  }
}
