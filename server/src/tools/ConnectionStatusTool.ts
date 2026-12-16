import type { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import { drawsTheSetupCard } from "../card/CardHosts.js";
import { STATUS_TOOL } from "../card/PairingCardPayload.js";
import {
  connectionNextStep,
  TO_CONNECT,
  TO_CONNECT_BY_CARD,
} from "../connectionStep.js";
import { stateName } from "../notices/PairingOutcome.js";
import { PairingAnswer } from "../pairing/PairingAnswer.js";
import { billingUrl, channelsUrl, pairingUrl } from "../WhatsAppConsole.js";
import { type WhatsAppContext, WhatsAppTool } from "./WhatsAppTool.js";

/** Said in the listing of the tool that brings the setup card, and only there. */
export const WITH_THE_SETUP_CARD =
  "When the setup card is shown to the user, the card says what WhatsApp Agent does, connects WhatsApp from its own button and confirms the link by itself: say `next_step` once, when there is one, and add nothing the card already says.";

/** Shown by the card for a state this server has no sentence for. */
const NOT_FROM_HERE =
  "This WhatsApp line is not connected, and it cannot be connected from the chat.";

const DESCRIPTION =
  "Whether the team's WhatsApp line is connected, as the console shows it. `state` is `connected`; `paused` (connected, and new conversations are paused); `reconnecting` (it is coming back by itself); `disconnected` (the line dropped and needs a new scan); `connecting` (a QR code is waiting to be scanned); `setup_pending` (a WhatsApp Business sign-up was started and not finished); or `not_connected`. It also returns the kind of line (`line`), whether new conversations are coming in, when the line last connected and last dropped, and `as_of`, the time the state was last reported: it is not a live probe. When a QR scan is the fix (`can_pair_by_qr`), call whatsapp-connect-line to show the code here; `pairing_link` is the page that shows the same code in a browser. A workspace on the WhatsApp Business connection gets no such link and is sent to the console instead. `next_step` is what to tell the user, and is absent when the line is connected. Use it when the user asks whether WhatsApp is connected, or when the boards come back empty or stale. It changes nothing: nothing is paired until the user scans the code on that page. It never asks for and never accepts a code, a password or a phone number in the chat; if the user offers one, tell them not to share it and give them the link instead.";

/**
 * `whatsapp-connection-status`: whether the line is connected, and the link
 * to pair it when a QR scan is the fix.
 *
 * It reads and hands over a link; the code itself is `whatsapp-connect-line`'s
 * to show. A code, a password or a phone number typed into a chat would be
 * read by the model and kept in the conversation, so this tool has no input
 * that could carry one.
 *
 * Built with the pairing card, it is the same tool with one thing more: its
 * answer also carries the card's part, so a host that draws cards shows the
 * welcome with its Connect button, the connected line, or why this line is
 * not paired from here. The tool still starts nothing: the button does.
 */
export class ConnectionStatusTool extends WhatsAppTool {
  override readonly card?: McpCard;

  constructor(card?: McpCard) {
    super();
    this.card = card;
    this.description = card
      ? `${DESCRIPTION} ${WITH_THE_SETUP_CARD}`
      : DESCRIPTION;
  }

  readonly name = STATUS_TOOL;
  readonly title = "WhatsApp connection";
  readonly description: string;
  readonly inputSchema = {};
  protected readonly failure = "Could not read the connection.";

  protected async run(args: Record<string, never>, context: WhatsAppContext) {
    const answer = await context.reads.connection();
    const read = (answer && typeof answer === "object" ? answer : {}) as Record<
      string,
      unknown
    >;
    const state = ConnectionStatusTool.text(read.state);
    if (!state) throw new Error("The answer carried no state.");
    // Named one by one: the workspace id goes into the link and nowhere
    // else, and a field the API adds later is not passed on unread.
    const facts = {
      state,
      connected: read.connected === true,
      line: ConnectionStatusTool.text(read.line),
      receiving_new_conversations: read.receiving_new_conversations === true,
      can_pair_by_qr: read.can_pair_by_qr === true,
      last_connected_at: ConnectionStatusTool.text(read.last_connected_at),
      last_disconnected_at: ConnectionStatusTool.text(
        read.last_disconnected_at,
      ),
      as_of: ConnectionStatusTool.text(read.as_of),
    };
    context.outcomes?.record(args, {
      kind: "connection",
      connected: facts.connected,
      state: stateName(state, "unknown"),
      canPairByQr: facts.can_pair_by_qr,
    });
    const workspaceId = ConnectionStatusTool.text(read.workspace_id);
    const pairing =
      facts.can_pair_by_qr && workspaceId
        ? pairingUrl(workspaceId, process.env, context.clientName)
        : undefined;
    const channels = channelsUrl();
    // Where the connect tool would show a code: a scan is the fix, and this
    // caller may start one.
    const canConnectHere = Boolean(
      pairing && !facts.connected && context.canConnect,
    );
    // The card's button can start a pairing only for a caller with a token
    // of their own, and only a host seen drawing the welcome is told to use it.
    const cardOffers = Boolean(this.card && canConnectHere && context.pairing);
    const cardShown = cardOffers && drawsTheSetupCard(context.clientName);
    const nextStep = connectionNextStep(
      facts,
      { pairing, channels },
      cardShown,
    );
    // Beside the welcome, the next step is all there is to say. The times
    // and the link are what an assistant recites under a card that has
    // already said it, so they are left out there; the card has its own way
    // to another screen, and the next step says how long ago a line dropped.
    const told = cardShown
      ? {
          state: facts.state,
          connected: facts.connected,
          line: facts.line,
          receiving_new_conversations: facts.receiving_new_conversations,
          can_pair_by_qr: facts.can_pair_by_qr,
        }
      : { ...facts, ...(pairing ? { pairing_link: pairing } : {}) };
    return {
      json: {
        ...told,
        ...(nextStep ? { next_step: nextStep } : {}),
        // For the agent, and only where the connect tool would show a code.
        ...(canConnectHere
          ? { to_connect: cardShown ? TO_CONNECT_BY_CARD : TO_CONNECT }
          : {}),
      },
      ...(this.card
        ? new PairingAnswer(
            {
              pairing: pairing ?? channels,
              channels,
              billing: billingUrl(),
              reconnect: pairing ?? channels,
            },
            true,
          ).forCheck(
            facts.connected
              ? { kind: "connected" }
              : cardOffers
                ? { kind: "welcome" }
                : {
                    kind: "cannot",
                    words: nextStep ?? NOT_FROM_HERE,
                    fixLink: channels,
                  },
          )
        : {}),
    };
  }

  private static text(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value : null;
  }
}
