import {
  CalypsoApiError,
  type ToolOutput,
} from "@calypsohq/elephant-mcp-server/kit";
import { drawsTheNowCard } from "../card/CardHosts.js";
import { planCardPayload, planSummary } from "../card/PlanCardAnswer.js";
import {
  PLAN_CARD_KEY,
  type PlanCardPayload,
} from "../card/PlanCardPayload.js";
import { planShown } from "../notices/PlanOutcome.js";
import { billingUrl } from "../WhatsAppConsole.js";
import type { WhatsAppContext } from "./WhatsAppTool.js";

/** The API's word for boards paused because every message is used. */
const LIMIT_REACHED = "message_limit_reached";

/**
 * Said to the calling agent, never to the person, where the card is drawn:
 * the card has shown it, and one line is all there is to add.
 */
export const BESIDE_THE_PLAN_CARD =
  "The card shown with this answer already shows the messages used, the plans and where the plan is changed. Say `summary` as written and nothing more: no table and no list of plans. The rest of this answer is for the questions that follow.";

/**
 * How the workspace's plan stands, read once and worded for whoever asked:
 * the model, and the card beside it.
 *
 * The three tools that speak of the plan (the usage tool, the card's own
 * look, and the overview when the boards are paused) all answer through
 * this, so they cannot say different things.
 */
export class PlanStanding {
  private constructor(
    private readonly usage: unknown,
    /** Absent for a workspace that is not counted by message. */
    readonly payload: PlanCardPayload | undefined,
  ) {}

  static async read(
    context: WhatsAppContext,
    nowMs: number = Date.now(),
  ): Promise<PlanStanding> {
    const usage = await context.reads.usage();
    return new PlanStanding(usage, planCardPayload(usage, nowMs, billingUrl()));
  }

  /** What this answer carried to the card, for the operator channel. */
  noted(context: WhatsAppContext, call: unknown): this {
    if (this.payload) context.outcomes?.record(call, planShown(this.payload));
    return this;
  }

  /** Whether a read failed because the boards are paused at the limit. */
  static pausedTheRead(error: unknown): boolean {
    return error instanceof CalypsoApiError && error.code === LIMIT_REACHED;
  }

  /**
   * The answer: the API's own numbers, led by the one line to say, with the
   * card's part beside them. A workspace that is not counted by message
   * gets the API's answer as it came.
   */
  output(context: WhatsAppContext): ToolOutput {
    const { usage, payload } = this;
    if (!payload) return { json: usage };
    return {
      json: {
        summary: planSummary(payload),
        // The words lean on the card only for a host seen drawing it.
        ...(drawsTheNowCard(context.clientName)
          ? { beside_the_card: BESIDE_THE_PLAN_CARD }
          : {}),
        boards_paused: payload.paused,
        change_plan_at: payload.link,
        ...(usage as object),
      },
      forCard: { [PLAN_CARD_KEY]: payload },
    };
  }
}
