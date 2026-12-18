import {
  type InputShape,
  McpTool,
  type ToolLogger,
} from "@calypsohq/elephant-mcp-server/kit";
import type { WhatsAppPairing } from "../api/WhatsAppPairing.js";
import type { WhatsAppReads } from "../api/WhatsAppReads.js";
import type { WhatsAppSend } from "../api/WhatsAppSend.js";
import { READ } from "../groups.js";
import type { ToolOutcomes } from "../notices/PairingOutcome.js";
import type { ReplyTickets } from "../reply/ReplyTicket.js";

/**
 * What every tool is handed for one request: a logger, the caller's reads,
 * and, for a caller signed in with a Calypso account, the pairing door.
 */
export type WhatsAppContext = {
  readonly log: ToolLogger;
  readonly reads: WhatsAppReads;
  /** Absent for a project-key caller: there is no person to pair for. */
  readonly pairing?: WhatsAppPairing;
  /**
   * True when this caller is offered `whatsapp-connect-line` and can pair
   * through it: a Calypso sign-in whose grant carries the connect scope.
   */
  readonly canConnect?: boolean;
  /**
   * The name the caller's OAuth client registered with ("ChatGPT"), for the
   * pairing link. Absent for a project key and on a token that carries none.
   */
  readonly clientName?: string;
  /** The workspace the caller's grant names. Absent for a project key. */
  readonly team?: string;
  /** Where a connection tool leaves what it found, for the operator channel. */
  readonly outcomes?: ToolOutcomes;
  /**
   * What a reply needs, for a person whose connection may send one: the
   * door it leaves through, the signer of its ticket and the caller's safe
   * label, which a ticket is tied to. Absent, nothing is drafted or sent.
   */
  readonly replies?: {
    readonly send: WhatsAppSend;
    readonly tickets: ReplyTickets;
    readonly person: string;
  };
};

/**
 * One WhatsApp Agent tool that reads.
 *
 * That it only reads is said once, here: the group every reading tool belongs
 * to and the three hints a client and a directory review look at. A subclass
 * names itself, words its inputs and says which read answers it. The one tool
 * that changes something (`ConnectLineTool`) does not extend this class.
 */
export abstract class WhatsAppTool<
  Shape extends InputShape = InputShape,
> extends McpTool<WhatsAppContext, Shape> {
  readonly group = READ;
  readonly annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  };
}
