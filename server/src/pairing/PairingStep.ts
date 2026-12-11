import type { LineStatus, PairingRefusal } from "../api/WhatsAppPairing.js";

/**
 * The pairing, one call at a time, decided from what the runtime says.
 *
 * Pure: a status in, one action out; a code and its expiry in, the seconds
 * to say and the words to say them with. The tool does the calling.
 *
 * The rule the web console follows is kept here: a code that is still good
 * is shown as it is (a fresh socket under a phone mid-scan kills the scan);
 * a code about to lapse is asked for again on the same socket, which returns
 * the current one; only a line the runtime has given up on gets a new
 * socket. WhatsApp keeps a code for sixty seconds.
 */

export type PairingAction =
  /** The line is connected: nothing to scan. */
  | { readonly kind: "connected" }
  /** A code is out and still good: show it as it is. */
  | {
      readonly kind: "reuse";
      readonly qr: string;
      readonly expiresAtMs: number;
    }
  /** Ask the runtime for the current code (a running pairing), or start one. */
  | { readonly kind: "pair" }
  /** The runtime gave this pairing up: start over on a new socket. */
  | { readonly kind: "fresh" };

/** Codes shown in this pairing so far, from the runtime's own clock. */
export type Attempt = number;

/** The runtime stops offering codes by itself; so does this tool, one code later. */
export const MAX_CODES = 6;
/** A code with less than this left is not worth showing: the round trip would eat it. */
export const MIN_SECONDS_WORTH_SHOWING = 20;
/** What a round trip through the model costs the person, taken off what is said. */
export const ROUND_TRIP_SECONDS = 5;
export const QR_LIFETIME_MS = 60_000;

const PAIRING_STATUSES = new Set(["pairing", "connecting", "restarting"]);
const GIVEN_UP_STATUSES = new Set([
  "logged_out",
  "runtime_unavailable",
  "disconnected",
]);
const QR_REFS_ENDED = "qr refs attempts ended";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function metadata(status: LineStatus): Record<string, unknown> {
  const meta = status.metadata;
  return meta && typeof meta === "object"
    ? (meta as Record<string, unknown>)
    : {};
}

/** When the code the status carries lapses, as the runtime stamped it; a guess of sixty seconds from its issue when it did not. */
export function codeExpiresAt(status: LineStatus): number {
  const stamped =
    number(metadata(status).pairingQrExpiresAtUnix) ||
    number(status.pairingQrExpiresAtUnix);
  if (stamped) return stamped;
  const issued =
    number(status.qr_updated_at_unix) || number(status.qrUpdatedAtUnix);
  return issued ? issued + QR_LIFETIME_MS : 0;
}

export function isConnected(status: LineStatus): boolean {
  return status.connected === true || text(status.status) === "connected";
}

/** The runtime has stopped this pairing: only a new socket can give a code. */
export function givenUp(status: LineStatus): boolean {
  if (GIVEN_UP_STATUSES.has(text(status.status).toLowerCase())) return true;
  const lastError = text(status.last_error).toLowerCase();
  if (lastError.includes(QR_REFS_ENDED)) return true;
  const reason = text(metadata(status).disconnectReasonCategory).toLowerCase();
  return reason === "qr_expired";
}

export function decide(status: LineStatus, nowMs: number): PairingAction {
  if (isConnected(status)) return { kind: "connected" };
  if (givenUp(status)) return { kind: "fresh" };
  const qr = text(status.qr);
  const expiresAtMs = codeExpiresAt(status);
  const pairing = PAIRING_STATUSES.has(text(status.status).toLowerCase());
  if (
    pairing &&
    qr &&
    expiresAtMs - nowMs >= MIN_SECONDS_WORTH_SHOWING * 1000
  ) {
    return { kind: "reuse", qr, expiresAtMs };
  }
  return { kind: "pair" };
}

/** How many codes this pairing has issued, from when it started to the newest code. */
export function attemptOf(status: LineStatus): Attempt {
  const started =
    number(metadata(status).pairingStartedAtUnix) ||
    number(status.pairingStartedAtUnix);
  const newest =
    number(status.qr_updated_at_unix) || number(status.qrUpdatedAtUnix);
  if (!started || !newest || newest < started) return 1;
  return Math.floor((newest - started) / QR_LIFETIME_MS) + 1;
}

