import type { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import { USAGE_TOOL } from "../card/PlanCardPayload.js";
import { PlanStanding } from "./PlanStanding.js";
import { type WhatsAppContext, WhatsAppTool } from "./WhatsAppTool.js";

const DESCRIPTION =
  "How the workspace's WhatsApp messages stand for the current billing period: how many are used and how many its plan includes, when the period renews, whether the boards are paused because every message is used (`boards_paused`, with the messages saved and waiting), the workspace's own pace per day and per month, and the plans on offer with the one that pace fits (`fits`). Use it when the user asks about their plan, their usage or limit, why the boards are paused, or which plan fits them.";

/** Said in the listing of the tool that brings the card, and only there. */
export const WITH_THE_PLAN_CARD =
  "When the card is shown to the user, the card shows these numbers and the plans: say `summary` once, and add no table and no list of plans.";

/**
 * `whatsapp-usage`: the period's messages and the plan.
 *
 * It only reads, and it keeps answering when the boards are paused at the
 * limit: that is the moment a person most needs to know where they stand.
 * Built with the card, its answer also carries the card's part.
 */
export class UsageTool extends WhatsAppTool {
  override readonly card?: McpCard;

  constructor(card?: McpCard) {
    super();
    this.card = card;
    this.description = card
      ? `${DESCRIPTION} ${WITH_THE_PLAN_CARD}`
      : DESCRIPTION;
  }

  readonly name = USAGE_TOOL;
  readonly title = "Messages and plan";
  readonly description: string;
  readonly inputSchema = {};
  protected readonly failure = "Could not read the plan.";

  protected async answer(
    args: Record<string, never>,
    context: WhatsAppContext,
  ) {
    return (await PlanStanding.read(context))
      .noted(context, args)
      .output(context);
  }
}
