import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FAILURES_BEFORE_STOPPING,
  PairingCardController,
  READ_EVERY_MS,
  RETRY_AFTER_MS,
  WATCH_FOR_MS,
} from "../dist/card/PairingCardController.js";
import { cardCopy } from "../dist/card/PairingCardCopy.js";
import { readPairingCardPayload } from "../dist/card/PairingCardPayload.js";

// The pairing card's rules, with no browser: a made-up host that answers
// from a list, a clock that moves only when told, and the views the card
// would draw.

const T0 = 1_800_000_000_000;
const LINK = "https://whatsapp.calypso.so/pair?team=team-1";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';

/** A tool result as the server writes it for the card. */
const result = (state, extra = {}, serverNowMs = T0) => ({
  content: [{ type: "text", text: "{}" }],
  _meta: { pairing: { v: 1, state, serverNowMs, link: LINK, ...extra } },
});
const code = (seq, expiresAtMs, serverNowMs = T0) =>
  result("pairing", { code: { svg: SVG, seq, expiresAtMs } }, serverNowMs);

function card({
  watch = [],
  connect = [],
  visible = true,
  phone = false,
} = {}) {
  let now = T0;
  let seen = visible;
  const timers = [];
  const calls = [];
  const reports = [];
  const views = [];
  const next = (list) => {
    const answer = list.length > 1 ? list.shift() : list[0];
    const value = typeof answer === "function" ? answer(now) : answer;
    return value instanceof Error
      ? Promise.reject(value)
      : Promise.resolve(value);
  };
  const controller = new PairingCardController(
    {
      watch: (was, report) => {
        calls.push(`watch ${was}`);
        reports.push(report);
        return next(watch);
      },
      connect: () => {
        calls.push("connect");
        return next(connect);
      },
    },
    {
      now: () => now,
      after: (ms, run) => {
        const timer = { at: now + ms, run, off: false };
        timers.push(timer);
        return () => {
          timer.off = true;
        };
      },
      visible: () => seen,
      onAPhone: () => phone,
    },
    (view) => views.push(view),
  );
  /** Let the promises of a call settle. */
  const settle = async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  };
  /** Move the clock, running each timer as its time comes. */
  const pass = async (ms) => {
    const until = now + ms;
    for (;;) {
      const due = timers
        .filter((timer) => !timer.off && timer.at <= until)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.off = true;
      now = Math.max(now, due.at);
      due.run();
      await settle();
    }
    now = until;
  };
  return {
    controller,
    calls,
    reports,
    views,
    settle,
    pass,
    last: () => views.at(-1),
    waiting: () => timers.filter((timer) => !timer.off).map((t) => t.at - now),
    show: (value) => {
      seen = value;
    },
  };
}

test("a result just made is drawn, the line is read at once, and then every three seconds", async () => {
  const live = (now) => code(1, T0 + 60_000, now);
  const c = card({ watch: [live] });
  c.controller.delivered(code(1, T0 + 60_000));
  assert.equal(c.views[0].kind, "code");
  assert.equal(c.views[0].lifetimeMs, 60_000);
  await c.settle();
  // The first read says what it was showing; it starts nothing.
  assert.deepEqual(c.calls, ["watch pairing"]);
  await c.pass(READ_EVERY_MS * 3);
  assert.deepEqual(c.calls, Array(4).fill("watch pairing"));
  assert.equal(c.controller.link, LINK);
});

test("a kept result with a dead code draws no code and starts nothing: it reads once and says where things stand", async () => {
  const c = card({ watch: [result("stopped")] });
  // A day old: the code it carries lapsed long ago.
  c.controller.delivered(code(3, T0 - 86_400_000, T0 - 86_400_000 - 5_000));
  assert.equal(
    c.views.some((view) => view.kind === "code"),
    false,
  );
  await c.settle();
  assert.deepEqual(c.last(), { kind: "stopped", why: "ran_out" });
  assert.deepEqual(c.calls, ["watch nothing"]);
  // And it stays stopped: no timer is left, no pairing was asked for.
  await c.pass(60_000);
  assert.deepEqual(c.calls, ["watch nothing"]);
  assert.deepEqual(c.waiting(), []);
});

