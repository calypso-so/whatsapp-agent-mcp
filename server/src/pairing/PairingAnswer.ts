import type { ToolOutput } from "@calypsohq/elephant-mcp-server/kit";
import type { PairingCode } from "./PairingSession.js";
import {
  nextStep,
  type PairingLinks,
  type PairingMoment,
  retryHint,
  TO_SHOW,
} from "./PairingStep.js";
import { qrImage } from "./QrImage.js";

/** A moment that comes with a code: those are answered by `code`, not `words`. */
type CodeMoment = Extract<
  PairingMoment,
  { kind: "first" | "renewed" | "restarted" }
>;

/**
 * The answer to the person for one moment of a pairing.
 *
 * The one place the tool's result is shaped: which fields the model reads,
 * in which order, and when a picture comes with them. The words themselves
 * are `PairingStep`'s; where the pairing stands is `PairingSession`'s.
 */
export class PairingAnswer {
  constructor(private readonly links: PairingLinks) {}

  /**
   * A code to scan: the picture first, then the seconds, the link and the
   * words. The code's own text comes too (`qr_code`), for the agent whose
   * host does not show a tool's picture and draws the code itself.
   */
  async code(code: PairingCode): Promise<ToolOutput> {
    return {
      json: {
        state: "pairing",
        attempt: code.attempt,
        qr_valid_for_seconds: code.seconds,
        qr_expires_at: new Date(code.expiresAtMs).toISOString(),
        // The same text the picture encodes, for an agent that draws it.
        qr_code: code.text,
        to_show: TO_SHOW,
        pairing_link: this.links.pairing,
        next_step: nextStep(
          { kind: code.arrival, seconds: code.seconds },
          this.links,
        ),
      },
      image: { data: await qrImage(code.text), mimeType: "image/png" as const },
    };
  }

  /** Every moment without a code: the state, the words and, short of connected, the link. */
  words(
    moment: Exclude<PairingMoment, CodeMoment>,
    attempt?: number,
  ): ToolOutput {
    const state =
      moment.kind === "connected" || moment.kind === "already_connected"
        ? "connected"
        : moment.kind === "connecting"
          ? "connecting"
          : moment.kind === "too_many"
            ? "pairing"
            : "not_paired";
    const retry = retryHint(moment);
    return {
      json: {
        state,
        ...(attempt ? { attempt } : {}),
        ...(moment.kind === "refused" ? { reason: moment.reason } : {}),
        ...(state !== "connected" ? { pairing_link: this.links.pairing } : {}),
        next_step: nextStep(moment, this.links),
        ...(retry ? { to_retry: retry } : {}),
      },
    };
  }
}
