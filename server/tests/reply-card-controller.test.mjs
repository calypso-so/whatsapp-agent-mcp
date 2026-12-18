import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ReplyCardController,
  SLOW_AFTER_MS,
  SLOWER_AFTER_MS,
} from "../dist/card/ReplyCardController.js";
import { REPLY_SENT_KEY } from "../dist/card/ReplyCardPayload.js";

// The reply card's behaviour, with no page: a draft is sent at most once,
// and a send ends as sent, not sent or not confirmed, never as a guess.

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;

const draft = (extra = {}) => ({
  v: 1,
  serverNowMs: NOW,
  state: "draft",
  link: "https://whatsapp.calypso.so/boards",
  name: "Ana Torres",
  last: { text: "What time do you open?", atMs: NOW - HOUR },
  draft: "We open at 9:00.",
  ticket: "ticket-one",
  windowClosesAtMs: NOW + 23 * HOUR,
  ...extra,
});

const answer = (payload) => ({
  _meta: { [REPLY_SENT_KEY]: { v: 1, serverNowMs: NOW, ...payload } },
});

/** A card with a host whose send is answered by hand, and a clock that is moved by hand. */
function card() {
  let now = NOW;
  const timers = [];
  const sends = [];
  const told = [];
  const views = [];
  const controller = new ReplyCardController(
    {
      send: (ticket, text) =>
        new Promise((resolve, reject) => {
          sends.push({ ticket, text, resolve, reject });
        }),
      tell: (at) => told.push(at),
    },
    {
      now: () => now,
      after: (ms, then) => {
        const timer = { at: now + ms, then, on: true };
        timers.push(timer);
        return () => {
          timer.on = false;
        };
      },
    },
    (view) => views.push(view),
  );
  return {
    controller,
    sends,
    told,
    view: () => views.at(-1),
    /** Moves the clock and runs what came due. */
    pass(ms) {
      now += ms;
      for (const timer of timers) {
        if (timer.on && timer.at <= now) {
          timer.on = false;
          timer.then();
        }
      }
    },
    /** Lets the promise a send returned settle. */
    settle: () => new Promise((resolve) => setImmediate(resolve)),
  };
}

test("a draft is shown, and nothing is sent until Send is pressed", () => {
  const { controller, sends, view } = card();
  controller.show(draft());
  assert.deepEqual(view(), { kind: "draft" });
  assert.equal(sends.length, 0);
});

test("pressing Send many times sends once", async () => {
  const { controller, sends, view, settle } = card();
  controller.show(draft());
  for (let press = 0; press < 5; press++) controller.pressedSend();
  assert.equal(sends.length, 1);
  assert.deepEqual(view(), { kind: "sending", slow: 0 });
  assert.deepEqual(
    { ticket: sends[0].ticket, text: sends[0].text },
    { ticket: "ticket-one", text: "We open at 9:00." },
  );

  sends[0].resolve(answer({ outcome: "sent", sentAtMs: NOW + 900 }));
  await settle();
  assert.deepEqual(view(), { kind: "sent", atMs: NOW + 900 });
  // Sent is the end: a press finds nothing to act on.
  controller.pressedSend();
  assert.equal(sends.length, 1);
});

test("what the person typed is what is sent", () => {
  const { controller, sends } = card();
  controller.show(draft());
  controller.edited("  We open at 9:30.\r\nSee you then.  ");
  controller.pressedSend();
  assert.equal(sends[0].text, "We open at 9:30.\nSee you then.");
});

test("an empty or too long reply is stopped before the server is asked", () => {
  const { controller, sends, view } = card();
  controller.show(draft());
  controller.edited("   ");
  controller.pressedSend();
  assert.deepEqual(view(), { kind: "draft", problem: "empty" });
  controller.edited("x".repeat(1001));
  controller.pressedSend();
  assert.deepEqual(view(), { kind: "draft", problem: "too_long" });
  assert.equal(sends.length, 0);
  // Typing clears the problem.
  controller.edited("Fine now.");
  assert.deepEqual(view(), { kind: "draft" });
});

test("a slow send says so, twice, and still ends once", async () => {
  const { controller, sends, view, pass, settle } = card();
  controller.show(draft());
  controller.pressedSend();
  pass(SLOW_AFTER_MS);
  assert.deepEqual(view(), { kind: "sending", slow: 1 });
  pass(SLOWER_AFTER_MS - SLOW_AFTER_MS);
  assert.deepEqual(view(), { kind: "sending", slow: 2 });
  sends[0].resolve(answer({ outcome: "sent", sentAtMs: NOW }));
  await settle();
  assert.equal(view().kind, "sent");
});

test("no answer is not confirmed, and that face cannot send", async () => {
  const { controller, sends, told, view, settle } = card();
  controller.show(draft());
  controller.pressedSend();
  sends[0].reject(new Error("timed out"));
  await settle();
  assert.deepEqual(view(), { kind: "unconfirmed" });
  controller.pressedSend();
  assert.equal(sends.length, 1);
  assert.deepEqual(told, []);
});