test("a kept connected is shown and confirmed by one read; a kept cannot-pair is shown and nothing is read", async () => {
  const kept = card({ watch: [result("connected")] });
  kept.controller.delivered(result("connected", {}, T0 - 3_600_000));
  assert.deepEqual(kept.last(), { kind: "connected" });
  await kept.settle();
  assert.deepEqual(kept.calls, ["watch nothing"]);
  await kept.pass(30_000);
  assert.deepEqual(kept.calls, ["watch nothing"]);

  const cannot = card({ watch: [result("stopped")] });
  cannot.controller.delivered(
    result("cannot_pair", {
      words: "Free WhatsApp lines are full right now.",
      fixLink: "https://whatsapp.calypso.so/project/billing/whatsapp",
    }),
  );
  await cannot.pass(30_000);
  assert.deepEqual(cannot.last(), {
    kind: "cannot",
    words: "Free WhatsApp lines are full right now.",
    fixLink: "https://whatsapp.calypso.so/project/billing/whatsapp",
  });
  assert.deepEqual(cannot.calls, []);
});

test("the next code replaces the one out, and the read for it comes as the old one lapses", async () => {
  const c = card({
    watch: [
      code(1, T0 + 1_500),
      (now) => code(2, now + 20_000, now),
      (now) => code(2, now + 17_000, now),
    ],
  });
  c.controller.delivered(code(1, T0 + 1_500));
  await c.settle();
  // 1.5 s left: the next read is due just after the code lapses, not in 3 s.
  assert.deepEqual(c.waiting(), [1_900]);
  await c.pass(1_900);
  assert.equal(c.last().seq, 2);
  assert.equal(c.last().lifetimeMs, 20_000);
  assert.deepEqual(c.waiting(), [READ_EVERY_MS]);
});

test("a code past its time is never drawn, even when a fresh read hands it over", async () => {
  const c = card({
    watch: [code(4, T0 - 500), (now) => code(5, now + 20_000, now)],
  });
  c.controller.delivered(null);
  await c.settle();
  assert.deepEqual(c.last(), { kind: "loading" });
  await c.pass(1_000);
  assert.equal(c.last().kind, "code");
  assert.equal(c.last().seq, 5);
});

test("the codes running out in front of the person starts one new pairing, and only one", async () => {
  const fresh = (now) => code(1, now + 60_000, now);
  const c = card({
    watch: [fresh, result("stopped"), fresh, result("stopped")],
    connect: [fresh],
  });
  c.controller.delivered(code(1, T0 + 60_000));
  await c.settle();
  await c.pass(READ_EVERY_MS);
  // Ran out with a live code seen: the card asks for a pairing itself, once.
  assert.deepEqual(c.calls, ["watch pairing", "watch pairing", "connect"]);
  assert.equal(c.last().kind, "code");
  await c.pass(READ_EVERY_MS * 2);
  // Ran out again: it stops and offers the button.
  assert.deepEqual(c.last(), { kind: "stopped", why: "ran_out" });
  assert.equal(c.calls.filter((call) => call === "connect").length, 1);
  await c.pass(60_000);
  assert.equal(c.calls.filter((call) => call === "connect").length, 1);

  // A press is the person asking: it starts one, and the count begins again.
  c.controller.pressedStart();
  assert.deepEqual(c.last(), { kind: "loading" });
  await c.settle();
  assert.equal(c.calls.filter((call) => call === "connect").length, 2);
  assert.equal(c.last().kind, "code");
});

test("connected ends the card's reads; a phone mid-scan is read sooner", async () => {
  const c = card({
    watch: [
      (now) => code(1, now + 50_000, now),
      result("connecting"),
      result("connected"),
    ],
  });
  c.controller.delivered(code(1, T0 + 60_000));
  await c.settle();
  await c.pass(READ_EVERY_MS);
  assert.deepEqual(c.last(), { kind: "connecting" });
  assert.deepEqual(c.waiting(), [2_000]);
  await c.pass(2_000);
  assert.deepEqual(c.last(), { kind: "connected" });
  assert.deepEqual(c.calls, [
    "watch pairing",
    "watch pairing",
    "watch connecting",
  ]);
  await c.pass(60_000);
  assert.equal(c.calls.length, 3);
  assert.deepEqual(c.waiting(), []);
});

