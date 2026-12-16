import {
  type PairingCardPayload,
  readPairingCardPayload,
} from "./PairingCardPayload.js";

/**
 * The pairing card's rules, with no page and no host in them.
 *
 * The page (`card/`) draws what this class says to show and tells it what
 * the person pressed; the host link carries its reads. Both are handed in,
 * so every rule here is tested without a browser.
 */

/** How often the line is read while a code is out. */
export const READ_EVERY_MS = 3_000;
/** How often while a phone is mid-scan: the ending is seconds away. */
export const READ_WHILE_CONNECTING_MS = 2_000;
/** How long a card keeps reading by itself after it opens, or after a press. */
export const WATCH_FOR_MS = 5 * 60_000;
/** Pairings a card may start by itself after one ran out in front of the person. */
export const RESTARTS_BY_ITSELF = 1;
/** Reads that may fail in a row before the card stops and says so. */
export const FAILURES_BEFORE_STOPPING = 5;
/** The wait after each failed read in a row. */
export const RETRY_AFTER_MS = [3_000, 6_000, 12_000, 15_000] as const;
/** WhatsApp keeps the first code of a pairing sixty seconds, the rest twenty. */
const FIRST_CODE_MS = 60_000;
const LATER_CODE_MS = 20_000;

/** What the card says it was showing, when it reads the line. */
export type Showing = "nothing" | "pairing" | "connecting";

/** What the page draws. Times are on the server's clock (`PairingClock`). */
export type CardView =
  | { readonly kind: "loading" }
  /** Nothing is connected yet: what this is, why it is safe, and one button. */
  | { readonly kind: "welcome" }
  /** A line that was linked before is not now: when, and one button. */
  | {
      readonly kind: "relink";
      readonly lastConnectedAtMs?: number;
      readonly lastDisconnectedAtMs?: number;
    }
  /** The line is coming back by itself. */
  | { readonly kind: "reconnecting"; readonly lastDisconnectedAtMs?: number }
  /**
   * The card is on a phone, which cannot scan its own screen: how to go on
   * from a second one, in place of a code nobody could scan.
   */
  | { readonly kind: "second_screen" }
  | {
      readonly kind: "code";
      readonly svg: string;
      readonly seq: number;
      readonly expiresAtMs: number;
      /** The code's whole life, for the bar that runs down. */
      readonly lifetimeMs: number;
    }
  | { readonly kind: "connecting" }
  | {
      readonly kind: "connected";
      /** When it linked, where the answer said. */
      readonly sinceMs?: number;
      /** Linked, and new conversations are paused. */
      readonly paused?: boolean;
    }
  | {
      readonly kind: "stopped";
      /** The codes ran out; the card stopped reading by itself; reads kept failing. */
      readonly why: "ran_out" | "paused" | "trouble";
    }
  | {
      readonly kind: "cannot";
      readonly words: string;
      readonly fixLink: string;
    };

/**
 * What the card says about itself with a read, for the server's log. It
 * changes nothing in the answer.
 */
export type CardReport = {
  /** How long the card was out of view since the last read that was answered. */
  readonly hiddenMs: number;
  /** Reads that failed in a row before this one. */
  readonly failed: number;
};

/** The card's two calls, through the host, to this server's own tools. */
export interface CardHost {
  /** Read the line. Starts nothing. */
  watch(was: Showing, report: CardReport): Promise<unknown>;
  /** Start a pairing, or pick up the one running. */
  connect(): Promise<unknown>;
}

/** Time and the page's visibility, handed in so tests can hold both. */
export interface CardTimers {
  now(): number;
  /** Run once after `ms`; the function returned cancels it. */
  after(ms: number, run: () => void): () => void;
  /** False while the card is scrolled away or the tab is hidden. */
  visible(): boolean;
  /** True when the card is on a phone: the device that would have to scan it. */
  onAPhone(): boolean;
}

/** The server's clock, as far as the card knows it. */
export class PairingClock {
  private ahead = 0;

  constructor(private readonly local: () => number) {}

  /** Set from an answer that was just asked for; never from one kept by the host. */
  sync(serverNowMs: number): void {
    this.ahead = serverNowMs - this.local();
  }

  serverNow(): number {
    return this.local() + this.ahead;
  }
}

export class PairingCardController {
  readonly clock: PairingClock;
  /** The pairing page, for a bigger screen; empty until an answer names it. */
  link = "";
  /**
   * An answer said this line was linked before. The card then reports on a
   * line from start to end; it never goes back to introducing itself.
   */
  linkedBefore = false;

  private view: CardView = { kind: "loading" };
  /** A code that was really live has been on screen since the card opened or was pressed. */
  private sawLiveCode = false;
  private restarts = 0;
  private failures = 0;
  private busy = false;
  private ended = false;
  private watchingSince: number;
  private cancel: (() => void) | undefined;
  /** When the card went out of view; unset while it is in view. */
  private hiddenSince: number | undefined;
  /** Time out of view not yet told to the server. */
  private hiddenMs = 0;
  /** The person said their WhatsApp is on another phone than this one. */
  private anotherPhone = false;

