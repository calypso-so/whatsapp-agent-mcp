import assert from "node:assert/strict";
import { test } from "node:test";
import { PairingRefused } from "../dist/api/WhatsAppPairing.js";
import { PairingAnswer } from "../dist/pairing/PairingAnswer.js";
import { PairingSession } from "../dist/pairing/PairingSession.js";
import { TO_SHOW } from "../dist/pairing/PairingStep.js";

// The two parts the connect tool joins: where a pairing stands, with no
// words, and the answer for that, with no runtime. The tool's own tests
// (pairing.test.mjs) cover them together, through the console's door.

const QR = "2@abcDEF123,xyz789,secret-pairing-text";

/** A code as a runtime that times and counts its codes reports it. */
const code = (seq, ageMs, qr = QR) => {
  const issued = Date.now() - ageMs;
  return {
    status: "pairing",
    connected: false,
    qr,
    qr_updated_at_unix: issued,
    metadata: {
      pairingStartedAtUnix: issued,
      pairingQrExpiresAtUnix: issued + 60_000,
      pairingCodeExpiresAtUnix: issued + (seq === 1 ? 60_000 : 20_000),
      pairingCodeSeq: seq,
    },
  };
};

/** A door that answers from what it is given and remembers what was asked. */
function door({ status, pair }) {
  const asked = [];
  const answer = async (what) => {
    if (what instanceof Error) throw what;
    return what;
  };
  return {
    asked,
    status: () => {
      asked.push("status");
      return answer(status);
    },
    pair: (fresh = false) => {
      asked.push(fresh ? "pair fresh" : "pair");
      return answer(pair);
    },
  };
}

test("a code already out and still good is the progress, and the runtime is asked nothing more", async () => {
  const line = code(1, 10_000);
  const way = door({ status: line });
  const progress = await new PairingSession(way).begin();
  assert.equal(progress.kind, "code");
  assert.equal(progress.lineBefore, line);
  assert.equal(progress.code.text, QR);
  assert.equal(progress.code.attempt, 1);
  assert.equal(progress.code.arrival, "first");
  assert.equal(progress.code.reused, true);
  assert.ok(progress.code.seconds >= 43 && progress.code.seconds <= 45);
  assert.ok(
    Math.abs(progress.code.expiresAtMs - (Date.now() + 50_000)) < 2_000,
  );
  assert.deepEqual(way.asked, ["status"]);
});

test("a line with no pairing gets one, and a pairing given up on gets a new socket", async () => {
  const started = door({ status: { status: "idle" }, pair: code(1, 0) });
  const first = await new PairingSession(started).begin();
  assert.equal(first.kind, "code");
  assert.equal(first.code.arrival, "first");
  assert.equal(first.code.reused, false);
  assert.deepEqual(started.asked, ["status", "pair"]);

  const ended = door({
    status: { status: "pairing", last_error: "QR refs attempts ended", qr: QR },
    pair: code(1, 0),
  });
  const again = await new PairingSession(ended).begin();
  assert.equal(again.code.arrival, "restarted");
  assert.deepEqual(ended.asked, ["status", "pair fresh"]);

  // A later code of a running pairing is a renewal, whoever asked for it.
  const later = await new PairingSession(
    door({ status: code(3, 1_000) }),
  ).begin();
  assert.equal(later.code.arrival, "renewed");
  assert.equal(later.code.attempt, 3);
});

test("a start that answers with the last code of a run that ended hands out no dead code", async () => {
  // What production saw: the line still carries code 4 of a run that ended
  // a minute ago, and the runtime's answer to the start carries it too. The
  // new run's first code shows a moment later.
  const dead = code(4, 80_000);
  const FRESH = "2@freshCODE789,abc345,first-of-the-new-run";
  const line = ({ freshAfterStart }) => {
    const asked = [];
    let started = false;
    return {
      asked,
      status: async () => {
        asked.push("status");
        return started && freshAfterStart ? code(1, 300, FRESH) : dead;
      },
      pair: async () => {
        asked.push("pair");
        started = true;
        return dead;
      },
    };
  };

  const renewed = line({ freshAfterStart: true });
  const progress = await new PairingSession(renewed).begin();
  assert.equal(progress.kind, "code");
  assert.equal(progress.code.text, FRESH);
  assert.equal(progress.code.attempt, 1);
  assert.ok(progress.code.seconds > 40, String(progress.code.seconds));
  assert.equal(renewed.asked.filter((ask) => ask === "pair").length, 1);

  // No new code in time: the line is on its way, and no code is shown.
  const slow = line({ freshAfterStart: false });
  const waiting = await new PairingSession(slow).begin();
  assert.equal(waiting.kind, "connecting");
});

