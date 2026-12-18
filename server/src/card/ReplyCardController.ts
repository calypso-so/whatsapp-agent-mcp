import { REPLY_TEXT_MAX, replyText } from "../reply/ReplyText.js";
import {
  type ReplyCardPayload,
  type ReplySendPayload,
  type ReplyWhy,
  readReplySendPayload,
} from "./ReplyCardPayload.js";

/** After this long the card says "Still sending…". */
export const SLOW_AFTER_MS = 4_000;
/** After this long it says the send is taking longer than usual. */
export const SLOWER_AFTER_MS = 12_000;

/**
 * Why a reply that was not sent can be sent again with the same press: the
 * cause passes, or the person can fix it. It is the same reply, so the same
 * id, and it can still leave only once.
 */
const WORTH_ANOTHER_PRESS: ReadonlySet<ReplyWhy> = new Set([
  "busy",
  "not_linked",
  "limit",
]);

/** What the card shows. One of these at a time, and nothing else. */
export type ReplyView =
  /** No draft came with the result: there is nothing to show. */
  | { readonly kind: "nothing" }
  /** The draft, to read, change and send. `problem` is what a press found. */
  | {
      readonly kind: "draft";
      readonly problem?: "empty" | "too_long";
      /** The reason the last press sent nothing, when there was one. */
      readonly notSent?: ReplyWhy;
    }
  /** Pressed, and waiting for the answer. `slow` grows with the wait. */
  | { readonly kind: "sending"; readonly slow: 0 | 1 | 2 }
  | {
      readonly kind: "sent";
      /** When it left; absent when an earlier press had already sent it. */
      readonly atMs?: number;
    }
  /** Not sent, and not to be pressed again from here. */
  | { readonly kind: "not_sent"; readonly why: ReplyWhy }
  /** It may or may not have left. There is no Send on this face. */
  | { readonly kind: "unconfirmed" }
  /** The chat cannot be answered from here; the draft is kept to copy. */
  | { readonly kind: "cannot"; readonly why: ReplyWhy }
  | { readonly kind: "discarded" };

/** The card's two ways out: the send, and a word to the conversation. */
export interface ReplyCardHost {
  /** Calls `whatsapp-send-reply`. Rejects when no answer came. */
  send(ticket: string, text: string): Promise<unknown>;
  /** Tells the conversation the reply was sent, where the host takes it. */
  tell(sentAtMs: number | undefined): void;
}

/** Time, handed in so tests can hold it. */
export interface ReplyClock {
  now(): number;
  /** Runs `then` after `ms`; the returned function calls it off. */
  after(ms: number, then: () => void): () => void;
}

/**
 * The reply card's behaviour, with no page in it.
 *
 * It owns the one rule that matters most here: a draft is sent at most once.
 * The first press locks the card before the server is asked, so there is
 * nothing left to press; every later press, and every later delivery of the
 * same draft by the host, is ignored until the answer is in. The server and
 * the runtime hold the same line with the reply's id (`replyKey`), so this
 * lock is the first of three, not the only one.
 *
 * A send ends in exactly one of three ways, and the card never turns one
 * into another: sent, not sent (with the reason), or not confirmed. A lost
 * answer is "not confirmed", and that face has no Send: a blind second try
 * is how a customer gets the same message twice.
 */
export class ReplyCardController {
  private payload: ReplyCardPayload | null = null;
  private view: ReplyView = { kind: "nothing" };
  /** The card's clock minus the server's, set by each delivery. */
  private clockOffsetMs = 0;
  private stopSlow: Array<() => void> = [];
  /** The words of the draft as the person last left them. */
  private words = "";

  constructor(
    private readonly host: ReplyCardHost,
    private readonly clock: ReplyClock,
    private readonly draw: (
      view: ReplyView,
      payload: ReplyCardPayload | null,
    ) => void,
  ) {}

  /** The reply's words as they stand: the draft, or what the person made of it. */
  get text(): string {
    return this.words;
  }

  /** The server's clock, as near as the card can tell. */
  serverNow(): number {
    return this.clock.now() + this.clockOffsetMs;
  }

  /** The time left in the 24 hours, or undefined when the card was told none. */
  windowLeftMs(): number | undefined {
    const closesAt = this.payload?.windowClosesAtMs;
    return closesAt === undefined ? undefined : closesAt - this.serverNow();
  }

