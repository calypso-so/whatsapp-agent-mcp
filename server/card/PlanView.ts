import { CardNumbers } from "../src/card/CardNumbers.js";
import { CardTimes } from "../src/card/CardTimes.js";
import { nowCopy } from "../src/card/NowCardCopy.js";
import { type PlanCopy, planCopy } from "../src/card/PlanCardCopy.js";
import {
  daysObserved,
  meterShare,
  nextPlanFace,
  type PlanFace,
  planMark,
  planToOffer,
  runningLow,
  shouldWatch,
  WATCH_EVERY_MS,
} from "../src/card/PlanCardFace.js";
import {
  type OfferedPlan,
  type PlanCardPayload,
  type PlanPress,
  type PlanShowing,
  readPlanCardPayload,
} from "../src/card/PlanCardPayload.js";

/** What the person can press, and the card's one look of its own. */
export type PlanPresses = {
  open(url: string): void;
  say(text: string): void;
  /**
   * How the plan stands now: a tool result, read by the card alone. With it
   * goes what the card was showing and, when a press is why it reads, the
   * button pressed.
   */
  watch(report: { was?: PlanShowing; pressed?: PlanPress }): Promise<unknown>;
};

const el = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

/** A standing older than this when it is drawn is looked at again, once. */
const STALE_AFTER_MS = 2 * 60_000;

/**
 * The plan faces: boards paused at the limit, which plan fits, and boards
 * open again. One side says where the plan stands; the other holds the one
 * thing to do about it.
 *
 * Everything shown came from the server: with the result the card was drawn
 * for, or with the card's own look while it waits for paused boards to
 * open. The card chooses no plan and changes nothing: every button opens
 * the console or sends the person's next message.
 */
export class PlanView {
  private copy: PlanCopy = planCopy(undefined);
  private locale: string | undefined;
  private payload: PlanCardPayload | null = null;
  private face: PlanFace | null = null;
  /** The paused boards' plans, laid side by side on the person's press. */
  private comparing = false;
  /** What was saved past the limit, and the plan then: said when they open. */
  private pausedWith: { waiting: number; planId: string } | null = null;
  private leftForConsoleAtMs: number | null = null;
  private looking = false;

  constructor(
    private readonly now: () => number,
    private readonly presses: PlanPresses,
  ) {
    el<HTMLImageElement>("planLogo").src = el<HTMLImageElement>("logo").src;
    el("continue").addEventListener("click", () => this.toConsole("continue"));
    el("choose").addEventListener("click", () => this.toConsole("choose"));
    el("compare").addEventListener("click", () => {
      this.pressed("compare");
      this.compare(true);
    });
    el("back").addEventListener("click", () => this.compare(false));
    el("seeWaiting").addEventListener("click", () => {
      this.pressed("see_waiting");
      presses.say(this.copy.seeWaitingMessage);
    });
    setInterval(() => this.watch(), WATCH_EVERY_MS);
    // Back from the console: look at once, not at the next tick.
    document.addEventListener("visibilitychange", () => this.watch());
  }

  setLocale(locale: string | undefined): void {
    this.copy = planCopy(locale);
    this.locale = locale;
    this.draw();
  }

  /** A link the host would not open is shown, so it can still be copied. */
  showLink(url: string): void {
    const shown = el("planLinkShown");
    shown.textContent = url;
    shown.hidden = false;
  }

  /** The standing the card was drawn for; null hides these faces. */
  show(payload: PlanCardPayload | null): void {
    this.take(payload);
    // A kept result may be old: paused boards may have opened since.
    if (payload?.paused && this.now() - payload.serverNowMs > STALE_AFTER_MS) {
      // Not told what was showing: boards found open by a card opened
      // again later are no news.
      void this.look(undefined);
    }
  }

