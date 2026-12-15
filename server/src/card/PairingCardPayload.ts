/**
 * What the pairing card is handed, and nothing else it may rely on.
 *
 * The one contract between the server and the card. The server writes it
 * into a tool result's `_meta` under `PAIRING_CARD_KEY`; the host hands that
 * part to the card and keeps it from the model. This file is compiled into
 * both, so the two cannot drift.
 */

/** The key the payload travels under in a result's `_meta`. */
export const PAIRING_CARD_KEY = "pairing";

/** The tool the card reads the line with, and the one that starts a pairing. */
export const WATCH_TOOL = "whatsapp-pairing-watch";
export const CONNECT_TOOL = "whatsapp-connect-line";
/** The tool that checks the connection: with the card, its answer draws the welcome. */
export const STATUS_TOOL = "whatsapp-connection-status";

export type PairingCardState =
  /** No line is connected and one can be paired here: the card offers to. */
  | "welcome"
  /** A code is out. `code` says which and until when. */
  | "pairing"
  /** A phone is mid-scan, or the socket is opening: no code to show. */
  | "connecting"
  | "connected"
  /** No pairing is running: the codes ran out, or none was started. */
  | "stopped"
  /** Pairing is not possible from here; `words` says why and `fixLink` where to go. */
  | "cannot_pair";

/** What the card's own read of the line can find. */
export type SightedState = Exclude<PairingCardState, "welcome">;

export type PairingCardCode = {
  /** The code, drawn: one `<svg>` document. The card shows it as a picture. */
  readonly svg: string;
  /** Which code of the pairing this is, from 1. A new number is a new code. */
  readonly seq: number;
  /** When it stops working, on the server's clock. */
  readonly expiresAtMs: number;
};

export type PairingCardPayload = {
  readonly v: 1;
  readonly state: PairingCardState;
  /** The server's clock when this was written: the card sets its own by it. */
  readonly serverNowMs: number;
  /** The pairing page, for a bigger screen. */
  readonly link: string;
  readonly code?: PairingCardCode;
  /** For `cannot_pair`: the sentence to show, as the model is given it. */
  readonly words?: string;
  /** For `cannot_pair`: the page that fixes it. */
  readonly fixLink?: string;
};

const STATES: ReadonlySet<string> = new Set([
  "welcome",
  "pairing",
  "connecting",
  "connected",
  "stopped",
  "cannot_pair",
]);

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function https(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("https://");
}

/**
 * The payload inside a tool result, or null when the result carries none
 * that can be trusted: a host that kept `_meta` back, an older server, a
 * shape this card does not know. The card then reads the line itself.
 */
export function readPairingCardPayload(
  result: unknown,
): PairingCardPayload | null {
  const found = record(record(record(result)?._meta)?.[PAIRING_CARD_KEY]);
  if (found?.v !== 1) return null;
  if (typeof found.state !== "string" || !STATES.has(found.state)) return null;
  if (typeof found.serverNowMs !== "number" || !https(found.link)) return null;
  const code = record(found.code);
  if (found.state === "pairing") {
    if (
      !code ||
      typeof code.svg !== "string" ||
      !code.svg.startsWith("<svg") ||
      typeof code.seq !== "number" ||
      typeof code.expiresAtMs !== "number"
    ) {
      return null;
    }
  }
  return {
    v: 1,
    state: found.state as PairingCardState,
    serverNowMs: found.serverNowMs,
    link: found.link,
    ...(found.state === "pairing" && code
      ? {
          code: {
            svg: code.svg as string,
            seq: code.seq as number,
            expiresAtMs: code.expiresAtMs as number,
          },
        }
      : {}),
    ...(typeof found.words === "string" ? { words: found.words } : {}),
    ...(https(found.fixLink) ? { fixLink: found.fixLink } : {}),
  };
}
