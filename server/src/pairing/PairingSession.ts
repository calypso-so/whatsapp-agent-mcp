import {
  type LineStatus,
  type PairingRefusal,
  PairingRefused,
  type WhatsAppPairing,
} from "../api/WhatsAppPairing.js";
import { NextCode } from "./NextCode.js";
import {
  attemptOf,
  codeExpiresAt,
  codeText,
  decide,
  givenUp,
  isConnected,
  isPairing,
  MAX_CODES,
  secondsToSay,
} from "./PairingStep.js";

/** A code that is worth showing, and how it came to be the one shown. */
export type PairingCode = {
  /** The text WhatsApp expects: what the picture encodes. The secret of a pairing. */
  readonly text: string;
  /** Which code of this pairing it is, from 1. */
  readonly attempt: number;
  /** The seconds to tell the person: what it has left, less a round trip. */
  readonly seconds: number;
  readonly expiresAtMs: number;
  /** The first of a pairing, a later one, or the first of a pairing started over. */
  readonly arrival: "first" | "renewed" | "restarted";
  /** True when it was already out and still good, so nothing was asked of the runtime. */
  readonly reused: boolean;
};

/** The console said no, or did not answer. */
type Refused = {
  readonly kind: "refused";
  readonly reason: PairingRefusal;
  /** The console's HTTP status; null when it did not answer at all. */
  readonly httpStatus: number | null;
};

/**
 * Where a pairing stands after one step.
 *
 * `lineBefore` is the line as it was read before the step acted on it;
 * absent when the console refused or failed that first read.
 */
export type PairingProgress = { readonly lineBefore?: LineStatus } & (
  | { readonly kind: "connected" }
  /** A phone is mid-scan or the socket is opening: no code to show. */
  | { readonly kind: "connecting" }
  /** More codes than a pairing has: the link takes over. */
  | { readonly kind: "too_many"; readonly attempt: number }
  | { readonly kind: "code"; readonly code: PairingCode }
  | Refused
);

/**
 * What a look at the line finds, with nothing asked of the runtime.
 * `stopped`: no pairing is running, because the codes ran out or because
 * none was started.
 */
export type PairingSighting =
  | { readonly kind: "connected" }
  | { readonly kind: "connecting" }
  | { readonly kind: "code"; readonly code: PairingCode }
  | { readonly kind: "stopped" }
  | Refused;

/**
 * The pairing of one person's line, a step at a time.
 *
 * `begin` reads the line, decides (`PairingStep`), and does the one thing
 * the decision asks of the runtime: nothing, a wait for the next code, a
 * request for the current code, or a new socket. `watch` only reads. What
 * comes back is where the pairing stands, never an exception for a refusal:
 * the console's "no" is an ordinary answer. The tools turn that into words
 * and a picture; this class knows neither.
 */
export class PairingSession {
  constructor(private readonly door: WhatsAppPairing) {}

  /** Start the pairing, or pick up the one running. */
  async begin(): Promise<PairingProgress> {
    let lineBefore: LineStatus | undefined;
    try {
      let line = await this.door.status();
      lineBefore = line;
      let action = decide(line, Date.now());
      let waited = false;
      if (action.kind === "wait") {
        // The code out has seconds left and the runtime is about to replace
        // it: the next one is shown instead, at the start of its life.
        line = await new NextCode(() => this.door.status()).after(line);
        waited = true;
        action = decide(line, Date.now());
        // Still the same code: ask the runtime once, as for any other line.
        if (action.kind === "wait") action = { kind: "pair" };
      }
      if (action.kind === "connected") return { kind: "connected", lineBefore };

      let status =
        action.kind === "reuse"
          ? line
          : await this.door.pair(action.kind === "fresh");
      // The runtime answers a start at once, and the line it describes may
      // still carry the last code of a run that ended. A code past its time
      // is never handed out: the new run's first code is waited for, and
      // when none comes in time the answer is that the line is on its way.
      if (action.kind !== "reuse" && PairingSession.lapsed(status)) {
        status = await new NextCode(() => this.door.status()).after(status);
        if (isConnected(status)) return { kind: "connected", lineBefore };
        if (PairingSession.lapsed(status)) {
          return { kind: "connecting", lineBefore };
        }
      }
      if (isConnected(status)) return { kind: "connected", lineBefore };

      const text = codeText(status);
      if (!text) return { kind: "connecting", lineBefore };

      const attempt = attemptOf(status);
      if (attempt > MAX_CODES) return { kind: "too_many", attempt, lineBefore };

      return {
        kind: "code",
        lineBefore,
        code: PairingSession.code(status, {
          expiresAtMs: action.kind === "reuse" ? action.expiresAtMs : undefined,
          restarted: action.kind === "fresh",
          // A code that was waited for is a new one, not the one seen before.
          reused: action.kind === "reuse" && !waited,
        }),
      };
    } catch (error) {
      if (error instanceof PairingRefused) {
        return { ...PairingSession.refusal(error), lineBefore };
      }
      throw error;
    }
  }

  /**
   * Look at the line and say what is there. Nothing is started, renewed or
   * replaced: the runtime renews a running pairing's codes by itself, so a
   * look is all the pairing card needs between a code and the scan.
   */
  async watch(): Promise<PairingSighting> {
    try {
      const line = await this.door.status();
      if (isConnected(line)) return { kind: "connected" };
      if (givenUp(line) || !isPairing(line)) return { kind: "stopped" };
      if (!codeText(line)) return { kind: "connecting" };
      if (attemptOf(line) > MAX_CODES) return { kind: "stopped" };
      return {
        kind: "code",
        code: PairingSession.code(line, { restarted: false, reused: true }),
      };
    } catch (error) {
      if (error instanceof PairingRefused) return PairingSession.refusal(error);
      throw error;
    }
  }

  /** The status carries a code, and that code's time is up. */
  private static lapsed(status: LineStatus): boolean {
    const expiresAtMs = codeExpiresAt(status);
    return (
      Boolean(codeText(status)) && expiresAtMs > 0 && expiresAtMs <= Date.now()
    );
  }

  private static code(
    status: LineStatus,
    how: { expiresAtMs?: number; restarted: boolean; reused: boolean },
  ): PairingCode {
    const attempt = attemptOf(status);
    const stamped = how.expiresAtMs ?? codeExpiresAt(status);
    const now = Date.now();
    const seconds = secondsToSay(stamped, now);
    return {
      text: codeText(status),
      attempt,
      seconds,
      expiresAtMs: stamped || now + seconds * 1000,
      arrival: how.restarted ? "restarted" : attempt > 1 ? "renewed" : "first",
      reused: how.reused,
    };
  }

  private static refusal(error: PairingRefused): Refused {
    return {
      kind: "refused",
      reason: error.kind,
      httpStatus: error.httpStatus,
    };
  }
}