  private take(payload: PlanCardPayload | null): void {
    this.face = payload ? nextPlanFace(this.face, payload) : null;
    this.payload = payload;
    if (payload?.paused) {
      this.pausedWith = { waiting: payload.waiting, planId: payload.planId };
    }
    if (this.face !== "paused") this.comparing = false;
    this.draw();
  }

  /**
   * A press, told to the server for its operators' notes. Never waited on,
   * and what comes back is not drawn: a press changes nothing by itself.
   */
  private pressed(press: PlanPress): void {
    void this.presses
      .watch({ was: this.face ?? undefined, pressed: press })
      .catch(() => {});
  }

  private toConsole(press: PlanPress): void {
    if (!this.payload) return;
    this.pressed(press);
    this.leftForConsoleAtMs = this.now();
    this.presses.open(this.payload.link);
  }

  private compare(on: boolean): void {
    this.comparing = on;
    this.draw();
  }

  private watch(): void {
    if (document.visibilityState !== "visible") return;
    if (!shouldWatch(this.face, this.leftForConsoleAtMs, this.now())) return;
    void this.look(this.face ?? undefined);
  }

  /** One look. A look that fails changes nothing: the next one may not. */
  private async look(was: PlanShowing | undefined): Promise<void> {
    if (this.looking) return;
    this.looking = true;
    try {
      const payload = readPlanCardPayload(
        await this.presses.watch(was ? { was } : {}),
      );
      if (payload) this.take(payload);
    } catch {
      // Left as it was.
    } finally {
      this.looking = false;
    }
  }

  private draw(): void {
    const { copy, payload, face } = this;
    el("planCard").hidden = !payload || !face;
    if (!payload || !face) return;
    const numbers = new CardNumbers(this.locale);
    const times = new CardTimes(this.locale);
    const listing = face === "fit" || (face === "paused" && this.comparing);

    el("planProduct").textContent = nowCopy(this.locale).product;
    el("planPaused").hidden = face !== "paused" || this.comparing;
    el("planFit").hidden = !listing;
    el("planOpen").hidden = face !== "open";
    const chip = el("planChip");
    chip.classList.toggle("is-paused", face === "paused");
    chip.classList.toggle("is-clear", face === "open");
    chip.classList.toggle("is-plain", face === "fit");
    chip.hidden = face === "fit" && !payload.plan;

    const allowed = numbers.count(payload.allowed);
    const usedOf = copy.usedOf(numbers.count(payload.used), allowed);
    const meter = {
      used: payload.used,
      allowed: payload.allowed,
      runsOutAtMs: null,
    };
    const facts = (
      a: readonly [string, string],
      b: readonly [string, string],
      bar: boolean,
    ) => {
      el("factALabel").textContent = a[0];
      el("factA").textContent = a[1];
      el("factBLabel").textContent = b[0];
      el("factB").textContent = b[1];
      el("planBar").hidden = !bar;
      el("planFacts").classList.toggle("has-bar", bar);
      el("planFill").style.width = `${Math.round(meterShare(meter) * 100)}%`;
      const low = bar && runningLow(meter);
      el("planBar").classList.toggle("is-low", low);
      el("factB").classList.toggle("is-low", low);
    };

    if (face === "paused") {
      el("planChipText").textContent = copy.pausedWord;
      el("planTitle").textContent = copy.pausedTitle;
      el("planSentence").textContent = copy.pausedText(allowed);
      facts(
        [
          copy.savedLabel,
          copy.messages(payload.waiting, numbers.count(payload.waiting)),
        ],
        [
          copy.reopensLabel,
          times.date(payload.periodEndsAtMs, payload.serverNowMs),
        ],
        false,
      );
      this.offer(payload, numbers);
    } else if (face === "open") {
      const before = this.pausedWith;
      el("planChipText").textContent = copy.openWord;
      el("planTitle").textContent = copy.openTitle;
      el("planSentence").textContent =
        payload.plan && before && before.planId !== payload.planId
          ? copy.onPlanNow(payload.plan, allowed)
          : copy.haveMessages(allowed);
      const arrived = before?.waiting ?? 0;
      facts(
        [copy.arrivedLabel, copy.messages(arrived, numbers.count(arrived))],
        [copy.messagesLabel, usedOf],
        true,
      );
      el("seeWaiting").textContent = copy.seeWaiting;
    } else {
      el("planChipText").textContent = copy.planChip(payload.plan);
      const paced = payload.perDay !== null && payload.perMonth !== null;
      el("planTitle").textContent = paced
        ? copy.fitTitle(numbers.count(payload.perMonth ?? 0))
        : copy.noPaceTitle;
      el("planSentence").textContent = paced
        ? copy.fitText(
            daysObserved(payload),
            numbers.count(payload.perDay ?? 0),
          )
        : copy.noPaceText;
      facts(
        [copy.includesLabel, allowed],
        [copy.usedLabel, numbers.count(payload.used)],
        true,
      );
    }
    if (listing) this.list(payload, numbers);
  }