test("out of view nothing is read; back in view the read happens; after five minutes the card stops by itself", async () => {
  const live = (now) => code(1, now + 60_000, now);
  const c = card({ watch: [live] });
  c.controller.delivered(code(1, T0 + 60_000));
  await c.settle();
  c.show(false);
  await c.pass(30_000);
  assert.equal(c.calls.length, 1);
  c.show(true);
  c.controller.cameBack();
  await c.settle();
  assert.equal(c.calls.length, 2);

  await c.pass(WATCH_FOR_MS);
  assert.deepEqual(c.last(), { kind: "stopped", why: "paused" });
  const reads = c.calls.length;
  await c.pass(60_000);
  assert.equal(c.calls.length, reads);
  // Stopped for time, it starts nothing by itself either.
  assert.equal(c.calls.includes("connect"), false);
});

test("a read that fails is tried again more slowly, and the card says so after five in a row", async () => {
  const c = card({
    watch: [
      new Error("offline"),
      { isError: true, content: [{ type: "text", text: "Error" }] },
      // An answer with no part for the card is no answer.
      { content: [{ type: "text", text: "{}" }] },
      new Error("offline"),
      new Error("offline"),
    ],
  });
  c.controller.delivered(null);
  await c.settle();
  assert.deepEqual(c.waiting(), [RETRY_AFTER_MS[0]]);
  await c.pass(RETRY_AFTER_MS[0]);
  assert.deepEqual(c.waiting(), [RETRY_AFTER_MS[1]]);
  await c.pass(RETRY_AFTER_MS[1]);
  assert.deepEqual(c.waiting(), [RETRY_AFTER_MS[2]]);
  await c.pass(RETRY_AFTER_MS[2] + RETRY_AFTER_MS[3]);
  assert.equal(c.calls.length, FAILURES_BEFORE_STOPPING);
  assert.deepEqual(c.last(), { kind: "stopped", why: "trouble" });
  await c.pass(60_000);
  assert.equal(c.calls.length, FAILURES_BEFORE_STOPPING);
});

test("one read at a time: a slow answer is not asked for twice", async () => {
  let release;
  const slow = new Promise((resolve) => {
    release = resolve;
  });
  const c = card({ watch: [() => slow] });
  c.controller.delivered(null);
  c.controller.cameBack();
  c.controller.cameBack();
  await c.settle();
  assert.deepEqual(c.calls, ["watch nothing"]);
  release(result("connected"));
  await c.settle();
  assert.deepEqual(c.last(), { kind: "connected" });
});

test("the card's clock is set by answers it asked for, never by one the host kept", async () => {
  const c = card({
    watch: [(now) => code(1, now + 30_000 + 7_000, now + 7_000)],
  });
  // A kept result from a server whose clock read an hour ahead.
  c.controller.delivered(code(1, T0 + 3_600_000 + 60_000, T0 + 3_600_000));
  assert.equal(c.controller.clock.serverNow(), T0);
  await c.settle();
  // The fresh answer came from a server seven seconds ahead of this browser.
  assert.equal(c.controller.clock.serverNow(), T0 + 7_000);
});

test("what the card is handed is checked before it is believed", () => {
  const good = code(2, T0 + 20_000);
  assert.deepEqual(readPairingCardPayload(good), {
    v: 1,
    state: "pairing",
    serverNowMs: T0,
    link: LINK,
    code: { svg: SVG, seq: 2, expiresAtMs: T0 + 20_000 },
  });
  const broken = (change) => {
    const copy = structuredClone(good);
    change(copy._meta.pairing);
    return readPairingCardPayload(copy);
  };
  assert.equal(readPairingCardPayload(null), null);
  assert.equal(readPairingCardPayload({ content: [] }), null);
  assert.equal(
    broken((p) => (p.v = 2)),
    null,
  );
  assert.equal(
    broken((p) => (p.state = "paired")),
    null,
  );
  assert.equal(
    broken((p) => (p.link = "javascript:alert(1)")),
    null,
  );
  assert.equal(
    broken((p) => delete p.code),
    null,
  );
  assert.equal(
    broken((p) => (p.code.svg = "<img src=x>")),
    null,
  );
  assert.equal(
    broken((p) => (p.serverNowMs = "now")),
    null,
  );
  // A link that is not https is dropped, not followed.
  const cannot = result("cannot_pair", { words: "No.", fixLink: "http://x" });
  assert.deepEqual(readPairingCardPayload(cannot), {
    v: 1,
    state: "cannot_pair",
    serverNowMs: T0,
    link: LINK,
    words: "No.",
  });
});

