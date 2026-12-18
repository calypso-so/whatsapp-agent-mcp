import { CardTimes } from "../src/card/CardTimes.js";
import { initials, waitLabel } from "../src/card/NowCardFace.js";
import type {
  ReplyCardController,
  ReplyView as Shown,
} from "../src/card/ReplyCardController.js";
import { type ReplyCopy, replyCopy } from "../src/card/ReplyCardCopy.js";
import type { ReplyCardPayload } from "../src/card/ReplyCardPayload.js";
import { REPLY_TEXT_MAX } from "../src/reply/ReplyText.js";

/** What the page asks of the host besides the send. The view decides nothing. */
export type ReplyPresses = {
  open(url: string): void;
  say(text: string): void;
};

const el = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

/** Under this much left, the window is shown in the warm colour. */
const CLOSING_SOON_MS = 60 * 60_000;
/** How long "Copied" stays on the button. */
const COPIED_FOR_MS = 1_600;

/** The dot beside the chip's word. */
type Dot = "wait" | "busy" | "ok" | "bad" | "off";
/** How the reply's words are shown once they are no longer a text box. */
type Bubble = "plain" | "sent" | "kept";
/** What the wide button under the reply does. */
type MainAction = "open" | "reconnect" | "again";

type Face = {
  readonly dot: Dot;
  readonly chip: string;
  readonly title: string;
  readonly sentence: string;
  readonly facts?: ReadonlyArray<
    readonly [label: string, value: string, warm?: boolean]
  >;
  /** Absent: the text box is shown, and the reply can be changed. */
  readonly bubble?: Bubble;
  readonly label: string;
  readonly meta?: string;
  readonly note?: string;
  readonly progress?: string;
  readonly main?: { readonly action: MainAction; readonly primary: boolean };
  readonly copyDraft?: boolean;
};

/**
 * The page: one side says where the reply stands, the other shows the
 * customer's last message and the reply itself.
 *
 * The space the buttons take is one fixed row, so nothing moves when a
 * press turns them into a progress line and then into what comes after.
 * Everything a customer wrote, and the reply, is written as text, never as
 * markup.
 */
export class ReplyView {
  private copy: ReplyCopy = replyCopy(undefined);
  private locale: string | undefined;
  private shown: Shown = { kind: "nothing" };
  private payload: ReplyCardPayload | null = null;
  private main: MainAction = "open";

  constructor(
    private readonly controller: ReplyCardController,
    private readonly presses: ReplyPresses,
  ) {
    const text = el<HTMLTextAreaElement>("text");
    text.addEventListener("input", () => controller.edited(text.value));
    el("send").addEventListener("click", () => controller.pressedSend());
    el("cancel").addEventListener("click", () => controller.pressedCancel());
    el("main").addEventListener("click", () => this.pressedMain());
    el("copy").addEventListener("click", () => this.copyDraft());
  }

  setLocale(locale: string | undefined): void {
    this.copy = replyCopy(locale);
    this.locale = locale;
    document.documentElement.lang = (locale ?? "en").split(/[-_]/)[0];
    this.draw(this.shown, this.payload);
  }

  /** A link the host would not open is shown, so it can still be copied. */
  showLink(url: string): void {
    const shown = el("linkShown");
    shown.textContent = url;
    shown.hidden = false;
  }

  /** The times on the card as they are now. */
  times(): void {
    if (this.shown.kind === "draft") this.draw(this.shown, this.payload);
  }