test("an answer that cannot be read is not confirmed either", async () => {
  const { controller, sends, view, settle } = card();
  controller.show(draft());
  controller.pressedSend();
  sends[0].resolve({ isError: true, content: [] });
  await settle();
  assert.deepEqual(view(), { kind: "unconfirmed" });
});

test("not sent for a passing reason gives the draft back, and the same draft is sent again", async () => {
  const { controller, sends, view, settle } = card();
  controller.show(draft());
  controller.pressedSend();
  sends[0].resolve(answer({ outcome: "not_sent", why: "not_linked" }));
  await settle();
  assert.deepEqual(view(), { kind: "draft", notSent: "not_linked" });

  controller.pressedSend();
  assert.equal(sends.length, 2);
  // The same ticket and the same words: downstream it is the same reply.
  assert.deepEqual(
    { ticket: sends[1].ticket, text: sends[1].text },
    { ticket: sends[0].ticket, text: sends[0].text },
  );
});

test("not sent for a reason that will not pass has no Send", async () => {
  const { controller, sends, view, settle } = card();
  controller.show(draft());
  controller.pressedSend();
  sends[0].resolve(answer({ outcome: "not_sent", why: "expired" }));
  await settle();
  assert.deepEqual(view(), { kind: "not_sent", why: "expired" });
  controller.pressedSend();
  assert.equal(sends.length, 1);
});

test("the conversation is told once, and only when the reply was sent", async () => {
  const { controller, sends, told, settle } = card();
  controller.show(draft());
  controller.pressedSend();
  sends[0].resolve(answer({ outcome: "sent", sentAtMs: NOW + 5 }));
  await settle();
  assert.deepEqual(told, [NOW + 5]);
});

test("a reply an earlier press had sent shows as sent, with no time of its own", async () => {
  const { controller, sends, view, settle } = card();
  controller.show(draft());
  controller.pressedSend();
  sends[0].resolve(answer({ outcome: "sent", again: true }));
  await settle();
  assert.deepEqual(view(), { kind: "sent" });
});

test("the same draft delivered again does not undo a send", async () => {
  const { controller, sends, view, settle } = card();
  controller.show(draft());
  controller.pressedSend();
  // A host may hand the card its result a second time.
  controller.show(draft());
  assert.deepEqual(view(), { kind: "sending", slow: 0 });
  sends[0].resolve(answer({ outcome: "sent", sentAtMs: NOW }));
  await settle();
  controller.show(draft());
  assert.equal(view().kind, "sent");
  assert.equal(sends.length, 1);
});

test("a window that closes while the card is open sends nothing", () => {
  const { controller, sends, view, pass } = card();
  controller.show(draft({ windowClosesAtMs: NOW + 60_000 }));
  pass(61_000);
  controller.pressedSend();
  assert.deepEqual(view(), { kind: "cannot", why: "window_closed" });
  assert.equal(sends.length, 0);
});

test("the card turns to the closed face by itself when the 24 hours end", () => {
  const { controller, view, pass } = card();
  controller.show(draft({ windowClosesAtMs: NOW + 60_000 }));
  controller.tick();
  assert.deepEqual(view(), { kind: "draft" });
  pass(61_000);
  controller.tick();
  assert.deepEqual(view(), { kind: "cannot", why: "window_closed" });
});

test("the server saying the window closed leads to the closed face", async () => {
  const { controller, sends, view, settle } = card();
  controller.show(draft());
  controller.pressedSend();
  sends[0].resolve(answer({ outcome: "not_sent", why: "window_closed" }));
  await settle();
  assert.deepEqual(view(), { kind: "cannot", why: "window_closed" });
});

test("a chat that cannot be answered opens on that face, with the draft kept", () => {
  const { controller, sends, view } = card();
  controller.show(
    draft({ state: "cannot", why: "window_closed", ticket: undefined }),
  );
  assert.deepEqual(view(), { kind: "cannot", why: "window_closed" });
  assert.equal(controller.text, "We open at 9:00.");
  controller.pressedSend();
  assert.equal(sends.length, 0);
});

test("Cancel discards, sends nothing, and the draft can be brought back", () => {
  const { controller, sends, view } = card();
  controller.show(draft());
  controller.pressedCancel();
  assert.deepEqual(view(), { kind: "discarded" });
  controller.pressedSend();
  assert.equal(sends.length, 0);
  controller.pressedWriteAgain();
  assert.deepEqual(view(), { kind: "draft" });
});

test("a send that has started cannot be cancelled", () => {
  const { controller, view } = card();
  controller.show(draft());
  controller.pressedSend();
  controller.pressedCancel();
  assert.deepEqual(view(), { kind: "sending", slow: 0 });
});