test("connected, connecting and too many codes are progress without a code", async () => {
  const connected = { status: "connected", connected: true };
  assert.equal(
    (await new PairingSession(door({ status: connected })).begin()).kind,
    "connected",
  );
  // Connected by the time the pairing was asked for.
  assert.equal(
    (
      await new PairingSession(
        door({ status: { status: "idle" }, pair: connected }),
      ).begin()
    ).kind,
    "connected",
  );
  const opening = { status: "connecting" };
  assert.equal(
    (await new PairingSession(door({ status: opening, pair: opening })).begin())
      .kind,
    "connecting",
  );
  const seventh = await new PairingSession(
    door({ status: code(7, 1_000) }),
  ).begin();
  assert.equal(seventh.kind, "too_many");
  assert.equal(seventh.attempt, 7);
});

test("the console's no is progress, never an exception; anything else still throws", async () => {
  const full = new PairingRefused("full", "free lines full", 409);
  const refused = await new PairingSession(
    door({ status: { status: "idle" }, pair: full }),
  ).begin();
  assert.equal(refused.kind, "refused");
  assert.equal(refused.reason, "full");
  assert.equal(refused.httpStatus, 409);
  assert.deepEqual(refused.lineBefore, { status: "idle" });

  // Refused on the first read: the line as it was is not known.
  const silent = new PairingRefused("unavailable", "no answer");
  const unread = await new PairingSession(door({ status: silent })).begin();
  assert.equal(unread.kind, "refused");
  assert.equal(unread.httpStatus, null);
  assert.equal(unread.lineBefore, undefined);

  await assert.rejects(
    new PairingSession(door({ status: new TypeError("a bug") })).begin(),
    /a bug/,
  );
});

test("the answer for a code is the picture, then the fields in their order; without a code, words and the link", async () => {
  const links = {
    pairing: "https://whatsapp.calypso.so/pair?team=team-1",
    channels: "https://whatsapp.calypso.so/channels",
    billing: "https://whatsapp.calypso.so/project/billing/whatsapp",
    reconnect: "https://whatsapp.calypso.so/pair?team=team-1",
  };
  const answer = new PairingAnswer(links);
  const shown = await answer.code({
    text: QR,
    attempt: 2,
    seconds: 13,
    expiresAtMs: 1_800_000_018_000,
    arrival: "renewed",
    reused: false,
  });
  assert.deepEqual(Object.keys(shown.json), [
    "state",
    "attempt",
    "qr_valid_for_seconds",
    "qr_expires_at",
    "qr_code",
    "to_show",
    "pairing_link",
    "next_step",
  ]);
  assert.equal(shown.json.state, "pairing");
  assert.equal(shown.json.qr_code, QR);
  assert.equal(shown.json.to_show, TO_SHOW);
  assert.equal(shown.json.qr_expires_at, "2027-01-15T08:00:18.000Z");
  assert.match(shown.json.next_step, /fresh code, good for about 13 seconds/);
  assert.equal(shown.image.mimeType, "image/png");
  assert.ok(Buffer.isBuffer(shown.image.data));

  const done = answer.words({ kind: "connected" });
  assert.deepEqual(Object.keys(done.json), ["state", "next_step"]);
  assert.equal(done.image, undefined);

  const full = answer.words({ kind: "refused", reason: "full" });
  assert.deepEqual(Object.keys(full.json), [
    "state",
    "reason",
    "pairing_link",
    "next_step",
    "to_retry",
  ]);
  assert.equal(full.json.state, "not_paired");

  const many = answer.words({ kind: "too_many" }, 7);
  assert.equal(many.json.state, "pairing");
  assert.equal(many.json.attempt, 7);
  assert.equal(JSON.stringify(many).includes(QR), false);
});