test("the card speaks the host's language, in English when it has none of its own", () => {
  const en = cardCopy(undefined);
  assert.equal(cardCopy("en-US"), en);
  assert.equal(cardCopy("fr-FR"), en);
  const es = cardCopy("es-MX");
  const pt = cardCopy("pt_BR");
  assert.notEqual(es, en);
  assert.notEqual(pt, es);
  for (const copy of [en, es, pt]) {
    assert.deepEqual(Object.keys(copy), Object.keys(en));
    for (const [key, value] of Object.entries(copy)) {
      // A point is a title and a line under it.
      const lines = (Array.isArray(value) ? value : [value]).flatMap((line) =>
        typeof line === "string" ? [line] : Object.values(line),
      );
      assert.equal(
        lines.every((line) => line.trim().length > 0),
        true,
        key,
      );
    }
    assert.equal(copy.trust.length, 3);
    assert.equal(copy.values.length, 3);
  }
});

// --- what the card says of itself ---------------------------------------------

test("a read says how long the card was out of view, and says it once", async () => {
  const live = (now) => code(1, T0 + 60_000, now);
  const c = card({ watch: [live] });
  c.controller.delivered(code(1, T0 + 60_000));
  await c.settle();
  assert.deepEqual(c.reports, [{ hiddenMs: 0, failed: 0 }]);

  // The tab is left for forty seconds: nothing is read meanwhile.
  c.show(false);
  c.controller.wentAway();
  await c.pass(40_000);
  assert.equal(c.reports.length, 1);

  c.show(true);
  c.controller.cameBack();
  await c.settle();
  assert.deepEqual(c.reports.at(-1), { hiddenMs: 40_000, failed: 0 });
  await c.pass(READ_EVERY_MS);
  assert.deepEqual(c.reports.at(-1), { hiddenMs: 0, failed: 0 });
});

test("a card opened out of view counts that time too", async () => {
  const c = card({
    watch: [(now) => code(1, T0 + 60_000, now)],
    visible: false,
  });
  c.controller.delivered(code(1, T0 + 60_000));
  await c.pass(7_000);
  assert.deepEqual(c.reports, []);
  c.show(true);
  c.controller.cameBack();
  await c.settle();
  assert.deepEqual(c.reports, [{ hiddenMs: 7_000, failed: 0 }]);
});

test("a read that failed keeps its report for the next, with the failures before it", async () => {
  const live = (now) => code(1, T0 + 60_000, now);
  const down = new Error("the host did not answer");
  const c = card({ watch: [live, down, down, live] });
  c.controller.delivered(code(1, T0 + 60_000));
  await c.settle();
  c.show(false);
  c.controller.wentAway();
  await c.pass(10_000);
  c.show(true);
  c.controller.cameBack();
  await c.settle();
  await c.pass(RETRY_AFTER_MS[0]);
  await c.pass(RETRY_AFTER_MS[1]);
  assert.deepEqual(c.reports.slice(1), [
    { hiddenMs: 10_000, failed: 0 },
    { hiddenMs: 10_000, failed: 1 },
    { hiddenMs: 10_000, failed: 2 },
  ]);
  await c.pass(READ_EVERY_MS);
  assert.deepEqual(c.reports.at(-1), { hiddenMs: 0, failed: 0 });
});

// --- the welcome ----------------------------------------------------------------