/** The seconds to tell the person: what the code has, less a round trip; never negative, never more than a code lives. */
export function secondsToSay(expiresAtMs: number, nowMs: number): number {
  const most = QR_LIFETIME_MS / 1000 - ROUND_TRIP_SECONDS;
  if (!expiresAtMs) return most;
  return Math.min(
    most,
    Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000) - ROUND_TRIP_SECONDS),
  );
}

export type PairingMoment =
  | { readonly kind: "first"; readonly seconds: number }
  | { readonly kind: "renewed"; readonly seconds: number }
  | { readonly kind: "restarted"; readonly seconds: number }
  | { readonly kind: "connecting" }
  | { readonly kind: "connected" }
  | { readonly kind: "already_connected" }
  | { readonly kind: "too_many" }
  | { readonly kind: "use_channels" }
  | { readonly kind: "refused"; readonly reason: PairingRefusal }
  | { readonly kind: "no_token" };

export type PairingLinks = {
  readonly pairing: string;
  readonly channels: string;
  readonly billing: string;
  readonly reconnect: string;
};

const SCAN = "open WhatsApp → Linked devices → Link a device";

/** The words for each moment, said as written. One link at most, and always the way to a bigger screen. */
export function nextStep(moment: PairingMoment, links: PairingLinks): string {
  switch (moment.kind) {
    case "first":
      return `Scan this with the phone that has your WhatsApp: ${SCAN}. This code works for about ${moment.seconds} seconds. If it fades before you scan, just say "new code" and I'll show another. Prefer a bigger screen? Open ${links.pairing}.`;
    case "renewed":
      return `Here's a fresh code, good for about ${moment.seconds} seconds. Same steps: ${SCAN}. Say "new code" whenever you need another, or open ${links.pairing}.`;
    case "restarted":
      return `The last codes expired unscanned, so I started a new pairing. This code works for about ${moment.seconds} seconds: ${SCAN}. Or open ${links.pairing}.`;
    case "connecting":
      return 'Your phone is connecting. Give it a few seconds, then ask me "is it connected?".';
    case "connected":
      return "Your WhatsApp is connected. New chats will show up on your boards from here on. Want the brief of what's waiting?";
    case "already_connected":
      return "Your WhatsApp is already connected; nothing to scan.";
    case "too_many":
      return `I've shown ${MAX_CODES} codes without a scan. Open ${links.pairing}: that page renews the code on its own while you get your phone ready.`;
    case "use_channels":
      return `This workspace uses the WhatsApp Business connection, so there is no code to scan. It is managed at ${links.channels}.`;
    case "no_token":
      return `This connection signed in with a project key, and pairing from the chat needs a Calypso sign-in. Open ${links.pairing} to scan the code there.`;
    case "refused":
      return refusal(moment.reason, links);
  }
}

/**
 * Said to the calling agent, never to the person, when free lines were full:
 * only another connect call finds out whether one has freed up. The status
 * tool reads the line, not the room left for free lines.
 */
export const TO_RETRY =
  "To try again, call whatsapp-connect-line again when the user asks. whatsapp-connection-status does not show whether a free line is available.";

/**
 * Said to the calling agent, never to the person, with every code: what the
 * code's own text (`qr_code`) is for. A host that does not show a tool's
 * picture leaves the agent to draw the code; the text is for that and for
 * nothing else.
 */
export const TO_SHOW =
  "If the image is not shown to the user, draw `qr_code` as a QR code and show that. Never write `qr_code` out as text or send it anywhere else. It stops working at `qr_expires_at`.";

/** The agent's way to try again, for the one refusal that passes by itself. */
export function retryHint(moment: PairingMoment): string | undefined {
  return moment.kind === "refused" && moment.reason === "full"
    ? TO_RETRY
    : undefined;
}

function refusal(reason: PairingRefusal, links: PairingLinks): string {
  switch (reason) {
    case "full":
      return `Free WhatsApp lines are full right now. To try again, ask me to connect WhatsApp again later: checking the connection does not show when a line frees up. Or connect right away on a paid plan at ${links.billing}.`;
    case "unentitled":
      return `This workspace has no active plan yet. Choose one at ${links.billing}; the code shows here once it has.`;
    case "forbidden":
      return "This connection cannot pair this workspace. Reconnect WhatsApp Agent and pick the workspace again.";
    case "unauthorized":
      return `This connection was made before pairing from the chat existed. Reconnect WhatsApp Agent once and it will show the code here. Until then, open ${links.reconnect}.`;
    case "unavailable":
      return `The pairing service did not answer. Try again in a moment, or open ${links.pairing}.`;
  }
}