  constructor(
    private readonly host: CardHost,
    private readonly timers: CardTimers,
    private readonly show: (view: CardView) => void,
  ) {
    this.clock = new PairingClock(() => timers.now());
    this.watchingSince = timers.now();
    if (!timers.visible()) this.hiddenSince = timers.now();
  }

  /**
   * The result the host handed the card when it drew it. It may be seconds
   * old or days old: a host shows a kept conversation with the result it
   * kept. So it is drawn only as far as it can still be true, it never
   * starts anything, and the line is read once straight away.
   */
  delivered(result: unknown): void {
    const payload = readPairingCardPayload(result);
    if (payload?.state === "cannot_pair") {
      // Why pairing is not possible is known only to the call that tried.
      this.apply(payload, false);
      return;
    }
    if (payload) this.apply(payload, false);
    this.read();
  }

  /** The person pressed "Connect WhatsApp", "Reconnect WhatsApp" or "Start again". */
  pressedStart(): void {
    if (this.needsASecondScreen()) {
      // Nothing is started: a code here could not be scanned.
      this.secondScreen();
      return;
    }
    this.ended = false;
    this.restarts = 0;
    this.failures = 0;
    this.sawLiveCode = false;
    this.watchingSince = this.timers.now();
    this.start();
  }

  /**
   * The person is on a phone and their WhatsApp is on another one, which can
   * scan this screen: the code is shown after all.
   */
  pressedAnotherPhone(): void {
    this.anotherPhone = true;
    this.pressedStart();
  }

  /** The card went out of view: scrolled away, or its tab or app left. */
  wentAway(): void {
    this.hiddenSince ??= this.timers.now();
  }

  /** The card came back into view. */
  cameBack(): void {
    if (this.hiddenSince !== undefined) {
      this.hiddenMs += this.timers.now() - this.hiddenSince;
      this.hiddenSince = undefined;
    }
    if (!this.ended) this.read();
  }

  /** The host is taking the card away. */
  stop(): void {
    this.end();
  }

  private apply(payload: PairingCardPayload, fresh: boolean): void {
    if (fresh) this.clock.sync(payload.serverNowMs);
    this.link = payload.link;
    if (
      payload.lastConnectedAtMs !== undefined ||
      payload.state === "relink" ||
      payload.state === "reconnecting"
    ) {
      this.linkedBefore = true;
    }
    switch (payload.state) {
      case "welcome":
        // Starts nothing and reads nothing by itself: the person presses.
        this.draw({ kind: "welcome" });
        return;
      case "relink":
        // The same, for a line that was linked before.
        this.draw({ kind: "relink", ...PairingCardController.times(payload) });
        return;
      case "reconnecting":
        // Nothing to press: the read that follows looks for it coming back.
        this.draw({
          kind: "reconnecting",
          ...(payload.lastDisconnectedAtMs
            ? { lastDisconnectedAtMs: payload.lastDisconnectedAtMs }
            : {}),
        });
        return;
      case "connected": {
        // A kept "connected" is confirmed by the read that follows it. That
        // read looks at the line and nothing else, so what an earlier answer
        // said of it (since when, and whether new chats are paused) stands.
        if (fresh) this.end();
        const known = this.view.kind === "connected" ? this.view : undefined;
        const sinceMs = payload.lastConnectedAtMs ?? known?.sinceMs;
        this.draw({
          kind: "connected",
          ...(sinceMs ? { sinceMs } : {}),
          ...((payload.paused ?? known?.paused) ? { paused: true } : {}),
        });
        return;
      }
      case "cannot_pair":
        this.end();
        this.draw({
          kind: "cannot",
          words: payload.words ?? "",
          fixLink: payload.fixLink ?? payload.link,
        });
        return;
      case "connecting":
        // For a line coming back by itself, an opening socket is that.
        if (this.view.kind !== "reconnecting")
          this.draw({ kind: "connecting" });
        if (fresh) this.readAfter(READ_WHILE_CONNECTING_MS);
        return;
      case "pairing":
        this.code(payload, fresh);
        return;
      case "stopped":
        if (fresh) this.ranOut();
        return;
    }
  }

  private code(payload: PairingCardPayload, fresh: boolean): void {
    const code = payload.code;
    if (!code) return;
    const left = code.expiresAtMs - this.clock.serverNow();
    if (left <= 0) {
      // A code past its time is never drawn. The next one is a read away.
      if (this.view.kind !== "code") this.draw({ kind: "loading" });
      if (fresh) this.readAfter(1_000);
      return;
    }
    if (this.needsASecondScreen()) {
      // A pairing asked for in words is running, and its code is not shown
      // where it cannot be scanned. It ends by itself when nobody scans.
      this.secondScreen();
      return;
    }
    if (fresh) this.sawLiveCode = true;
    this.draw({
      kind: "code",
      svg: code.svg,
      seq: code.seq,
      expiresAtMs: code.expiresAtMs,
      lifetimeMs: code.seq === 1 ? FIRST_CODE_MS : LATER_CODE_MS,
    });
    // The next code arrives as this one lapses: look then, not seconds later.
    if (fresh) this.readAfter(Math.min(READ_EVERY_MS, left + 400));
  }

