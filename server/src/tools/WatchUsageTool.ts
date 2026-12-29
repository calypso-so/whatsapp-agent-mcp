import { type McpCard, McpTool } from "@calypsohq/elephant-mcp-server/kit";
import { PLAN_CARD_KEY, USAGE_WATCH_TOOL } from "../card/PlanCardPayload.js";
import { READ } from "../groups.js";
import { PlanStanding } from "./PlanStanding.js";
import type { WhatsAppContext } from "./WhatsAppTool.js";

/**
 * `whatsapp-usage-watch`: the card's own look at the plan.
 *
 * For the card alone: a host calls it for the card and never offers it to
 * the model. A person whose boards are paused leaves for the console to
 * choose a plan; when they come back, the card has to know the boards are
 * open again without being asked. It looks only while paused, for a while
 * after the person left (`shouldWatch`), and it only reads.
 */
export class WatchUsageTool extends McpTool<WhatsAppContext> {
  constructor(override readonly card: McpCard) {
    super();
  }

  readonly name = USAGE_WATCH_TOOL;
  readonly title = "Watch the plan";
  readonly description =
    "Used by the WhatsApp Agent card only. Reads how the period's messages stand and whether the boards are still paused. It changes nothing.";
  readonly inputSchema = {};
  readonly group = READ;
  override readonly audience = "card" as const;
  readonly annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  protected readonly failure = "Could not read the plan.";

  protected async run(_args: Record<string, never>, context: WhatsAppContext) {
    const { payload } = await PlanStanding.read(context);
    return {
      json: { boards_paused: payload?.paused ?? false },
      ...(payload ? { forCard: { [PLAN_CARD_KEY]: payload } } : {}),
    };
  }
}