  /** One plan, as a row of text: its name, what it holds and what it costs. */
  private row(
    name: string,
    line: string,
    price: string,
    mark?: { readonly text: string; readonly yours?: boolean },
    small = false,
  ): HTMLElement {
    const part = (tag: string, className: string, text = "") => {
      const made = document.createElement(tag);
      if (className) made.className = className;
      made.textContent = text;
      return made;
    };
    const row = part("div", small ? "plan is-small" : "plan");
    const what = part("div", "what");
    const title = part("b", "", name);
    if (mark) {
      title.append(
        part("span", mark.yours ? "mark is-yours" : "mark", mark.text),
      );
    }
    what.append(title, part("p", "", line));
    row.append(what, part("div", "price", price));
    return row;
  }

  private planRow(
    plan: OfferedPlan,
    payload: PlanCardPayload,
    numbers: CardNumbers,
  ): HTMLElement {
    const { copy } = this;
    const mark = planMark(plan, payload);
    const line = copy.planLine(
      numbers.count(plan.messages),
      plan.people,
      plan.logs,
    );
    return this.row(
      plan.name,
      mark === "small" ? `${line} · ${copy.tooSmall}` : line,
      copy.priceAMonth(numbers.usd(plan.priceUsd)),
      mark === "fits"
        ? { text: copy.fitsYou }
        : mark === "yours"
          ? { text: copy.yourPlan, yours: true }
          : undefined,
      mark === "small",
    );
  }

  /** Paused: the one plan to put forward, and a pack where one may be added. */
  private offer(payload: PlanCardPayload, numbers: CardNumbers): void {
    const { copy } = this;
    const plan = planToOffer(payload);
    const rows: HTMLElement[] = [];
    if (plan) rows.push(this.planRow(plan, payload, numbers));
    if (payload.pack) {
      rows.push(
        this.row(
          copy.messages(
            payload.pack.messages,
            numbers.count(payload.pack.messages),
          ),
          copy.packLine,
          copy.priceOnce(numbers.usd(payload.pack.priceUsd)),
        ),
      );
    }
    el("offer").replaceChildren(...rows);
    el("openNow").textContent = copy.openNow;
    el("continue").textContent = copy.continueInCalypso;
    el("compare").textContent = copy.compare;
    el("compare").hidden = payload.plans.length < 2;
    el("staysLinked").textContent = copy.staysLinked;
  }

  /** Every paid plan, each marked against the workspace's own pace. */
  private list(payload: PlanCardPayload, numbers: CardNumbers): void {
    const { copy } = this;
    el("planRows").replaceChildren(
      ...payload.plans.map((plan) => this.planRow(plan, payload, numbers)),
    );
    const offered = planToOffer(payload);
    el("choose").textContent =
      offered && offered.id === payload.fits
        ? copy.choose(offered.name)
        : copy.seePlans;
    el("back").hidden = this.face !== "paused";
    el("back").textContent = copy.back;
  }
}
