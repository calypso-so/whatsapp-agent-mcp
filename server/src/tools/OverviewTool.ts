import type { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import { drawsTheNowCard } from "../card/CardHosts.js";
import {
  anyoneWaiting,
  nowCardPayload,
  nowSummary,
} from "../card/NowCardAnswer.js";
import { MOST_CHATS, NOW_CARD_KEY } from "../card/NowCardPayload.js";
import { usageMeter } from "../card/PlanCardAnswer.js";
import { firstMinuteHint } from "../firstMinute.js";
import { meterShown } from "../notices/PlanOutcome.js";
import { boardsUrl } from "../WhatsAppConsole.js";
import { PlanStanding } from "./PlanStanding.js";
import { type WhatsAppContext, WhatsAppTool } from "./WhatsAppTool.js";

export const OVERVIEW_TOOL = "whatsapp-overview";

const DESCRIPTION =
  "How the team's WhatsApp stands right now: for each board, how many chats are open, how many are waiting on the team (`unanswered`: the customer spoke last, so their message is the newest one in the chat), how many are unread and how many a teammate has taken; how many chats sit in the Inbox on no board yet; the longest anyone has been waiting, in minutes; whether the team is inside its opening hours; and the connected WhatsApp line (`line`, with every connected one in `lines`: `personal_qr` is a phone paired by QR code, `business_app` and `api` are WhatsApp Business lines; null means none is connected). Start here for any question about the state of the boards.";

/** Said in the listing of the tool that brings the card, and only there. */
export const WITH_THE_NOW_CARD =
  "It also answers who is waiting right now. When the card is shown to the user, the card shows the numbers and the customers who have waited longest: say `summary` once, and add no table and no list of what the card shows.";

/**
 * Said to the calling agent, never to the person, where the card is drawn:
 * the card has shown it, and one line is all there is to add.
 */
export const BESIDE_THE_NOW_CARD =
  "The card shown with this answer already shows these numbers and the customers who have waited longest. Say `summary` as written and nothing more: no table, no list and no repeat of the names. The rest of this answer is for the questions that follow.";

/**
 * `whatsapp-overview`: how the boards stand.
 *
 * Built with the "right now" card, it is the same tool with one thing more:
 * its answer also carries the card's part, so a host that draws cards shows
 * who is waiting, longest wait first. The answer the model reads is not
 * shortened, so a host that draws no card loses nothing.
 *
 * Built with the plan faces too (`plans`), the card also shows the period's
 * messages, and boards paused at the limit are answered with how the plan
 * stands where they were answered with a failure.
 */
export class OverviewTool extends WhatsAppTool {
  override readonly card?: McpCard;

  constructor(
    card?: McpCard,
    private readonly plans = false,
  ) {
    super();
    this.card = card;
    this.description = card
      ? `${DESCRIPTION} ${WITH_THE_NOW_CARD}`
      : DESCRIPTION;
  }

  readonly name = OVERVIEW_TOOL;
  readonly title = "Boards at a glance";
  readonly description: string;
  readonly inputSchema = {};
  protected readonly failure = "Could not read the boards.";

  protected async answer(
    args: Record<string, never>,
    context: WhatsAppContext,
  ) {
    const overview = await this.overview(context);
    if (overview instanceof PlanStanding) {
      return overview.noted(context, args).output(context);
    }
    const hint = firstMinuteHint(overview);
    if (!this.card) {
      return {
        json: hint ? { ...(overview as object), next_step: hint } : overview,
      };
    }
    const meter = this.plans ? usageMeter(overview) : undefined;
    if (meter) context.outcomes?.record(args, meterShown(meter));
    const payload = nowCardPayload(
      overview,
      await this.waitingList(overview, context),
      Date.now(),
      boardsUrl(),
      meter,
    );
    // The words lean on the card only for a host seen drawing it.
    const beside = drawsTheNowCard(context.clientName);
    return {
      json: beside
        ? {
            summary: nowSummary(payload),
            beside_the_card: BESIDE_THE_NOW_CARD,
            ...(overview as object),
          }
        : hint
          ? { ...(overview as object), next_step: hint }
          : overview,
      forCard: { [NOW_CARD_KEY]: payload },
    };
  }

  /**
   * The overview, or how the plan stands when the boards are paused at the
   * limit and the plan faces are on. A plan that cannot be read leaves the
   * failure as it was.
   */
  private async overview(
    context: WhatsAppContext,
  ): Promise<unknown | PlanStanding> {
    try {
      return await context.reads.overview();
    } catch (error) {
      if (!this.plans || !PlanStanding.pausedTheRead(error)) throw error;
      const standing = await PlanStanding.read(context).catch(() => undefined);
      if (!standing?.payload) throw error;
      return standing;
    }
  }

  /**
   * The customers who have waited longest, for the card. Asked only when the
   * overview shows someone may be waiting, and a failure costs the card its
   * rows, never the answer.
   */
  private async waitingList(
    overview: unknown,
    context: WhatsAppContext,
  ): Promise<unknown> {
    if (!anyoneWaiting(overview)) return undefined;
    try {
      return await context.reads.chats({
        state: "unanswered",
        limit: MOST_CHATS,
      });
    } catch {
      return undefined;
    }
  }
}
