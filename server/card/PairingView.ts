import type {
  CardView,
  PairingClock,
} from "../src/card/PairingCardController.js";
import { type CardCopy, cardCopy } from "../src/card/PairingCardCopy.js";

const SECTIONS = [
  "welcome",
  "loading",
  "code",
  "connecting",
  "connected",
  "stopped",
  "cannot",
] as const;

/** The views of a setup under way: the welcome side stays beside them. */
const SETUP: ReadonlySet<CardView["kind"]> = new Set([
  "welcome",
  "code",
  "connecting",
]);

/** What the person can press. The view reports it; it decides nothing. */
export type CardPresses = {
  /** "Connect WhatsApp" on the welcome, and "Start again". */
  start(): void;
  /** Open a page: the pairing page, or the one that fixes what stops a pairing. */
  open(url: string): void;
  say(text: string): void;
};

const el = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

/**
 * The page: it draws what the controller says to show, runs the countdown,
 * and reports presses. No rule of the pairing lives here.
 *
 * It has two sides. One says what WhatsApp Agent is for and why it is safe,
 * and never changes; the other is where the welcome, the code and the
 * ending are shown in turn. The first side is there for a setup, from the
 * welcome on: a card that opens on a line already connected, or on one that
 * cannot be paired from here, is the second side alone.
 */
export class PairingView {
  private copy: CardCopy = cardCopy(undefined);
  private view: CardView = { kind: "loading" };
  private shownSeq: number | undefined;
  private link = "";
  private settingUp = false;

  constructor(
    private readonly clock: PairingClock,
    presses: CardPresses,
  ) {
    for (const id of ["connect", "start"]) {
      el(id).addEventListener("click", () => presses.start());
    }
    for (const id of ["bigger", "stoppedBigger"]) {
      el(id).addEventListener("click", () => {
        if (this.link) presses.open(this.link);
      });
    }
    el("waiting").addEventListener("click", () =>
      presses.say(this.copy.whoIsWaitingMessage),
    );
    el("ask").addEventListener("click", () =>
      presses.say(this.copy.whatCanIAskMessage),
    );
    el("fix").addEventListener("click", () => {
      if (this.view.kind === "cannot") presses.open(this.view.fixLink);
    });
    // Twice a second is enough for a count that drains smoothly.
    setInterval(() => this.tick(), 500);
    this.words();
  }

  /** The pairing page, for the "another screen" buttons. */
  setLink(link: string): void {
    this.link = link;
    el("bigger").hidden = !link;
    el("stoppedBigger").hidden = !link;
  }

  setLocale(locale: string | undefined): void {
    this.copy = cardCopy(locale);
    document.documentElement.lang = (locale ?? "en").split(/[-_]/)[0];
    this.words();
    this.show(this.view);
  }

  /** A link the host would not open is shown, so it can still be copied. */
  showLink(url: string): void {
    const shown = el("linkShown");
    shown.textContent = url;
    shown.hidden = false;
  }

  show(view: CardView): void {
    this.view = view;
    for (const id of SECTIONS) el(id).hidden = id !== view.kind;
    // Once a setup has begun, the welcome side stays to its end.
    if (SETUP.has(view.kind)) this.settingUp = true;
    el("card").classList.toggle("alone", !this.settingUp);
    // "Getting your code" is said only once a code was asked for.
    el("loadingText").hidden = !this.settingUp;
    if (view.kind === "code") {
      if (view.seq !== this.shownSeq) {
        // Shown as a picture: nothing inside the drawing can run.
        el<HTMLImageElement>("qrImage").src =
          `data:image/svg+xml;charset=utf-8,${encodeURIComponent(view.svg)}`;
        this.shownSeq = view.seq;
      }
    } else {
      this.shownSeq = undefined;
    }
    if (view.kind === "stopped") {
      const { copy } = this;
      const [title, text] =
        view.why === "ran_out"
          ? [copy.ranOutTitle, copy.ranOutText]
          : view.why === "paused"
            ? [copy.pausedTitle, copy.pausedText]
            : [copy.troubleTitle, copy.troubleText];
      el("stoppedTitle").textContent = title;
      el("stoppedText").textContent = text;
    }
    if (view.kind === "cannot") el("cannotText").textContent = view.words;
    this.tick();
  }

  /** The code's outline drains as its time runs out. */
  private tick(): void {
    const view = this.view;
    if (view.kind !== "code") return;
    const leftMs = view.expiresAtMs - this.clock.serverNow();
    const late = leftMs <= 0;
    const left = Math.max(0, Math.min(1, leftMs / view.lifetimeMs));
    el("qr").classList.toggle("late", late);
    el("left").setAttribute("stroke-dashoffset", String(100 - left * 100));
    el("countdown").textContent = late ? this.copy.nextCode : this.copy.waiting;
  }

  private words(): void {
    const { copy } = this;
    const say = (id: string, text: string) => {
      el(id).textContent = text;
    };
    say("product", copy.product);
    say("headline", copy.headline);
    say("tagline", copy.tagline);
    copy.trust.forEach((point, at) => {
      say(`trust${at}`, point.title);
      say(`trust${at}Text`, point.text);
    });
    copy.values.forEach((point, at) => {
      say(`value${at}`, point.title);
      say(`value${at}Text`, point.text);
    });
    say("connectText", copy.connect);
    say("ready", copy.ready);
    say("loadingText", copy.loading);
    say("scanTitle", copy.scanTitle);
    say("scanPath", copy.scanPath);
    el<HTMLImageElement>("qrImage").alt = copy.codeLabel;
    say("bigger", copy.anotherScreen);
    say("stoppedBigger", copy.anotherScreen);
    say("connectingText", copy.connecting);
    say("connectedTitle", copy.connectedTitle);
    say("connectedText", copy.connectedText);
    say("waiting", copy.whoIsWaiting);
    say("ask", copy.whatCanIAsk);
    say("start", copy.startAgain);
    say("cannotTitle", copy.cannotTitle);
    say("fix", copy.openThePage);
  }
}
