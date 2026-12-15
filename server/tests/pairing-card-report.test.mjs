import assert from "node:assert/strict";
import { test } from "node:test";
import { ReportedRead } from "../dist/card/ReportedRead.js";

// The card's report of itself rides on its read of the line. It is a note
// for the server's log, so a host that will not carry it must cost the
// person nothing: the read is made again without it.

const REPORT = { hidden_ms: 0, failed: 0, screen: 390, touch: true };
const OK = { content: [], _meta: { pairing: { v: 1, state: "connecting" } } };
const REFUSED = { isError: true, content: [{ type: "text", text: "no" }] };

/** A host that answers each call from a function of its inputs. */
function host(answer) {
  const calls = [];
  const reads = new ReportedRead((args) => {
    calls.push(args);
    const value = answer(args);
    return value instanceof Error
      ? Promise.reject(value)
      : Promise.resolve(value);
  });
  return { reads, calls };
}
const reported = (args) => "screen" in args;

test("a host that carries the report gets it with every read", async () => {
  const { reads, calls } = host(() => OK);
  assert.equal(await reads.read("pairing", REPORT), OK);
  assert.equal(await reads.read("nothing", REPORT), OK);
  assert.deepEqual(calls, [
    { was: "pairing", ...REPORT },
    { was: "nothing", ...REPORT },
  ]);
});

test("a host that refuses the report is read without it, at once and from then on", async () => {
  for (const refusal of [REFUSED, new Error("unknown input")]) {
    const { reads, calls } = host((args) => (reported(args) ? refusal : OK));
    assert.equal(await reads.read("pairing", REPORT), OK);
    assert.equal(await reads.read("pairing", REPORT), OK);
    assert.deepEqual(calls, [
      { was: "pairing", ...REPORT },
      { was: "pairing" },
      { was: "pairing" },
    ]);
  }
});

test("when the read fails either way the report was not the reason: the failure is handed on, and the report is sent again", async () => {
  let down = true;
  const { reads, calls } = host(() => (down ? REFUSED : OK));
  assert.equal(await reads.read("pairing", REPORT), REFUSED);
  down = false;
  assert.equal(await reads.read("pairing", REPORT), OK);
  assert.deepEqual(calls.map(reported), [true, false, true]);

  const gone = host(() => new Error("the host did not answer"));
  await assert.rejects(gone.reads.read("pairing", REPORT), /did not answer/);
  assert.deepEqual(gone.calls.map(reported), [true, false]);
});