  /** A fresh read found no pairing running. */
  private ranOut(): void {
    // Behind an offer to connect, that is what was expected: it stays as it is.
    if (this.offering()) {
      this.end();
      return;
    }
    // A line coming back has no pairing either: keep looking for it.
    if (this.view.kind === "reconnecting") {
      if (this.stillWatching()) this.readAfter(READ_EVERY_MS);
      else this.end();
      return;
    }
    const mayRestart =
      this.sawLiveCode &&
      this.restarts < RESTARTS_BY_ITSELF &&
      this.stillWatching() &&
      this.timers.visible();
    if (!mayRestart) {
      this.end();
      this.draw({ kind: "stopped", why: "ran_out" });
      return;
    }
    this.restarts += 1;
    this.start();
  }

  /** Ask for a pairing: only ever after a press, or once for a person who had a code in front of them. */
  private start(): void {
    if (this.busy) return;
    this.cancelTimer();
    this.busy = true;
    this.draw({ kind: "loading" });
    this.host.connect().then(
      (result) => {
        this.busy = false;
        const payload = PairingCardController.answer(result);
        if (!payload) {
          this.end();
          this.draw({ kind: "stopped", why: "trouble" });
          return;
        }
        this.failures = 0;
        this.apply(payload, true);
      },
      () => {
        this.busy = false;
        this.end();
        this.draw({ kind: "stopped", why: "trouble" });
      },
    );
  }

  private read(): void {
    if (this.ended || this.busy) return;
    this.cancelTimer();
    if (!this.stillWatching()) {
      this.end();
      // An offer left open has nothing that stopped, and neither has a line
      // that was coming back: each stays as it is.
      if (!this.offering() && this.view.kind !== "reconnecting") {
        this.draw({ kind: "stopped", why: "paused" });
      }
      return;
    }
    // Out of view, nothing is read; `cameBack` picks it up.
    if (!this.timers.visible()) return;
    this.busy = true;
    const hiddenMs = this.hiddenMs;
    this.host.watch(this.showing(), { hiddenMs, failed: this.failures }).then(
      (result) => {
        this.busy = false;
        const payload = PairingCardController.answer(result);
        if (!payload) {
          this.failed();
          return;
        }
        // Told once: a read that failed keeps it for the next.
        this.hiddenMs -= hiddenMs;
        this.failures = 0;
        this.apply(payload, true);
      },
      () => {
        this.busy = false;
        this.failed();
      },
    );
  }

  private failed(): void {
    if (this.ended) return;
    // The read behind an offer only confirms it; when it fails the offer stands.
    if (this.offering()) {
      this.end();
      return;
    }
    this.failures += 1;
    if (this.failures >= FAILURES_BEFORE_STOPPING) {
      this.end();
      // No code failed to load for a line that was coming back by itself.
      if (this.view.kind !== "reconnecting") {
        this.draw({ kind: "stopped", why: "trouble" });
      }
      return;
    }
    this.readAfter(
      RETRY_AFTER_MS[Math.min(this.failures, RETRY_AFTER_MS.length) - 1],
    );
  }

  /** The times an answer gave of the line, and only those it gave. */
  private static times(payload: PairingCardPayload): {
    lastConnectedAtMs?: number;
    lastDisconnectedAtMs?: number;
  } {
    return {
      ...(payload.lastConnectedAtMs
        ? { lastConnectedAtMs: payload.lastConnectedAtMs }
        : {}),
      ...(payload.lastDisconnectedAtMs
        ? { lastDisconnectedAtMs: payload.lastDisconnectedAtMs }
        : {}),
    };
  }

  /** A tool result the card can act on: not an error, and carrying its part. */
  private static answer(result: unknown): PairingCardPayload | null {
    if (
      result &&
      typeof result === "object" &&
      (result as { isError?: unknown }).isError === true
    ) {
      return null;
    }
    return readPairingCardPayload(result);
  }

  /** The card is offering to connect and waiting for a press. */
  private offering(): boolean {
    return (
      this.view.kind === "welcome" ||
      this.view.kind === "relink" ||
      this.view.kind === "second_screen"
    );
  }

  private needsASecondScreen(): boolean {
    return this.timers.onAPhone() && !this.anotherPhone;
  }

  /** Says how to go on from a second screen, and reads nothing until a press. */
  private secondScreen(): void {
    this.end();
    this.draw({ kind: "second_screen" });
  }

  private showing(): Showing {
    if (this.view.kind === "code") return "pairing";
    return this.view.kind === "connecting" ? "connecting" : "nothing";
  }

  private stillWatching(): boolean {
    return this.timers.now() - this.watchingSince < WATCH_FOR_MS;
  }

  private readAfter(ms: number): void {
    if (this.ended) return;
    this.cancelTimer();
    this.cancel = this.timers.after(ms, () => {
      this.cancel = undefined;
      this.read();
    });
  }

  private cancelTimer(): void {
    this.cancel?.();
    this.cancel = undefined;
  }

  private end(): void {
    this.ended = true;
    this.cancelTimer();
  }

  private draw(view: CardView): void {
    this.view = view;
    this.show(view);
  }
}
