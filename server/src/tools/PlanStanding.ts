import {
  CalypsoApiError,
  type ToolOutput,
} from "@calypsohq/elephant-mcp-server/kit";
import { drawsTheNowCard } from "../card/CardHosts.js";
import { planCardPayload, planSummary } from "../card/PlanCardAnswer.js";
import { planToOffer } from "../card/PlanCardFace.js";
import {
  PLAN_CARD_KEY,
  type PlanCardPayload,
  USAGE_TOOL,
} from "../card/PlanCardPayload.js";
import { planShown, planTold } from "../notices/PlanOutcome.js";
import { billingUrl, plansUrl } from "../WhatsAppConsole.js";
import type { WhatsAppContext } from "./WhatsAppTool.js";

/** The API's word for boards paused because every message is used. */
const LIMIT_REACHED = "message_limit_reached";

/**
 * Said to the calling agent, never to the person, where the card is drawn:
 * the card has shown it, and one line is all there is to add.
 */
export const BESIDE_THE_PLAN_CARD =
  "The card shown with this answer already shows the messages used, the plans and where the plan is changed. Say `summary` as written and nothing more: no table and no list of plans. The rest of this answer is for the questions that follow.";

/** Said by a tool that read nothing because the boards are paused. */
export const NOT_READ =
  "Nothing was read: the chats are closed until the boards open again.";

/**
 * Said to the calling agent by a tool that draws no plan card, where the
 * host draws cards: which tool shows the person how the plan stands.
 */
export const SHOWN_BY_THE_USAGE_TOOL = `\`${USAGE_TOOL}\` shows the user how the plan stands, the plans and where the plan is changed, as a card. Call it now so they see it, and say \`summary\` once.`;

/**
 * How the workspace's plan stands, read once and worded for whoever asked:
 * the model, and the card beside it.
 *
 * Every tool that speaks of the plan (the usage tool, the card's own look,
 * and any reading tool when the boards are paused) answers through this,
 * so they cannot say different things.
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
    const payload = planCardPayload(usage, nowMs, billingUrl());
    return new PlanStanding(
      usage,
      payload && { ...payload, link: PlanStanding.chooserUrl(payload) },
    );
  }

  /**
   * How the plan stands, when a read failed because the boards are paused
   * at the limit and this caller is told of the plan. Nothing otherwise: the
   * failure then stands as it was, as it does when the plan cannot be read.
   */
  static async whenPaused(
    error: unknown,
    context: WhatsAppContext,
  ): Promise<PlanStanding | undefined> {
    if (!context.plans || !PlanStanding.pausedTheRead(error)) return undefined;
    const standing = await PlanStanding.read(context).catch(() => undefined);
    return standing?.payload ? standing : undefined;
  }

  /** Whether every message of the period is used. */
  get paused(): boolean {
    return this.payload?.paused === true;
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

  /**
   * The answer of a tool that draws no plan card, when the boards are
   * paused: the same numbers and the same line to say, that nothing was
   * read, and, where a card can be drawn, the tool that draws it.
   */
  told(context: WhatsAppContext, call: unknown): ToolOutput {
    const { usage, payload } = this;
    if (!payload) return { json: usage };
    context.outcomes?.record(call, planTold(payload));
    return {
      json: {
        summary: planSummary(payload),
        not_read: NOT_READ,
        ...(drawsTheNowCard(context.clientName)
          ? { show_the_plan: SHOWN_BY_THE_USAGE_TOOL }
          : {}),
        boards_paused: payload.paused,
        change_plan_at: payload.link,
        ...(usage as object),
      },
    };
  }

  /**
   * Where the plan is changed, opened on the plan chooser with a plan
   * marked: the one put forward, or the workspace's own when there is none
   * bigger. No plan is marked only when the API names neither.
   */
  private static chooserUrl(payload: PlanCardPayload): string {
    return plansUrl(
      process.env,
      planToOffer(payload)?.id || payload.planId || undefined,
    );
  }

  /**
   * The failure to raise in place of one that paused boards caused, for a
   * tool that answers them with a failure still: the API's own words, with
   * where the plan is changed. Nothing for any other failure.
   */
  static async pausedFailure(
    error: unknown,
    context: WhatsAppContext,
  ): Promise<Error | undefined> {
    if (!PlanStanding.pausedTheRead(error)) return undefined;
    const { apiMessage, message } = error as CalypsoApiError;
    const standing = context.plans
      ? await PlanStanding.read(context).catch(() => undefined)
      : undefined;
    const link = standing?.payload?.link ?? plansUrl();
    return new Error(`${apiMessage ?? message} The plan is changed at ${link}`);
  }
}
