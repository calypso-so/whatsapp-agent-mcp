import { type McpCard, McpTool } from "@calypsohq/elephant-mcp-server/kit";
import { z } from "zod";
import { WATCH_TOOL } from "../card/PairingCardPayload.js";
import { CONNECT } from "../groups.js";
import type { ToolOutcome } from "../notices/PairingOutcome.js";
import { PairingAnswer } from "../pairing/PairingAnswer.js";
import { PairingSession } from "../pairing/PairingSession.js";
import { ConnectLineTool } from "./ConnectLineTool.js";
import type { WhatsAppContext } from "./WhatsAppTool.js";

/** What the card may say it was showing before a read. */
const SHOWING = ["nothing", "pairing", "connecting"] as const;

const inputSchema = {
  was: z
    .enum(SHOWING)
    .optional()
    .describe(
      "What the card was showing before this read. Set by the card; it changes nothing in the answer.",
    ),
};

/**
 * `whatsapp-pairing-watch`: the pairing card's own look at the line.
 *
 * For the card alone: a host calls it for the card and never offers it to
 * the model. It only reads. The runtime renews a running pairing's codes by
 * itself, so between the first code and the scan a look is all the card
 * needs, every few seconds, and a card opened again a day later can look
 * without starting anything. Starting a pairing stays with
 * `whatsapp-connect-line`.
 *
 * One read of the console per call and nothing else: no boards, no API.
 *
 * `was` is the card saying what it showed before. The server keeps nothing
 * between calls, so that is how an ending is told from a repeat: connected
 * after a code was on screen is a scan; connected with nothing on screen is
 * an old card opened again.
 */
export class WatchPairingTool extends McpTool<
  WhatsAppContext,
  typeof inputSchema
> {
  constructor(override readonly card: McpCard) {
    super();
  }

  readonly name = WATCH_TOOL;
  readonly title = "Watch the pairing";
  readonly description =
    "Used by the WhatsApp pairing card only. Reads whether the phone is linked yet and, while a pairing is running, the code now out. It starts, renews and changes nothing.";
  readonly inputSchema = inputSchema;
  readonly group = CONNECT;
  override readonly audience = "card" as const;
  readonly annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  protected readonly failure = "Could not read the pairing.";

  protected async run(
    args: { was?: (typeof SHOWING)[number] },
    context: WhatsAppContext,
  ) {
    const note = (outcome: ToolOutcome) =>
      context.outcomes?.record(args, outcome);
    // The link is the same one the connect tool gave; the card already has it.
    const answer = new PairingAnswer(
      ConnectLineTool.links(context.team ?? "", context.clientName),
      true,
    );
    if (!context.pairing) {
      note({ kind: "watched", state: "cannot_pair", was: args.was });
      return answer.words({ kind: "no_token" });
    }
    const sighting = await new PairingSession(context.pairing).watch();
    const { state, output } = await answer.sighting(sighting);
    note({
      kind: "watched",
      state,
      was: args.was,
      ...(sighting.kind === "code"
        ? {
            attempt: sighting.code.attempt,
            leftMs: Math.max(0, sighting.code.expiresAtMs - Date.now()),
          }
        : {}),
    });
    return output;
  }
}
