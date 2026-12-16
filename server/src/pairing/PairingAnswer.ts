import type { ToolOutput } from "@calypsohq/elephant-mcp-server/kit";
import {
  PAIRING_CARD_KEY,
  type PairingCardPayload,
  type PairingCardState,
  type SightedState,
} from "../card/PairingCardPayload.js";
import type { PairingCode, PairingSighting } from "./PairingSession.js";
import {
  nextStep,
  type PairingLinks,
  type PairingMoment,
  retryHint,
  TO_SHOW,
} from "./PairingStep.js";
import { qrImage, qrSvg } from "./QrImage.js";

/** A moment that comes with a code: those are answered by `code`, not `words`. */
type CodeMoment = Extract<
  PairingMoment,
  { kind: "first" | "renewed" | "restarted" }
>;
type WordsMoment = Exclude<PairingMoment, CodeMoment>;

/** Said to the card in place of a code when the pairing service fails mid-watch. */
export class PairingUnavailable extends Error {
  constructor() {
    super("The pairing service did not answer.");
    this.name = "PairingUnavailable";
  }
}

/**
 * The answer for one moment of a pairing.
 *
 * The one place a pairing tool's result is shaped: which fields the model
 * reads, in which order, when a picture comes with them, and, for a caller
 * with the pairing card, what the card is handed beside them. The words
 * themselves are `PairingStep`'s; where the pairing stands is
 * `PairingSession`'s.
 */
export class PairingAnswer {
  constructor(
    private readonly links: PairingLinks,
    /** True for a caller whose tools bring the pairing card. */
    private readonly withCard = false,
    /** True when the caller's host is known to draw that card. */
    private readonly cardShown = false,
    /**
     * When the line last linked, where the caller knows. The card reports
     * on a line that was linked before, where it would otherwise introduce
     * itself.
     */
    private readonly lastConnectedAtMs?: number,
  ) {}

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
          this.cardShown,
        ),
      },
      image: { data: await qrImage(code.text), mimeType: "image/png" as const },
      ...(this.withCard ? this.forCard(await this.cardCode(code)) : {}),
    };
  }

  /** Every moment without a code: the state, the words and, short of connected, the link. */
  words(moment: WordsMoment, attempt?: number): ToolOutput {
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
        next_step: nextStep(moment, this.links, this.cardShown),
        ...(retry ? { to_retry: retry } : {}),
      },
      ...(this.withCard ? this.forCard(this.cardWords(moment)) : {}),
    };
  }

  /**
   * What the card's own read returns: the state in a word for the record,
   * and the card's part. The model is never offered this tool, so there are
   * no words for it to say.
   *
   * A pairing service that fails mid-watch is thrown, not answered: the
   * card tries again later, and a passing fault must not read as "you
   * cannot pair".
   */
  async sighting(
    sighting: PairingSighting,
  ): Promise<{ state: SightedState; output: ToolOutput }> {
    const payload = await this.cardSighting(sighting);
    // A look at the line never finds the welcome: that is the check's to offer.
    const state = payload.state as SightedState;
    return {
      state,
      output: { json: { state }, ...this.forCard(payload) },
    };
  }

  /**
   * The card's part for the connection check: the welcome that offers to
   * connect, the same offer for a line that was linked before, a line that
   * is connected or coming back by itself, or the sentence that says why it
   * cannot be paired from here and the page that fixes it.
   */
  forCheck(
    found:
      | { readonly kind: "welcome" }
      | {
          readonly kind: "relink" | "reconnecting";
          readonly lastDisconnectedAtMs?: number;
        }
      | { readonly kind: "connected"; readonly paused?: boolean }
      | {
          readonly kind: "cannot";
          readonly words: string;
          readonly fixLink: string;
        },
  ): Pick<ToolOutput, "forCard"> {
    switch (found.kind) {
      case "cannot":
        return this.forCard({
          ...this.card("cannot_pair"),
          words: found.words,
          fixLink: found.fixLink,
        });
      case "connected":
        return this.forCard({
          ...this.card("connected"),
          ...(found.paused ? { paused: true } : {}),
        });
      case "welcome":
        return this.forCard(this.card("welcome"));
      default:
        return this.forCard({
          ...this.card(found.kind),
          ...(found.lastDisconnectedAtMs
            ? { lastDisconnectedAtMs: found.lastDisconnectedAtMs }
            : {}),
        });
    }
  }

  private async cardSighting(
    sighting: PairingSighting,
  ): Promise<PairingCardPayload> {
    switch (sighting.kind) {
      case "code":
        return this.cardCode(sighting.code);
      case "connected":
      case "connecting":
      case "stopped":
        return this.card(sighting.kind);
      case "refused":
        if (sighting.reason === "unavailable") throw new PairingUnavailable();
        return this.cardWords({ kind: "refused", reason: sighting.reason });
    }
  }

  private async cardCode(code: PairingCode): Promise<PairingCardPayload> {
    return {
      ...this.card("pairing"),
      code: {
        svg: await qrSvg(code.text),
        seq: code.attempt,
        expiresAtMs: code.expiresAtMs,
      },
    };
  }

  /** The card's view of a moment without a code. */
  private cardWords(moment: WordsMoment): PairingCardPayload {
    switch (moment.kind) {
      case "connected":
      case "already_connected":
        return this.card("connected");
      case "connecting":
        return this.card("connecting");
      case "too_many":
        return this.card("stopped");
      case "use_channels":
        return this.cannot(moment, this.links.channels);
      case "no_token":
        return this.cannot(moment, this.links.pairing);
      case "refused":
        return this.cannot(
          moment,
          moment.reason === "full" || moment.reason === "unentitled"
            ? this.links.billing
            : this.links.pairing,
        );
    }
  }

  private cannot(moment: WordsMoment, fixLink: string): PairingCardPayload {
    return {
      ...this.card("cannot_pair"),
      words: nextStep(moment, this.links),
      fixLink,
    };
  }

  private card(state: PairingCardState): PairingCardPayload {
    return {
      v: 1,
      state,
      serverNowMs: Date.now(),
      link: this.links.pairing,
      ...(this.lastConnectedAtMs
        ? { lastConnectedAtMs: this.lastConnectedAtMs }
        : {}),
    };
  }

  private forCard(payload: PairingCardPayload): Pick<ToolOutput, "forCard"> {
    return { forCard: { [PAIRING_CARD_KEY]: payload } };
  }
}