test("a welcome is drawn as it is: one read behind it, nothing started, and one press shows the code", async () => {
  const c = card({
    watch: [result("stopped"), (now) => code(1, now + 57_000, now)],
    connect: [(now) => code(1, now + 60_000, now)],
  });
  c.controller.delivered(result("welcome"));
  assert.equal(c.last().kind, "welcome");
  await c.settle();
  // The read found no pairing, which is what a welcome expects: it stays.
  assert.deepEqual(c.calls, ["watch nothing"]);
  assert.equal(c.last().kind, "welcome");

  // Nothing is read on a timer, however long it is left open.
  await c.pass(WATCH_FOR_MS * 2);
  c.controller.cameBack();
  await c.settle();
  assert.deepEqual(c.calls, ["watch nothing"]);
  assert.equal(c.last().kind, "welcome");

  // One press starts the pairing and shows the code.
  c.controller.pressedStart();
  assert.equal(c.last().kind, "loading");
  await c.settle();
  assert.deepEqual(c.calls, ["watch nothing", "connect"]);
  assert.equal(c.last().kind, "code");
  await c.pass(READ_EVERY_MS);
  assert.equal(c.calls.at(-1), "watch pairing");
});

test("behind a welcome, a line found connected or mid-pairing is shown as it is; a read that fails leaves the welcome", async () => {
  const linked = card({ watch: [result("connected")] });
  linked.controller.delivered(result("welcome"));
  await linked.settle();
  assert.equal(linked.last().kind, "connected");

  const running = card({ watch: [(now) => code(2, now + 15_000, now)] });
  running.controller.delivered(result("welcome"));
  await running.settle();
  assert.equal(running.last().kind, "code");

  const down = card({ watch: [new Error("the host did not answer")] });
  down.controller.delivered(result("welcome"));
  await down.settle();
  await down.pass(60_000);
  assert.equal(down.last().kind, "welcome");
  assert.deepEqual(down.calls, ["watch nothing"]);
});

// --- a line that was linked before ----------------------------------------------

const LINKED_AT = T0 - 6 * 3_600_000;
const DROPPED_AT = T0 - 12 * 60_000;

test("a line that was linked before is reported with its times: one read behind it, nothing started, and one press shows the code", async () => {
  const c = card({
    watch: [result("stopped")],
    connect: [(now) => code(1, now + 60_000, now)],
  });
  assert.equal(c.controller.linkedBefore, false);
  c.controller.delivered(
    result("relink", {
      lastConnectedAtMs: LINKED_AT,
      lastDisconnectedAtMs: DROPPED_AT,
    }),
  );
  assert.deepEqual(c.last(), {
    kind: "relink",
    lastConnectedAtMs: LINKED_AT,
    lastDisconnectedAtMs: DROPPED_AT,
  });
  assert.equal(c.controller.linkedBefore, true);
  await c.settle();
  // The read found no pairing, which is what the offer expects: it stays.
  assert.deepEqual(c.calls, ["watch nothing"]);
  assert.equal(c.last().kind, "relink");
  assert.deepEqual(c.waiting(), []);
  // Left open for an hour, it is still the same report and nothing was started.
  await c.pass(60 * 60_000);
  assert.equal(c.last().kind, "relink");
  assert.deepEqual(c.calls, ["watch nothing"]);

  c.controller.pressedStart();
  await c.settle();
  assert.equal(c.last().kind, "code");
  assert.equal(c.calls.at(-1), "connect");
  // The card reports on a line to the end: it never turns into the welcome.
  assert.equal(c.controller.linkedBefore, true);
});

test("a read that fails behind the report leaves the report", async () => {
  const c = card({ watch: [new Error("down")] });
  c.controller.delivered(result("relink", { lastConnectedAtMs: LINKED_AT }));
  await c.settle();
  assert.deepEqual(c.last(), { kind: "relink", lastConnectedAtMs: LINKED_AT });
  assert.deepEqual(c.waiting(), []);
});

test("a code for a line that was linked before says so, and a line never linked does not", async () => {
  const before = card({ watch: [(now) => code(1, T0 + 60_000, now)] });
  before.controller.delivered(
    result("pairing", {
      code: { svg: SVG, seq: 1, expiresAtMs: T0 + 60_000 },
      lastConnectedAtMs: LINKED_AT,
    }),
  );
  assert.equal(before.controller.linkedBefore, true);

  const never = card({ watch: [(now) => code(1, T0 + 60_000, now)] });
  never.controller.delivered(code(1, T0 + 60_000));
  assert.equal(never.controller.linkedBefore, false);
});

