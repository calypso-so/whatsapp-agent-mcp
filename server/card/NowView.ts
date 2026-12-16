import { CardTimes } from "../src/card/CardTimes.js";
import { type NowCopy, nowCopy } from "../src/card/NowCardCopy.js";
import {
  countedSince,
  initials,
  waitedMs,
  waitLabel,
  waitTone,
} from "../src/card/NowCardFace.js";
import type { NowCardPayload } from "../src/card/NowCardPayload.js";

/** What the person can press. The view reports it; it decides nothing. */
export type NowPresses = {
  open(url: string): void;
  say(text: string): void;
};

const el = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

/** How often the waits are drawn again: they are said in minutes. */
const DRAW_EVERY_MS = 15_000;

/**
 * The page: one side says where things stand, the other shows who is
 * waiting, longest wait first, each with a wait that keeps counting while
 * the picture is recent. Everything it shows came with the result it was
 * drawn for; names and messages are written as text, never as markup.
 */
export class NowView {
  private copy: NowCopy = nowCopy(undefined);
  private locale: string | undefined;
  private payload: NowCardPayload | null = null;
  private receivedAtMs = 0;

  constructor(
    private readonly now: () => number,
    presses: NowPresses,
  ) {
    el("boards").addEventListener("click", () => {
      if (this.payload) presses.open(this.payload.link);
    });
    el("team").addEventListener("click", () =>
      presses.say(this.copy.teamWeekMessage),
    );
    el("check").addEventListener("click", () =>
      presses.say(this.copy.checkConnectionMessage),
    );
    setInterval(() => this.waits(), DRAW_EVERY_MS);
  }

  setLocale(locale: string | undefined): void {
    this.copy = nowCopy(locale);
    this.locale = locale;
    document.documentElement.lang = (locale ?? "en").split(/[-_]/)[0];
    this.draw();
  }

  /** A link the host would not open is shown, so it can still be copied. */
  showLink(url: string): void {
    const shown = el("linkShown");
    shown.textContent = url;
    shown.hidden = false;
  }

  show(payload: NowCardPayload | null): void {
    this.payload = payload;
    this.receivedAtMs = this.now();
    this.draw();
  }

  private draw(): void {
    const { copy, payload } = this;
    el("card").hidden = !payload;
    el("nothing").hidden = Boolean(payload);
    el("nothing").textContent = copy.nothingToShow;
    if (!payload) return;

    const face = !payload.connected
      ? "unlinked"
      : payload.waiting > 0
        ? "waiting"
        : "clear";
    for (const id of ["waiting", "clear", "unlinked"]) {
      el(id).hidden = id !== face;
    }
    el("product").textContent = copy.product;
    el("chip").classList.toggle("is-clear", face === "clear");
    el("numbers").hidden = face === "unlinked";
    el("openLabel").textContent = copy.openChats;
    el("unreadLabel").textContent = copy.unread;
    el("open").textContent = String(payload.open);
    el("unread").textContent = String(payload.unread);
    el("boards").textContent = copy.seeAll;
    el("team").textContent = copy.teamWeek;
    el("check").textContent = copy.checkConnection;

    if (face === "unlinked") {
      el("chipText").textContent = copy.notLinkedWord;
      el("title").textContent = copy.notLinkedTitle;
      el("sentence").textContent = "";
      el("unlinkedText").textContent = copy.notLinkedText;
      return;
    }
    if (face === "clear") {
      el("chipText").textContent = copy.caughtUpWord;
      el("title").textContent = copy.caughtUpTitle;
      el("sentence").textContent = payload.open
        ? copy.everyChatAnswered
        : copy.noOpenChats;
      el("clearTitle").textContent = copy.caughtUpWord;
      return;
    }
    el("chipText").textContent = copy.waitingWord(payload.waiting);
    el("title").textContent = copy.waitingTitle(payload.waiting);
    this.rows(payload);
    const more = payload.waiting - payload.chats.length;
    el("more").hidden = more <= 0 || payload.chats.length === 0;
    el("more").textContent = copy.moreWaiting(more);
    this.waits();
  }

  /** The rows, made of text: nothing a customer wrote is read as markup. */
  private rows(payload: NowCardPayload): void {
    const rows = el("rows");
    rows.replaceChildren(
      ...payload.chats.map((chat, at) => {
        const part = (tag: string, name: string, text = "") => {
          const made = document.createElement(tag);
          if (name) made.className = name;
          made.textContent = text;
          return made;
        };
        const row = part("div", "row");
        const said = part("div", "said");
        said.append(part("b", "", chat.name), part("p", "", chat.preview));
        const wait = part("div", "wait");
        const time = part("b", "");
        time.id = `wait${at}`;
        const owner =
          chat.owner === "nobody" ? this.copy.unassigned : chat.owner;
        wait.append(time, part("p", "", owner));
        row.append(part("div", "who", initials(chat.name)), said, wait);
        return row;
      }),
    );
  }

  /** The waits as they are now, and the sentence that names the longest. */
  private waits(): void {
    const { payload, copy } = this;
    if (!payload?.connected || !payload.waiting) return;
    const { elapsedMs, live } = countedSince(
      payload,
      this.receivedAtMs,
      this.now(),
    );
    payload.chats.forEach((chat, at) => {
      const time = document.getElementById(`wait${at}`);
      if (!time) return;
      const waited = waitedMs(chat, payload, elapsedMs);
      const tone = waitTone(waited);
      time.textContent = waitLabel(waited);
      time.classList.toggle("is-warm", tone === "warm");
      time.classList.toggle("is-hot", tone === "hot");
    });
    const longest = payload.chats[0];
    el("sentence").textContent = longest
      ? copy.longest(waitLabel(waitedMs(longest, payload, elapsedMs)))
      : "";
    // A picture that has stopped counting says when it was taken.
    const asOf = el("asOf");
    asOf.hidden = live;
    if (!live) {
      const taken = payload.serverNowMs + elapsedMs;
      asOf.textContent = `${copy.asOf} ${new CardTimes(this.locale).when(taken, this.now())}`;
    }
  }
}