  /** The host handed the card a result: now, or one it kept. */
  show(payload: ReplyCardPayload | null): void {
    // A host may deliver the same draft again while it is being sent, or
    // after. What the press started is not undone by a second copy.
    if (
      payload?.ticket &&
      payload.ticket === this.payload?.ticket &&
      this.view.kind !== "nothing"
    ) {
      return;
    }
    this.settle();
    this.payload = payload;
    this.words = payload?.draft ?? "";
    if (!payload) {
      this.to({ kind: "nothing" });
      return;
    }
    this.clockOffsetMs = payload.serverNowMs - this.clock.now();
    this.to(
      payload.state === "cannot"
        ? { kind: "cannot", why: payload.why ?? "refused" }
        : { kind: "draft" },
    );
  }

  /** The person changed the draft. */
  edited(text: string): void {
    this.words = text;
    if (this.view.kind === "draft" && this.view.problem) {
      this.to({ kind: "draft" });
    }
  }

  /** The person pressed Send. */
  pressedSend(): void {
    const { payload } = this;
    // Only a draft can be sent. While one is being sent, and after, a press
    // finds nothing here to act on.
    if (this.view.kind !== "draft" || !payload?.ticket) return;
    const text = replyText(this.words);
    const stopped = this.stoppedBeforeSending(text);
    if (stopped) {
      this.to(stopped);
      return;
    }
    this.to({ kind: "sending", slow: 0 });
    this.stopSlow = [
      this.clock.after(SLOW_AFTER_MS, () => this.slower(1)),
      this.clock.after(SLOWER_AFTER_MS, () => this.slower(2)),
    ];
    this.host.send(payload.ticket, text).then(
      (result) => this.answered(result),
      // No answer is not "no": the request may have arrived.
      () => this.ended({ kind: "unconfirmed" }),
    );
  }

  /** What a press finds wrong before anything is asked of the server, if anything. */
  private stoppedBeforeSending(text: string): ReplyView | null {
    if (!text) return { kind: "draft", problem: "empty" };
    if (text.length > REPLY_TEXT_MAX) {
      return { kind: "draft", problem: "too_long" };
    }
    const left = this.windowLeftMs();
    // The 24 hours ended while the card was open.
    if (left !== undefined && left <= 0) {
      return { kind: "cannot", why: "window_closed" };
    }
    return null;
  }

  /**
   * Called now and then while the card is open: a draft whose 24 hours have
   * ended turns into the closed face, before anyone presses anything.
   */
  tick(): void {
    if (this.view.kind !== "draft") return;
    const left = this.windowLeftMs();
    if (left !== undefined && left <= 0) {
      this.to({ kind: "cannot", why: "window_closed" });
    }
  }

  /** The person pressed Cancel. A send that has started cannot be called off. */
  pressedCancel(): void {
    if (this.view.kind === "draft") this.to({ kind: "discarded" });
  }

  /** The person wants the discarded draft back. */
  pressedWriteAgain(): void {
    if (this.view.kind === "discarded" && this.payload?.state === "draft") {
      this.to({ kind: "draft" });
    }
  }

  private answered(result: unknown): void {
    const answer = readReplySendPayload(result);
    this.ended(ReplyCardController.viewOf(answer));
    if (answer?.outcome === "sent") this.host.tell(answer.sentAtMs);
  }

  /** The face an answer leads to. An answer that cannot be read is "not confirmed". */
  private static viewOf(answer: ReplySendPayload | null): ReplyView {
    if (!answer || answer.outcome === "unconfirmed") {
      return { kind: "unconfirmed" };
    }
    if (answer.outcome === "sent") {
      return {
        kind: "sent",
        ...(answer.sentAtMs ? { atMs: answer.sentAtMs } : {}),
      };
    }
    const why = answer.why ?? "refused";
    if (why === "window_closed") return { kind: "cannot", why };
    return WORTH_ANOTHER_PRESS.has(why)
      ? { kind: "draft", notSent: why }
      : { kind: "not_sent", why };
  }

  private slower(slow: 1 | 2): void {
    if (this.view.kind === "sending") this.to({ kind: "sending", slow });
  }

  /** The one way out of "sending": an answer that came after is ignored. */
  private ended(view: ReplyView): void {
    if (this.view.kind !== "sending") return;
    this.settle();
    this.to(view);
  }

  private settle(): void {
    for (const stop of this.stopSlow) stop();
    this.stopSlow = [];
  }

  private to(view: ReplyView): void {
    this.view = view;
    this.draw(view, this.payload);
  }
}
