import { CardTimes } from "../src/card/CardTimes.js";
import type {
  CardView,
  PairingClock,
} from "../src/card/PairingCardController.js";
import { type CardCopy, cardCopy } from "../src/card/PairingCardCopy.js";

const SECTIONS = [
  "welcome",
  "relink",
  "reconnecting",
  "loading",
  "code",
  "connecting",
  "connected",
  "stopped",
  "second_screen",
  "cannot",
] as const;

/** The views of a setup under way: the welcome side stays beside them. */
const SETUP: ReadonlySet<CardView["kind"]> = new Set([
  "welcome",
  "code",
  "connecting",
  "second_screen",
]);

/** The small drawings beside a fact. Constants: nothing from outside is drawn. */
const ICONS = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  link: '<path d="M9 15l6-6"/><path d="M11 6l.5-.5a4.5 4.5 0 0 1 6.4 6.4l-.5.5"/><path d="M13 18l-.5.5a4.5 4.5 0 0 1-6.4-6.4l.5-.5"/>',
  renew:
    '<path d="M20 11a8 8 0 0 0-15-3.5"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 15 3.5"/><path d="M20 20v-4h-4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  shield:
    '<path d="M12 3l7 3v5c0 4.5-3 8-7 10c-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2l4-4"/>',
} as const;

type Fact = readonly [icon: keyof typeof ICONS, text: string];

/** Where a line stands, as the first side says it for one that was linked before. */
type Report = {
  /** The dot beside the word: not linked, on its way, or linked. */
  readonly tone: "off" | "wait" | "on";
  readonly word: string;
  readonly title: string;
  readonly text: string;
  readonly facts: readonly Fact[];
};

/** What the person can press. The view reports it; it decides nothing. */
export type CardPresses = {
  /** "Connect WhatsApp" on the welcome, "Reconnect WhatsApp", and "Start again". */
  start(): void;
  /** Open a page: the pairing page, or the one that fixes what stops a pairing. */
  open(url: string): void;
  say(text: string): void;
  /** On a phone: "My WhatsApp is on another phone", which can scan this one. */
  anotherPhone(): void;
  /** Copy the pairing page's link, to open on a second screen. */
  copy(url: string): void;
};

const el = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

/**
 * The page: it draws what the controller says to show, runs the countdown,
 * and reports presses. No rule of the pairing lives here.
 *
 * It has two sides. The second is where the offer to connect, the code and
 * the ending are shown in turn. The first depends on who is looking:
 *
 * - for a line that was never linked, it says what WhatsApp Agent is for and
 *   why it is safe, from the welcome to the end of the setup;
 * - for a line that was linked before, it reports on that line: where it
 *   stands in a word, a sentence and two facts, with the times in the
 *   viewer's own time zone. Someone who already uses the product asked how
 *   their line is, and is not introduced to it again;
 * - a card that opens on a line that cannot be paired from here is the
 *   second side alone.
 */
export class PairingView {
  private copy: CardCopy = cardCopy(undefined);
  private locale: string | undefined;
  private view: CardView = { kind: "loading" };
  private shownSeq: number | undefined;
  private link = "";
  private settingUp = false;
  private returning = false;

  constructor(
    private readonly clock: PairingClock,
    presses: CardPresses,
  ) {
    for (const id of ["connect", "reconnect", "start"]) {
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
    el("copyLink").addEventListener("click", () => {
      if (this.link) presses.copy(this.link);
    });
    el("anotherPhone").addEventListener("click", () => presses.anotherPhone());
    // Twice a second is enough for a count that drains smoothly.
    setInterval(() => this.tick(), 500);
    this.words();
  }

  /** The pairing page, for the "another screen" buttons. */
  setLink(link: string): void {
    this.link = link;
    el("bigger").hidden = !link;
    el("stoppedBigger").hidden = !link;
    el("copyLink").hidden = !link;
  }

  /** The line was linked before: the first side reports on it from here on. */
  setReturning(returning: boolean): void {
    if (returning) this.returning = true;
  }

  setLocale(locale: string | undefined): void {
    this.copy = cardCopy(locale);
    this.locale = locale;
    document.documentElement.lang = (locale ?? "en").split(/[-_]/)[0];
    this.words();
    this.show(this.view);
  }

  /** A link the host would not open, or could not copy, is shown, so it can still be copied by hand. */
  showLink(url: string): void {
    const shown = el("linkShown");
    shown.textContent = url;
    shown.hidden = false;
  }

  /** The link is on the clipboard: the button says so for a moment. */
  linkCopied(): void {
    const button = el("copyLink");
    button.textContent = this.copy.linkCopied;
    setTimeout(() => {
      button.textContent = this.copy.copyTheLink;
    }, 2_000);
  }

  show(view: CardView): void {
    const before = this.view.kind;
    this.view = view;
    for (const id of SECTIONS) el(id).hidden = id !== view.kind;
    // Once a setup has begun, the welcome side stays to its end.
    if (SETUP.has(view.kind)) this.settingUp = true;
    const card = el("card").classList;
    card.toggle("returning", this.returning);
    card.toggle("alone", !this.returning && !this.settingUp);
    // "Getting your code" is said only once a code was asked for.
    el("loadingText").hidden = !(this.settingUp || this.returning);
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
      const [title, text] = this.stopped(view.why);
      el("stoppedTitle").textContent = title;
      el("stoppedText").textContent = text;
    }
    if (view.kind === "cannot") el("cannotText").textContent = view.words;
    if (this.returning) {
      const report = this.report(view, before);
      if (report) this.draw(report);
    }
    this.tick();
  }

