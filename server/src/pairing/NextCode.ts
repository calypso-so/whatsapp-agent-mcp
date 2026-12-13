import type { LineStatus } from "../api/WhatsAppPairing.js";
import { codeExpiresAt, givenUp, isConnected } from "./PairingStep.js";

/** How often the line is read while a code is waited out. */
export const POLL_MS = 1_500;
/** How long past a code's expiry the next one is still waited for. */
export const GRACE_MS = 4_000;
/** The longest one call waits, whatever the stamps say. */
export const MAX_WAIT_MS = 16_000;

export type NextCodeTiming = {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

const REAL_TIMING: NextCodeTiming = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Waits out a pairing code that is about to lapse.
 *
 * The runtime replaces a code by itself when WhatsApp sends the next one, so
 * a code with a few seconds left is not shown: the line is read again until
 * something else is there. Reading only: nothing is started or replaced.
 */
export class NextCode {
  constructor(
    private readonly read: () => Promise<LineStatus>,
    private readonly timing: NextCodeTiming = REAL_TIMING,
  ) {}

  /**
   * The first status that is no longer the lapsing code: the next code, a
   * line that connected, a pairing the runtime gave up on. When none comes
   * in time, the last status read.
   */
  async after(lapsing: LineStatus): Promise<LineStatus> {
    const { now, sleep } = this.timing;
    const started = now();
    const until = Math.min(
      started + MAX_WAIT_MS,
      Math.max(codeExpiresAt(lapsing), started) + GRACE_MS,
    );
    let current = lapsing;
    while (now() < until) {
      await sleep(POLL_MS);
      current = await this.read();
      if (!NextCode.same(lapsing, current)) break;
    }
    return current;
  }

  private static same(lapsing: LineStatus, current: LineStatus): boolean {
    if (isConnected(current) || givenUp(current)) return false;
    return NextCode.code(current) === NextCode.code(lapsing);
  }

  private static code(status: LineStatus): string {
    return typeof status.qr === "string" ? status.qr.trim() : "";
  }
}