test("a linked line says since when, and whether new chats are paused", async () => {
  const c = card({ watch: [result("connected")] });
  c.controller.delivered(
    result("connected", { lastConnectedAtMs: LINKED_AT, paused: true }),
  );
  assert.deepEqual(c.views[0], {
    kind: "connected",
    sinceMs: LINKED_AT,
    paused: true,
  });
  assert.equal(c.controller.linkedBefore, true);
  // The read that confirms it knows neither: what was said stands.
  await c.settle();
  assert.deepEqual(c.calls, ["watch nothing"]);
  assert.deepEqual(c.last(), {
    kind: "connected",
    sinceMs: LINKED_AT,
    paused: true,
  });
});

test("a line coming back by itself is watched until it is back, with nothing started", async () => {
  const c = card({
    watch: [
      result("stopped"),
      result("connecting"),
      result("stopped"),
      result("connected"),
    ],
  });
  c.controller.delivered(
    result("reconnecting", { lastDisconnectedAtMs: DROPPED_AT }),
  );
  assert.deepEqual(c.last(), {
    kind: "reconnecting",
    lastDisconnectedAtMs: DROPPED_AT,
  });
  await c.settle();
  // No pairing is running, and none is expected: it keeps looking.
  assert.equal(c.last().kind, "reconnecting");
  assert.deepEqual(c.waiting(), [READ_EVERY_MS]);
  await c.pass(READ_EVERY_MS);
  // The socket opening is the line coming back, not a phone mid-scan.
  assert.equal(c.last().kind, "reconnecting");
  await c.pass(READ_EVERY_MS);
  assert.equal(c.last().kind, "reconnecting");
  await c.pass(READ_EVERY_MS);
  assert.equal(c.last().kind, "connected");
  assert.deepEqual(c.waiting(), []);
  assert.equal(c.calls.includes("connect"), false);
});

test("a line that does not come back is left as it was said: no code failed, and none ran out", async () => {
  const still = card({ watch: [result("stopped")] });
  still.controller.delivered(result("reconnecting"));
  await still.settle();
  assert.deepEqual(still.waiting(), [READ_EVERY_MS]);
  await still.pass(WATCH_FOR_MS + READ_EVERY_MS);
  // It looked for the five minutes a card looks, and then stopped looking.
  assert.equal(still.calls.length > 50, true);
  assert.equal(still.last().kind, "reconnecting");
  assert.deepEqual(still.waiting(), []);
  assert.equal(still.calls.includes("connect"), false);

  const down = card({ watch: [new Error("down")] });
  down.controller.delivered(result("reconnecting"));
  await down.settle();
  await down.pass(RETRY_AFTER_MS.reduce((sum, ms) => sum + ms, 0) * 2);
  assert.equal(down.last().kind, "reconnecting");
  assert.equal(
    down.calls.filter((call) => call.startsWith("watch")).length,
    FAILURES_BEFORE_STOPPING,
  );
});

test("the times a card is handed are believed only as times", () => {
  const read = (extra) => readPairingCardPayload(result("relink", extra));
  assert.equal(
    read({ lastConnectedAtMs: LINKED_AT }).lastConnectedAtMs,
    LINKED_AT,
  );
  for (const not of ["yesterday", -5, 0, Number.NaN, null, {}]) {
    const payload = read({ lastConnectedAtMs: not, lastDisconnectedAtMs: not });
    assert.equal("lastConnectedAtMs" in payload, false);
    assert.equal("lastDisconnectedAtMs" in payload, false);
  }
  assert.equal(
    readPairingCardPayload(result("connected", { paused: true })).paused,
    true,
  );
  assert.equal(
    "paused" in readPairingCardPayload(result("connected", { paused: "yes" })),
    false,
  );
  for (const state of ["relink", "reconnecting"]) {
    assert.equal(readPairingCardPayload(result(state)).state, state);
  }
});