  private stopped(
    why: Extract<CardView, { kind: "stopped" }>["why"],
  ): readonly [title: string, text: string] {
    const { copy } = this;
    return why === "ran_out"
      ? [copy.ranOutTitle, copy.ranOutText]
      : why === "paused"
        ? [copy.pausedTitle, copy.pausedText]
        : [copy.troubleTitle, copy.troubleText];
  }

  /**
   * What the first side says of the line for this view; nothing for a view
   * that has no news of the line (a code being fetched, a page to open),
   * which leaves what was said.
   */
  private report(view: CardView, before: CardView["kind"]): Report | undefined {
    const { copy } = this;
    const words = copy.report;
    const now = this.clock.serverNow();
    const times = new CardTimes(this.locale);
    switch (view.kind) {
      case "relink": {
        const linked = view.lastConnectedAtMs;
        const unlinked = view.lastDisconnectedAtMs;
        return {
          tone: "off",
          word: words.notLinked,
          title: words.relinkTitle,
          text: words.relinkText,
          facts: [
            // A drop older than the last link is not this one.
            ...(unlinked && (!linked || unlinked >= linked)
              ? [
                  [
                    "clock",
                    `${words.unlinked} ${times.ago(unlinked, now)}`,
                  ] as const,
                ]
              : []),
            ...(linked
              ? [
                  [
                    "link",
                    `${words.lastLinked} ${times.when(linked, now)}`,
                  ] as const,
                ]
              : []),
          ],
        };
      }
      case "code":
        return {
          tone: "wait",
          word: words.waitingForScan,
          title: copy.scanTitle,
          text: copy.scanPath,
          facts: [
            ["renew", words.codeRenews],
            ["lock", words.nothingToType],
          ],
        };
      case "connecting":
        return {
          tone: "wait",
          word: words.linking,
          title: words.linkingTitle,
          text: words.linkingText,
          facts: [],
        };
      case "connected": {
        const scanned = before === "code" || before === "connecting";
        const since = scanned
          ? words.linkedJustNow
          : view.sinceMs
            ? `${words.linkedSince} ${times.when(view.sinceMs, now)}`
            : undefined;
        return {
          tone: view.paused ? "wait" : "on",
          word: view.paused ? words.paused : words.linked,
          title: words.linkedTitle,
          text: view.paused ? words.pausedText : words.linkedText,
          facts: [
            ...(since ? [["link", since] as const] : []),
            ["shield", words.readOnly],
          ],
        };
      }
      case "reconnecting": {
        const dropped = view.lastDisconnectedAtMs;
        return {
          tone: "wait",
          word: words.comingBack,
          title: words.comingBackTitle,
          text: words.comingBackText,
          facts: [
            ...(dropped
              ? [
                  [
                    "clock",
                    `${words.dropped} ${times.ago(dropped, now)}`,
                  ] as const,
                ]
              : []),
            ["renew", words.checksByItself],
          ],
        };
      }
      case "stopped": {
        const [title, text] = this.stopped(view.why);
        return {
          tone: "off",
          word: words.notLinked,
          title,
          text,
          facts: [],
        };
      }
      case "second_screen":
        return {
          tone: "off",
          word: words.notLinked,
          title: copy.secondScreenTitle,
          text: copy.secondScreenText,
          facts: [],
        };
      default:
        return undefined;
    }
  }

  private draw(report: Report): void {
    const chip = el("chip").classList;
    chip.toggle("is-wait", report.tone === "wait");
    chip.toggle("is-on", report.tone === "on");
    el("chipText").textContent = report.word;
    el("reportTitle").textContent = report.title;
    el("reportText").textContent = report.text;
    for (const at of [0, 1]) {
      const row = el(`fact${at}`);
      const fact = report.facts[at];
      row.hidden = !fact;
      if (!fact) continue;
      const [icon, text] = fact;
      (row.firstElementChild as Element).innerHTML = ICONS[icon];
      (row.lastElementChild as Element).textContent = text;
    }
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
    // In a report the word beside the name already says a scan is awaited.
    el("countdown").textContent = late
      ? this.copy.nextCode
      : this.returning
        ? ""
        : this.copy.waiting;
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
    say("reconnectText", copy.report.reconnect);
    say("relinkCaption", copy.report.relinkCaption);
    say("checkingAgain", copy.report.checkingAgain);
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
    say("secondScreenTitle", copy.secondScreenTitle);
    say("secondScreenText", copy.secondScreenText);
    say("copyLink", copy.copyTheLink);
    say("anotherPhone", copy.anotherPhone);
  }
}
