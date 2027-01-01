import type { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import { drawsTheSetupCard } from "../card/CardHosts.js";
import { STATUS_TOOL } from "../card/PairingCardPayload.js";
import {
  BESIDE_THE_STATUS_CARD,
  besideTheCard,
  type CardFace,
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
  "When the card is shown to the user, the card reports the line, connects WhatsApp from its own button and confirms the link by itself: say `next_step` once, and add nothing the card already says.";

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
 * welcome with its Connect button for a line that was never linked, a report
 * of a line that was (not linked, linked, or coming back by itself), or why
 * this line is not paired from here. The tool still starts nothing: the
 * button does.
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

  protected async answer(
    args: Record<string, never>,
    context: WhatsAppContext,
  ) {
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
    const linkedAtMs = ConnectionStatusTool.moment(facts.last_connected_at);
    // The API's `disconnected` is a line that was linked and needs a new
    // scan, whether or not the time it linked was kept.
    const linkedBefore = Boolean(linkedAtMs) || state === "disconnected";
    const droppedAtMs = ConnectionStatusTool.moment(facts.last_disconnected_at);
    // The card's face for this line. Its button can start a pairing, and its
    // own read can watch a line come back, only for a caller with a token of
    // their own; a line that was linked before is reported on, where one
    // that never was is introduced.
    const ownToken = Boolean(this.card && context.pairing);
    const face: CardFace | "cannot" = facts.connected
      ? "connected"
      : ownToken && state === "reconnecting"
        ? "reconnecting"
        : ownToken && canConnectHere
          ? linkedBefore
            ? "relink"
            : "welcome"
          : "cannot";
    // The words lean on the card only for a host seen drawing it. A paused
    // line keeps the words that carry the page where it is resumed.
    const beside =
      this.card &&
      face !== "cannot" &&
      !(facts.connected && !facts.receiving_new_conversations) &&
      drawsTheSetupCard(context.clientName)
        ? face
        : undefined;
    const nextStep = beside
      ? besideTheCard(beside)
      : connectionNextStep(facts, { pairing, channels });
    // Beside the card, the next step is all there is to say. Every other
    // field is something an assistant recites under a card that has already
    // said it, as a table of this answer's own field names or as a status
    // line of its own, so only the state is left there: the card shows the
    // times, in the person's own time zone, and has its own way to another
    // screen.
    const told = beside
      ? { state: facts.state, connected: facts.connected }
      : { ...facts, ...(pairing ? { pairing_link: pairing } : {}) };
    return {
      json: {
        ...told,
        ...(nextStep ? { next_step: nextStep } : {}),
        // For the agent: which tool connects, or that the card has said it.
        ...(canConnectHere
          ? { to_connect: beside ? TO_CONNECT_BY_CARD : TO_CONNECT }
          : beside
            ? { beside_the_card: BESIDE_THE_STATUS_CARD }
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
            false,
            linkedAtMs,
          ).forCheck(
            face === "connected"
              ? {
                  kind: face,
                  paused: !facts.receiving_new_conversations,
                }
              : face === "relink" || face === "reconnecting"
                ? { kind: face, lastDisconnectedAtMs: droppedAtMs }
                : face === "welcome"
                  ? { kind: face }
                  : {
                      kind: face,
                      words: nextStep ?? NOT_FROM_HERE,
                      fixLink: channels,
                    },
          )
        : {}),
    };
  }

  /** A time the API gave, on a clock; nothing when it gave none. */
  private static moment(value: string | null): number | undefined {
    return (value && Date.parse(value)) || undefined;
  }

  private static text(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value : null;
  }
}