test("the report has its words in each language of the product", () => {
  const english = Object.keys(cardCopy("en").report).sort();
  for (const locale of ["es", "pt-BR"]) {
    const words = cardCopy(locale).report;
    assert.deepEqual(Object.keys(words).sort(), english);
    for (const [key, said] of Object.entries(words)) {
      assert.equal(typeof said === "string" && said.length > 0, true, key);
      // Nothing left in English but the product's own names.
      if (!["reconnect"].includes(key)) {
        assert.notEqual(said, cardCopy("en").report[key], `${locale} ${key}`);
      }
    }
  }
});

// --- on a phone, which cannot scan its own screen -----------------------------------

test("on a phone, the offer to connect leads to a second screen and starts nothing", async () => {
  for (const offer of ["welcome", "relink"]) {
    const c = card({
      phone: true,
      watch: [result("stopped")],
      connect: [(now) => code(1, now + 60_000, now)],
    });
    c.controller.delivered(result(offer));
    await c.settle();
    assert.equal(c.last().kind, offer);
    c.controller.pressedStart();
    await c.settle();
    assert.deepEqual(c.last(), { kind: "second_screen" }, offer);
    // No pairing was asked for, and nothing is read while it waits.
    assert.equal(c.calls.includes("connect"), false);
    assert.deepEqual(c.waiting(), []);
    await c.pass(60 * 60_000);
    assert.deepEqual(c.last(), { kind: "second_screen" });
    assert.equal(c.calls.includes("connect"), false);
  }
});

test("someone whose WhatsApp is on another phone gets the code after all", async () => {
  const c = card({
    phone: true,
    watch: [(now) => code(1, T0 + 60_000, now)],
    connect: [(now) => code(1, now + 60_000, now)],
  });
  c.controller.delivered(result("welcome"));
  await c.settle();
  c.controller.pressedStart();
  assert.equal(c.last().kind, "second_screen");
  c.controller.pressedAnotherPhone();
  await c.settle();
  assert.equal(c.last().kind, "code");
  assert.equal(c.calls.filter((call) => call === "connect").length, 1);
  // From here on it is a pairing like any other: the next code is drawn too.
  await c.pass(READ_EVERY_MS);
  assert.equal(c.last().kind, "code");
});

test("on a phone, a card that opens on a code shows no code, and reads nothing more", async () => {
  // "Connect my WhatsApp", said in words: the pairing is already running.
  const c = card({ phone: true, watch: [(now) => code(1, T0 + 60_000, now)] });
  c.controller.delivered(code(1, T0 + 60_000));
  await c.settle();
  assert.deepEqual(
    c.views.map((view) => view.kind),
    ["second_screen"],
  );
  assert.deepEqual(c.calls, []);
  await c.pass(5 * 60_000);
  assert.deepEqual(c.calls, []);

  // Asked for after all, the code of the pairing still running is picked up.
  const other = card({
    phone: true,
    watch: [(now) => code(1, T0 + 60_000, now)],
    connect: [(now) => code(1, T0 + 60_000, now)],
  });
  other.controller.delivered(code(1, T0 + 60_000));
  other.controller.pressedAnotherPhone();
  await other.settle();
  assert.equal(other.last().kind, "code");
});

test("on a phone, a line that is linked, coming back or cannot pair is shown as anywhere", async () => {
  for (const [state, kind] of [
    ["connected", "connected"],
    ["reconnecting", "reconnecting"],
    ["connecting", "connecting"],
  ]) {
    const c = card({
      phone: true,
      watch: [result(state === "reconnecting" ? "stopped" : state)],
    });
    c.controller.delivered(result(state));
    assert.equal(c.views[0].kind, kind, state);
  }
});

test("on a computer nothing changes: the press starts the pairing", async () => {
  const c = card({
    watch: [result("stopped")],
    connect: [(now) => code(1, now + 60_000, now)],
  });
  c.controller.delivered(result("welcome"));
  await c.settle();
  c.controller.pressedStart();
  await c.settle();
  assert.equal(c.last().kind, "code");
  assert.equal(
    c.views.some((view) => view.kind === "second_screen"),
    false,
  );
});
