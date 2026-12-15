import type { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import type { WhatsAppAgentTool } from "../preset.js";
import { ConnectionStatusTool } from "../tools/ConnectionStatusTool.js";
import { ConnectLineTool } from "../tools/ConnectLineTool.js";
import { WatchPairingTool } from "../tools/WatchPairingTool.js";
import { PairingCard } from "./PairingCard.js";
import { CONNECT_TOOL, STATUS_TOOL } from "./PairingCardPayload.js";

/** The env name that says which workspaces get the pairing card. */
export const PAIRING_CARD_TEAMS_ENV = "WHATSAPP_PAIRING_CARD_TEAMS";
/** The value that gives it to every workspace. */
const EVERYONE = "*";

/**
 * Who gets the pairing card.
 *
 * Unset, nobody: every caller is offered exactly the tools of the release
 * before the card. A list of workspace ids turns it on for those; `*` for
 * all. For a caller who gets it, the connect tool is swapped for the one
 * that brings the card and the card's own tool is added after it. A caller
 * who was not offered the connect tool is offered neither.
 */
export class PairingCardRollout {
  private readonly connect?: ConnectLineTool;
  private readonly watch?: WatchPairingTool;
  private readonly status?: ConnectionStatusTool;
  private readonly earlier: readonly McpCard[] = [];

  private constructor(
    private readonly everyone: boolean,
    private readonly teams: ReadonlySet<string>,
    card: (() => McpCard) | undefined,
  ) {
    // Built once, at start, so a server without its card page stops there
    // and not on a person's call.
    if (card && (everyone || teams.size)) {
      const built = card();
      this.connect = new ConnectLineTool(built);
      this.watch = new WatchPairingTool(built);
      this.status = new ConnectionStatusTool(built);
      if (built instanceof PairingCard) this.earlier = built.earlier();
    }
  }

  static off(): PairingCardRollout {
    return new PairingCardRollout(false, new Set(), undefined);
  }

  static fromEnv(
    env: NodeJS.ProcessEnv = process.env,
    card: () => McpCard = () => new PairingCard(undefined, env),
  ): PairingCardRollout {
    const listed = (env[PAIRING_CARD_TEAMS_ENV] ?? "")
      .split(/[\s,]+/)
      .map((id) => id.trim())
      .filter(Boolean);
    return new PairingCardRollout(
      listed.includes(EVERYONE),
      new Set(listed.filter((id) => id !== EVERYONE)),
      card,
    );
  }

  enabledFor(team: string | undefined): boolean {
    if (!this.connect) return false;
    return this.everyone || (team !== undefined && this.teams.has(team));
  }

  /**
   * The card under the addresses it had before, for a caller who is offered
   * the card: a host that still holds one of them finds the page there.
   */
  earlierCards(tools: readonly WhatsAppAgentTool[]): readonly McpCard[] {
    return this.watch && tools.includes(this.watch) ? this.earlier : [];
  }

  /** The tools this caller is offered, given the ones the preset offers them. */
  toolsFor(
    team: string | undefined,
    offered: readonly WhatsAppAgentTool[],
  ): readonly WhatsAppAgentTool[] {
    const { connect, watch, status } = this;
    if (!connect || !watch || !status || !this.enabledFor(team)) return offered;
    // A caller who is not offered the connect tool keeps the plain check:
    // a card whose button could connect nothing is no welcome.
    if (!offered.some((tool) => tool.name === CONNECT_TOOL)) return offered;
    return offered.flatMap<WhatsAppAgentTool>((tool) =>
      tool.name === CONNECT_TOOL
        ? [connect, watch]
        : tool.name === STATUS_TOOL
          ? [status]
          : [tool],
    );
  }
}
