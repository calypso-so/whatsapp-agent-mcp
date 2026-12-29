import { type McpCard, McpTool } from "@calypsohq/elephant-mcp-server/kit";
import { z } from "zod";
import { planToOffer } from "../card/PlanCardFace.js";
import {
  PLAN_CARD_KEY,
  PLAN_PRESSES,
  PLAN_SHOWING,
  type PlanPress,
  type PlanShowing,
  USAGE_WATCH_TOOL,
} from "../card/PlanCardPayload.js";
import { READ } from "../groups.js";
import { PlanStanding } from "./PlanStanding.js";
import type { WhatsAppContext } from "./WhatsAppTool.js";

const inputSchema = {
  was: z
    .enum(PLAN_SHOWING)
    .optional()
    .describe(
      "What the card was showing before this read. Set by the card; it changes nothing in the answer.",
    ),
  pressed: z
    .enum(PLAN_PRESSES)
    .optional()
    .describe(
      "The button the person pressed on the card, when a press is why the card reads. Set by the card; it changes nothing in the answer.",
    ),
};
type WatchArgs = { was?: PlanShowing; pressed?: PlanPress };

/**
 * `whatsapp-usage-watch`: the card's own look at the plan.
 *
 * For the card alone: a host calls it for the card and never offers it to
 * the model. A person whose boards are paused leaves for the console to
 * choose a plan; when they come back, the card has to know the boards are
 * open again without being asked. It looks only while paused, for a while
 * after the person left (`shouldWatch`), and it only reads.
 *
 * `was` and `pressed` are the card's report of itself, for the operator
 * channel only. The server keeps nothing between calls, so `was` is how
 * boards that opened are told from boards that were never paused; `pressed`
 * names a button the person pressed, which nothing else would tell: the
 * buttons open the console or send the person's next message, and neither
 * reaches this server.
 */
export class WatchUsageTool extends McpTool<
  WhatsAppContext,
  typeof inputSchema
> {
  constructor(override readonly card: McpCard) {
    super();
  }

  readonly name = USAGE_WATCH_TOOL;
  readonly title = "Watch the plan";
  readonly description =
    "Used by the WhatsApp Agent card only. Reads how the period's messages stand and whether the boards are still paused. It changes nothing.";
  readonly inputSchema = inputSchema;
  readonly group = READ;
  override readonly audience = "card" as const;
  readonly annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  protected readonly failure = "Could not read the plan.";

  protected async run(args: WatchArgs, context: WhatsAppContext) {
    const { payload } = await PlanStanding.read(context);
    const plan = payload?.plan || undefined;
    context.outcomes?.record(
      args,
      args.pressed
        ? {
            kind: "plan_pressed",
            press: args.pressed,
            was: args.was,
            plan,
            offered: (payload && planToOffer(payload)?.name) || undefined,
          }
        : {
            kind: "plan_watched",
            paused: payload?.paused ?? false,
            was: args.was,
            plan,
          },
    );
    return {
      json: { boards_paused: payload?.paused ?? false },
      ...(payload ? { forCard: { [PLAN_CARD_KEY]: payload } } : {}),
    };
  }
}
