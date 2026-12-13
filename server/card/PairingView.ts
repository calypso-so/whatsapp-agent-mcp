import type {
  CardView,
  PairingClock,
} from "../src/card/PairingCardController.js";
import { type CardCopy, cardCopy } from "../src/card/PairingCardCopy.js";

const SECTIONS = [
  "loading",
  "code",
  "connecting",
  "connected",
  "stopped",
  "cannot",
] as const;

/** What the person can press. The view reports it; it decides nothing. */
export type CardPresses = {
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
 */
export class PairingView {
  private copy: CardCopy = cardCopy(undefined);
  private view: CardView = { kind: "loading" };
  private shownSeq: number | undefined;
  private link = "";

  constructor(
    private readonly clock: PairingClock,
    presses: CardPresses,
  ) {
    el("start").addEventListener("click", () => presses.start());
    for (const id of ["bigger", "stoppedBigger"]) {
      el(id).addEventListener("click", () => {
        if (this.link) presses.open(this.link);
      });
    }
    el("waiting").addEventListener("click", () =>
      presses.say(this.copy.whoIsWaitingMessage),
    );
    el("fix").addEventListener("click", () => {
      if (this.view.kind === "cannot") presses.open(this.view.fixLink);
    });
    // Twice a second is enough for a count in whole seconds and a smooth bar.
    setInterval(() => this.tick(), 500);
    this.words();
  }

  /** The pairing page, for the "bigger screen" buttons. */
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

  private tick(): void {
    const view = this.view;
    if (view.kind !== "code") return;
    const leftMs = view.expiresAtMs - this.clock.serverNow();
    const late = leftMs <= 0;
    el("qr").classList.toggle("late", late);
    el("bar").style.transform =
      `scaleX(${Math.max(0, Math.min(1, leftMs / view.lifetimeMs))})`;
    el("countdown").textContent = late
      ? this.copy.nextCode
      : this.copy.countdown.replace("{s}", String(Math.ceil(leftMs / 1000)));
  }

  private words(): void {
    const { copy } = this;
    el("product").textContent = copy.product;
    el("loadingText").textContent = copy.loading;
    el("scanTitle").textContent = copy.scanTitle;
    el<HTMLImageElement>("qrImage").alt = copy.codeLabel;
    const steps = el("steps");
    steps.replaceChildren(
      ...copy.steps.map((step) => {
        const item = document.createElement("li");
        item.textContent = step;
        return item;
      }),
    );
    el("bigger").textContent = copy.biggerScreen;
    el("stoppedBigger").textContent = copy.biggerScreen;
    el("connectingText").textContent = copy.connecting;
    el("connectedTitle").textContent = copy.connectedTitle;
    el("connectedText").textContent = copy.connectedText;
    el("waiting").textContent = copy.whoIsWaiting;
    el("start").textContent = copy.startAgain;
    el("cannotTitle").textContent = copy.cannotTitle;
    el("fix").textContent = copy.openThePage;
  }
}
