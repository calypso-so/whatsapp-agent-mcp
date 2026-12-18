import {
  type BearerAuthenticator,
  type CallerAbilities,
  type Credential,
  type McpServer,
  type RateLimiter,
  StatelessMcpEndpoint,
  type ToolPreset,
  type UsageNotices,
} from "@calypsohq/elephant-mcp-server/kit";
import type { NowCardRollout } from "./card/NowCardRollout.js";
import type { PairingCardRollout } from "./card/PairingCardRollout.js";
import type { ToolCallLine } from "./notices/ToolCallLine.js";
import type { WhatsAppAgentTool } from "./preset.js";
import type { ReplyRollout } from "./reply/ReplyRollout.js";
import {
  createWhatsAppMcpServer,
  type PackageInfo,
} from "./WhatsAppMcpServer.js";

export type WhatsAppEndpointOptions = {
  readonly preset: ToolPreset<WhatsAppAgentTool>;
  readonly authenticator: BearerAuthenticator;
  readonly limiter: RateLimiter;
  readonly apiBaseUrl: string;
  /**
   * The authorization server's origin (`https://login.calypso.so`). It also
   * fronts the pairing runtime, and it is the one host that can verify the
   * token it issued, so the pairing door is knocked on there.
   */
  readonly pairingOrigin: string;
  readonly packageInfo: PackageInfo;
  /** Told after each tool call; absent, nobody is told. */
  readonly notices?: UsageNotices;
  /** Writes one log line per tool call; absent, nothing is written. */
  readonly toolLine?: ToolCallLine;
  /** Who gets the pairing card; absent, nobody does. */
  readonly pairingCard?: PairingCardRollout;
  /** Who gets the "right now" card; absent, nobody does. */
  readonly nowCard?: NowCardRollout;
  /** Who can reply to a customer; absent, nobody can. */
  readonly reply?: ReplyRollout;
  /** Also answer the 2026-07-28 protocol; off unless said. */
  readonly newProtocol?: boolean;
};

/**
 * WhatsApp Agent served over stateless Streamable HTTP.
 *
 * Authentication, the request budget and the transport are the kit's. This
 * class adds the one step that is ours: a server bound to the caller's key,
 * and, for a person signed in with a Calypso account, to the pairing door
 * their own token opens.
 */
export class WhatsAppEndpoint extends StatelessMcpEndpoint<
  ToolPreset<WhatsAppAgentTool>
> {
  constructor(private readonly options: WhatsAppEndpointOptions) {
    super(options);
  }

  protected async serverFor(
    credential: Credential,
    caller: CallerAbilities,
  ): Promise<McpServer> {
    return createWhatsAppMcpServer({
      preset: this.preset,
      api: { apiKey: credential.apiKey, apiBaseUrl: this.options.apiBaseUrl },
      packageInfo: this.options.packageInfo,
      principal: credential.principal,
      scopes: credential.scopes,
      grant: credential.grant,
      notices: this.options.notices,
      toolLine: this.options.toolLine,
      pairingCard: this.options.pairingCard,
      nowCard: this.options.nowCard,
      reply: this.options.reply,
      asks: caller.asks,
      ...(credential.accessToken && credential.grant?.team
        ? {
            pairing: {
              consoleOrigin: this.options.pairingOrigin,
              teamId: credential.grant.team,
              accessToken: credential.accessToken,
            },
          }
        : {}),
    });
  }
}
