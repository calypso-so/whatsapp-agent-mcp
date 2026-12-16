import type { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import type { WhatsAppAgentTool } from "../preset.js";
import { OVERVIEW_TOOL, OverviewTool } from "../tools/OverviewTool.js";
import { NowCard } from "./NowCard.js";

/** The env name that turns the "right now" card on. */
export const NOW_CARD_ENV = "WHATSAPP_NOW_CARD";

/**
 * Who gets the "right now" card.
 *
 * Unset, nobody: the overview is the tool of the release before the card.
 * `on` swaps it for the one that brings the card, for every caller. The
 * card only shows what the overview already answers, so it needs no scope
 * of its own.
 */
export class NowCardRollout {
  private readonly overview?: OverviewTool;
  private readonly earlier: readonly McpCard[] = [];

  private constructor(card: (() => McpCard) | undefined) {
    // Built once, at start, so a server without its card page stops there
    // and not on a person's call.
    if (card) {
      const built = card();
      this.overview = new OverviewTool(built);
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
    const on = (env[NOW_CARD_ENV] ?? "").trim().toLowerCase() === "on";
    return new NowCardRollout(on ? card : undefined);
  }

  /** The card under the addresses it had before, for a caller who is offered it. */
  earlierCards(tools: readonly WhatsAppAgentTool[]): readonly McpCard[] {
    return this.overview && tools.includes(this.overview) ? this.earlier : [];
  }

  /** The tools this caller is offered, given the ones they were offered before. */
  toolsFor(
    offered: readonly WhatsAppAgentTool[],
  ): readonly WhatsAppAgentTool[] {
    const { overview } = this;
    if (!overview) return offered;
    return offered.map((tool) =>
      tool.name === OVERVIEW_TOOL ? overview : tool,
    );
  }
}