  draw(shown: Shown, payload: ReplyCardPayload | null): void {
    this.shown = shown;
    this.payload = payload;
    const { copy } = this;
    const nothing = !payload || shown.kind === "nothing";
    el("card").hidden = nothing;
    el("nothing").hidden = !nothing;
    el("nothing").textContent = copy.nothingToShow;
    if (!payload || shown.kind === "nothing") return;

    const name = payload.name.trim() || copy.customer;
    const face = this.face(shown, payload, name);

    el("product").textContent = copy.product;
    el("chip").className = `chip is-${face.dot}`;
    el("chipText").textContent = face.chip;
    el("title").textContent = face.title;
    el("sentence").textContent = face.sentence;
    this.facts(face.facts ?? []);

    el("initials").textContent = initials(name);
    el("name").textContent = name;
    el("last").hidden = !payload.last;
    if (payload.last) {
      el("lastAt").textContent = this.when(payload.last.atMs);
      el("lastText").textContent = payload.last.text;
    }

    el("draftLabel").textContent = face.label;
    const text = el<HTMLTextAreaElement>("text");
    const bubble = el("bubble");
    text.hidden = Boolean(face.bubble);
    bubble.hidden = !face.bubble;
    if (face.bubble) {
      bubble.className = `bubble out is-${face.bubble}`;
      bubble.textContent = this.controller.text.trim();
    } else if (text.value !== this.controller.text) {
      text.value = this.controller.text;
    }
    el("meta").hidden = !face.meta;
    el("meta").textContent = face.meta ?? "";
    el("note").textContent = face.note ?? "";
    el("note").classList.toggle("is-problem", shown.kind === "draft");

    // One row, three things it can hold: the two buttons, the progress
    // line, or what comes after.
    el("draftActions").hidden = Boolean(face.bubble);
    el("progress").hidden = !face.progress;
    el("progressText").textContent = face.progress ?? "";
    el("afterActions").hidden = !face.main;
    el("send").textContent = copy.send;
    el("cancel").textContent = copy.cancel;
    if (face.main) {
      this.main = face.main.action;
      const main = el("main");
      main.className = face.main.primary ? "primary" : "";
      main.textContent =
        face.main.action === "reconnect"
          ? copy.reconnect
          : face.main.action === "again"
            ? copy.writeAgain
            : copy.openInCalypso;
      el("copy").hidden = !face.copyDraft;
      el("copy").textContent = copy.copyDraft;
    }
  }

  /** What one view of the reply looks like: every word and every part. */
  private face(shown: Shown, payload: ReplyCardPayload, name: string): Face {
    const { copy } = this;
    const now = this.controller.serverNow();
    const open: Face["main"] = { action: "open", primary: true };
    switch (shown.kind) {
      case "sending":
        return {
          dot: "busy",
          chip: copy.sendingWord,
          title: copy.sendingTo(name),
          sentence: copy.keepOpen,
          facts: this.draftFacts(payload, now),
          bubble: "plain",
          label: copy.yourReply,
          progress: [copy.sending, copy.stillSending, copy.takingLonger][
            shown.slow
          ],
        };
      case "sent":
        return {
          dot: "ok",
          chip: copy.sentWord,
          title: copy.sentTo(name),
          sentence: shown.atMs ? copy.wentOut : copy.alreadySent,
          facts: [
            ...(shown.atMs
              ? ([[copy.sentAt, this.when(shown.atMs)]] as const)
              : []),
            [copy.from, copy.yourWhatsApp],
          ],
          bubble: "sent",
          label: copy.yourReply,
          ...(shown.atMs
            ? { meta: copy.sentMeta(this.clock(shown.atMs)) }
            : {}),
          main: { action: "open", primary: false },
        };
      case "unconfirmed":
        return {
          dot: "wait",
          chip: copy.notConfirmedWord,
          title: copy.checkFirstTitle,
          sentence: copy.checkFirst(name),
          facts: [[copy.tried, this.when(now)]],
          bubble: "kept",
          label: copy.yourReply,
          main: open,
        };
      case "not_sent":
      case "cannot": {
        const closed = shown.why === "window_closed";
        const reason = copy.cannot[shown.why](name);
        return {
          dot: closed ? "off" : "bad",
          chip: closed ? copy.windowClosedWord : copy.notSentWord,
          title: copy.cannotTitle[shown.why],
          sentence:
            closed && payload.last
              ? `${copy.wrote(name, this.ago(payload.last.atMs, now))} ${reason}`
              : reason,
          ...(closed && payload.last && payload.windowClosesAtMs
            ? {
                facts: [
                  [copy.lastMessage, this.when(payload.last.atMs)],
                  [copy.closed, this.when(payload.windowClosesAtMs)],
                ],
              }
            : {}),
          bubble: "kept",
          label: copy.yourDraftKept,
          note: copy.nothingWasSent,
          main:
            shown.why === "not_linked"
              ? { action: "reconnect", primary: true }
              : open,
          copyDraft: true,
        };
      }
      case "discarded":
        return {
          dot: "off",
          chip: copy.discardedWord,
          title: copy.replyTo(name),
          sentence: copy.nothingWasSent,
          bubble: "kept",
          label: copy.yourDraftKept,
          main: { action: "again", primary: false },
        };
      default:
        return {
          dot: shown.kind === "draft" && shown.notSent ? "bad" : "wait",
          chip:
            shown.kind === "draft" && shown.notSent
              ? copy.notSentWord
              : copy.notSentYet,
          title: copy.replyTo(name),
          sentence: copy.nothingUntilPress,
          facts: this.draftFacts(payload, now),
          label: copy.yourReply,
          note:
            shown.kind !== "draft"
              ? ""
              : shown.problem === "empty"
                ? copy.writeFirst
                : shown.problem === "too_long"
                  ? copy.tooLong(REPLY_TEXT_MAX)
                  : shown.notSent
                    ? copy.pressAgain[shown.notSent]
                    : "",
        };
    }
  }

