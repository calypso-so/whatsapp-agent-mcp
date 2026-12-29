import type { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import type { WhatsAppAgentTool } from "../preset.js";
import { OVERVIEW_TOOL, OverviewTool } from "../tools/OverviewTool.js";
import { UsageTool } from "../tools/UsageTool.js";
import { WatchUsageTool } from "../tools/WatchUsageTool.js";
import { NowCard } from "./NowCard.js";

/** The env name that turns the "right now" card on. */
export const NOW_CARD_ENV = "WHATSAPP_NOW_CARD";
/** The env name that adds the plan faces to it. */
export const PLAN_CARDS_ENV = "WHATSAPP_PLAN_CARDS";

/**
 * Who gets the "right now" card.
 *
 * Unset, nobody: the overview is the tool of the release before the card.
 * `on` swaps it for the one that brings the card, for every caller. The
 * card only shows what the overview already answers, so it needs no scope
 * of its own.
 *
 * The plan faces are a second switch on the same card: the overview then
 * carries the period's messages and answers paused boards with the plan,
 * and two tools follow it, the one a person's question about their plan is
 * answered by and the card's own look. Off, nothing of the plan is offered
 * or said. They read what the boards' reader may already read, so they need
 * no scope of their own either.
 */
export class NowCardRollout {
  private readonly overview?: OverviewTool;
  private readonly planTools: readonly WhatsAppAgentTool[] = [];
  private readonly earlier: readonly McpCard[] = [];

  private constructor(card: (() => McpCard) | undefined, plans = false) {
    // Built once, at start, so a server without its card page stops there
    // and not on a person's call.
    if (card) {
      const built = card();
      this.overview = new OverviewTool(built, plans);
      if (plans) {
        this.planTools = [new UsageTool(built), new WatchUsageTool(built)];
      }
      if (built instanceof NowCard) this.earlier = built.earlier();
    }
  }

  static off(): NowCardRollout {
    return new NowCardRollout(undefined);
  }

  static fromEnv(
    env: NodeJS.ProcessEnv = process.env,
    card: () => McpCard = () => new NowCard(undefined, env),
  ): NowCardRollout {
    const on = (name: string) =>
      (env[name] ?? "").trim().toLowerCase() === "on";
    return new NowCardRollout(
      on(NOW_CARD_ENV) ? card : undefined,
      on(PLAN_CARDS_ENV),
    );
  }

  /** The card under the addresses it had before, for a caller who is offered it. */
  earlierCards(tools: readonly WhatsAppAgentTool[]): readonly McpCard[] {
    return this.overview && tools.includes(this.overview) ? this.earlier : [];
  }

  /** The tools this caller is offered, given the ones they were offered before. */
  toolsFor(
    offered: readonly WhatsAppAgentTool[],
  ): readonly WhatsAppAgentTool[] {
    const { overview, planTools } = this;
    if (!overview) return offered;
    return offered.flatMap<WhatsAppAgentTool>((tool) =>
      tool.name === OVERVIEW_TOOL ? [overview, ...planTools] : [tool],
    );
  }
}
