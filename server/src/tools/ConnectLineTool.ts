import { type McpCard, McpTool } from "@calypsohq/elephant-mcp-server/kit";
import { drawsTheCard } from "../card/CardHosts.js";
import { CONNECT_TOOL } from "../card/PairingCardPayload.js";
import { CONNECT } from "../groups.js";
import { stateName, type ToolOutcome } from "../notices/PairingOutcome.js";
import { PairingAnswer } from "../pairing/PairingAnswer.js";
import { PairingSession } from "../pairing/PairingSession.js";
import type { PairingLinks } from "../pairing/PairingStep.js";
import { billingUrl, channelsUrl, pairingUrl } from "../WhatsAppConsole.js";
import type { WhatsAppContext } from "./WhatsAppTool.js";

/** Said in the listing of the tool that brings the pairing card, and only there. */
export const WITH_THE_CARD =
  "When the pairing card is shown to the user, the card draws the code, renews it and confirms the link by itself: say `next_step` once, do not show the image or draw `qr_code` as well, and do not call this tool again unless the user asks for it.";

/** What the listing says of the tool, with or without the card. */
const DESCRIPTION = [
  "Pairs the user's own WhatsApp phone to the workspace from the chat. Starts the pairing (or picks up the one running) and returns the QR code as an image and as `qr_code`, the text the image encodes, with `qr_valid_for_seconds`, the `pairing_link` to the page that shows the same code, and `next_step`, the words to say.",
  "",
  "Use it when the user asks to connect, pair or reconnect their WhatsApp, or when whatsapp-connection-status says a scan is the fix (`can_pair_by_qr`). Show the image and say `next_step` as written; never describe the code and never ask the user to type, paste or read a code, a password or a phone number.",
  "When the image is not shown to the user, draw `qr_code` as a QR code and show that. Never write `qr_code` out as text and never send it anywhere else: it is only for drawing, and it stops working at `qr_expires_at`.",
  "Call it again when the user says they scanned, says the code faded, or asks for a new code: it answers `connected` once the phone is linked, or a current or fresh code with new seconds. Stop offering codes when it says so (`next_step` sends the user to the link).",
  "When the workspace uses the WhatsApp Business connection there is no code; the answer says where that connection is managed.",
];

/**
 * `whatsapp-connect-line`: pair the person's own WhatsApp phone from the chat.
 *
 * The one tool that is not read-only. It asks the console to start (or
 * resume) the pairing on the person's behalf and answers with the code as a
 * picture, the seconds it is good for, and the link to the page that shows
 * the same code. The code's own text comes too (`qr_code`), for the agent
 * whose host does not show a tool's picture: it draws the code itself.
 * Called again it returns the current code or a fresh one, until the line is
 * connected, and then says so. It has no inputs: nothing a person could be
 * asked to type into a chat (a code, a number) exists here.
 *
 * The tool itself only joins three parts: who may pair at all (the console's
 * view of the line), where the pairing stands (`PairingSession`), and the
 * answer for that (`PairingAnswer`). Each place a call can end leaves one
 * note for the operator channel.
 *
 * Built with the pairing card, it is the same tool with one thing more: each
 * answer also carries the card's part, and the listing tells the model what
 * the card does by itself. The answer the model reads is not shortened, so a
 * host that draws no card loses nothing.
 */
export class ConnectLineTool extends McpTool<WhatsAppContext> {
  override readonly card?: McpCard;

  /** With a card, each answer carries the card's part beside the model's. */
  constructor(card?: McpCard) {
    super();
    this.card = card;
    this.description = [...DESCRIPTION, ...(card ? [WITH_THE_CARD] : [])].join(
      "\n",
    );
  }

  readonly name = CONNECT_TOOL;
  readonly title = "Connect WhatsApp";
  readonly description: string;
  readonly inputSchema = {};
  readonly group = CONNECT;
  readonly annotations = {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  protected readonly failure = "Could not start the pairing.";

  protected async run(args: Record<string, never>, context: WhatsAppContext) {
    // What this call found, for the operator channel: one note at each place
    // the call can end. The answer to the person is not touched by it.
    const note = (outcome: ToolOutcome) =>
      context.outcomes?.record(args, outcome);
    const connection = await this.connection(context);
    const answer = new PairingAnswer(
      ConnectLineTool.links(connection.workspaceId, context.clientName),
      Boolean(this.card),
      Boolean(this.card) && drawsTheCard(context.clientName),
      connection.lastConnectedAtMs,
    );
    if (connection.connected) {
      note({ kind: "already_connected" });
      return answer.words({ kind: "already_connected" });
    }
    if (!connection.canPairByQr) {
      note({ kind: "use_channels" });
      return answer.words({ kind: "use_channels" });
    }
    if (!context.pairing) {
      note({ kind: "no_token" });
      return answer.words({ kind: "no_token" });
    }

    const progress = await new PairingSession(context.pairing).begin();
    // The line's state before this call acted; unknown when it could not be read.
    const lineBefore =
      progress.lineBefore &&
      stateName(progress.lineBefore.status, "not started");
    switch (progress.kind) {
      case "connected":
        note({ kind: "connected", lineBefore });
        return answer.words({ kind: "connected" });
      case "connecting":
        note({ kind: "connecting", lineBefore });
        return answer.words({ kind: "connecting" });
      case "too_many":
        note({ kind: "too_many", attempt: progress.attempt, lineBefore });
        return answer.words({ kind: "too_many" }, progress.attempt);
      case "refused":
        note({
          kind: "refused",
          reason: progress.reason,
          httpStatus: progress.httpStatus,
          lineBefore,
        });
        await context.log.event("info", "Pairing refused by the console.", {
          tool: this.name,
          reason: progress.reason,
        });
        return answer.words({ kind: "refused", reason: progress.reason });
      case "code": {
        const { code } = progress;
        note({
          kind: "code",
          attempt: code.attempt,
          seconds: code.seconds,
          code: code.reused ? "reused" : code.arrival,
          lineBefore,
        });
        await context.log.event("info", "Pairing code shown.", {
          tool: this.name,
          attempt: code.attempt,
          seconds: code.seconds,
        });
        return answer.code(code);
      }
    }
  }

  /** The console's own view of the line, which decides whether a code may be offered at all. */
  private async connection(context: WhatsAppContext) {
    const answer = await context.reads.connection();
    const read = (answer && typeof answer === "object" ? answer : {}) as Record<
      string,
      unknown
    >;
    return {
      connected: read.connected === true,
      canPairByQr: read.can_pair_by_qr === true,
      workspaceId:
        typeof read.workspace_id === "string" ? read.workspace_id : "",
      // A line that was linked before: the card then reports on it.
      lastConnectedAtMs:
        typeof read.last_connected_at === "string"
          ? Date.parse(read.last_connected_at) || undefined
          : undefined,
    };
  }

  static links(workspaceId: string, clientName?: string): PairingLinks {
    const pairing = pairingUrl(workspaceId, process.env, clientName);
    return {
      pairing,
      channels: channelsUrl(),
      billing: billingUrl(),
      reconnect: pairing,
    };
  }
}