  /** How long the customer has waited, and how long the window stays open. */
  private draftFacts(payload: ReplyCardPayload, now: number): Face["facts"] {
    const { copy } = this;
    const left = this.controller.windowLeftMs();
    return [
      ...(payload.last
        ? ([
            [copy.waiting, waitLabel(Math.max(0, now - payload.last.atMs))],
          ] as const)
        : []),
      ...(left !== undefined
        ? ([
            [
              copy.replyWindow,
              copy.left(waitLabel(Math.max(0, left))),
              left < CLOSING_SOON_MS,
            ],
          ] as const)
        : []),
    ];
  }

  private facts(facts: NonNullable<Face["facts"]>): void {
    el("facts").replaceChildren(
      ...facts.map(([label, value, warm]) => {
        const row = document.createElement("div");
        row.className = "fact";
        const name = document.createElement("span");
        name.textContent = label;
        const said = document.createElement("b");
        said.textContent = value;
        if (warm) said.className = "is-warm";
        row.append(name, said);
        return row;
      }),
    );
  }

  private pressedMain(): void {
    if (this.main === "again") {
      this.controller.pressedWriteAgain();
    } else if (this.main === "reconnect") {
      this.presses.say(this.copy.reconnectMessage);
    } else if (this.payload) {
      this.presses.open(this.payload.link);
    }
  }

  /** Puts the draft on the clipboard, by the way the frame allows. */
  private copyDraft(): void {
    const text = this.controller.text.trim();
    const done = () => {
      el("copy").textContent = this.copy.copied;
      setTimeout(() => {
        el("copy").textContent = this.copy.copyDraft;
      }, COPIED_FOR_MS);
    };
    const bySelection = () => {
      const range = document.createRange();
      range.selectNodeContents(el("bubble"));
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      if (document.execCommand("copy")) done();
    };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(done, bySelection);
    } else {
      bySelection();
    }
  }

  private when(atMs: number): string {
    return new CardTimes(this.locale).when(atMs, this.controller.serverNow());
  }

  private ago(atMs: number, now: number): string {
    return new CardTimes(this.locale).ago(atMs, now);
  }

  /** A time of day alone: "12:04 PM". */
  private clock(atMs: number): string {
    const options = { hour: "numeric", minute: "2-digit" } as const;
    try {
      return new Intl.DateTimeFormat(
        this.locale?.replace(/_/g, "-"),
        options,
      ).format(atMs);
    } catch {
      // A locale `Intl` does not know: the viewer's own.
      return new Intl.DateTimeFormat(undefined, options).format(atMs);
    }
  }
}
