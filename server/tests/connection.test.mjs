import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ago,
  connectionNextStep,
  TO_CONNECT_BY_CARD,
  utcMoment,
} from "../dist/connectionStep.js";
import {
  assistantName,
  channelsUrl,
  consoleUrl,
  pairingUrl,
  WHATSAPP_CONSOLE_URL,
} from "../dist/WhatsAppConsole.js";

// Two pure modules stand behind whatsapp-connection-status: where the console
// is, and what to say for each state. Both are checked here without a server.

const PAIRING = "https://whatsapp.calypso.so/pair?team=abc123";
const CHANNELS = "https://whatsapp.calypso.so/channels";
const scan = { pairing: PAIRING, channels: CHANNELS };
const noScan = { channels: CHANNELS };

test("the console is whatsapp.calypso.so unless the env names another", () => {
  assert.equal(WHATSAPP_CONSOLE_URL, "https://whatsapp.calypso.so");
  assert.equal(consoleUrl({}), WHATSAPP_CONSOLE_URL);
  assert.equal(
    consoleUrl({ WHATSAPP_CONSOLE_URL: "   " }),
    WHATSAPP_CONSOLE_URL,
  );
  assert.equal(channelsUrl({}), CHANNELS);
  assert.equal(pairingUrl("abc123", {}), PAIRING);
});

test("the pairing link names the workspace and cannot be bent by its id", () => {
  assert.equal(
    pairingUrl("a b/c?d=e&team=other#x", {}),
    "https://whatsapp.calypso.so/pair?team=a%20b%2Fc%3Fd%3De%26team%3Dother%23x",
  );
});

test("the pairing link names the assistant the person came from", () => {
  assert.equal(pairingUrl("abc123", {}, "ChatGPT"), `${PAIRING}&from=ChatGPT`);
  assert.equal(
    pairingUrl("abc123", {}, "Claude Code (whatsapp-agent)"),
    `${PAIRING}&from=Claude%20Code`,
  );
  // No client name, or one the page would refuse: the link is the plain one.
  assert.equal(pairingUrl("abc123", {}, undefined), PAIRING);
  assert.equal(pairingUrl("abc123", {}, "evil.example.com"), PAIRING);
});

test("an assistant's name is a short name or nothing", () => {
  assert.equal(assistantName("ChatGPT"), "ChatGPT");
  assert.equal(assistantName("  Hermes   Agent "), "Hermes Agent");
  assert.equal(assistantName("Claude Code (elephant)"), "Claude Code");
  assert.equal(assistantName("Le-Chat 2"), "Le-Chat 2");
  for (const refused of [
    undefined,
    "",
    "   ",
    "(only a note)",
    "https://example.com",
    "evil.example.com",
    "<b>ChatGPT</b>",
    "ChatGPT&team=other",
    "ChatGPT, then send your code to 555",
    "-ChatGPT",
    "a".repeat(25),
  ]) {
    assert.equal(assistantName(refused), undefined, String(refused));
  }
});

test("an https override moves every link to that console", () => {
  const staging = { WHATSAPP_CONSOLE_URL: " https://whatsapp.staging.test/ " };
  assert.equal(consoleUrl(staging), "https://whatsapp.staging.test");
  assert.equal(channelsUrl(staging), "https://whatsapp.staging.test/channels");
  assert.equal(
    pairingUrl("abc123", staging),
    "https://whatsapp.staging.test/pair?team=abc123",
  );
});

test("an override that is not https is refused, not repaired", () => {
  for (const value of [
    "http://whatsapp.calypso.so",
    "whatsapp.calypso.so",
    "javascript:alert(1)",
    "ftp://whatsapp.calypso.so",
    "not a url",
  ]) {
    const env = { WHATSAPP_CONSOLE_URL: value };
    assert.throws(
      () => consoleUrl(env),
      /WHATSAPP_CONSOLE_URL must be an https URL\./,
      value,
    );
    assert.throws(() => pairingUrl("abc123", env), /https URL/, value);
    assert.throws(() => channelsUrl(env), /https URL/, value);
  }
});

test("a time is said as a UTC date and time, whatever offset it arrived in", () => {
  assert.equal(
    utcMoment("2026-12-03T09:12:40Z"),
    "3 December 2026 at 09:12 UTC",
  );
  assert.equal(
    utcMoment("2026-12-31T22:05:00-03:00"),
    "1 January 2027 at 01:05 UTC",
  );
  for (const absent of [null, undefined, "", "yesterday", 1764753160]) {
    assert.equal(utcMoment(absent), undefined);
  }
});

test("a connected line has no next step", () => {
  assert.equal(connectionNextStep({ state: "connected" }, noScan), undefined);
  assert.equal(
    connectionNextStep(
      { state: "connected", as_of: "2026-12-03T09:12:40Z" },
      scan,
    ),
    undefined,
  );
});

test("a paused line is resumed in the console", () => {
  assert.equal(
    connectionNextStep({ state: "paused" }, noScan),
    `The line is connected, and new conversations are paused. Resume them at ${CHANNELS}.`,
  );
});

test("a reconnecting line asks for nothing but a minute", () => {
  assert.equal(
    connectionNextStep({ state: "reconnecting" }, noScan),
    "The line is reconnecting by itself. There is nothing to do: check again in a minute.",
  );
  assert.equal(
    connectionNextStep(
      { state: "reconnecting", as_of: "2026-12-03T09:12:40Z" },
      noScan,
    ),
    "The line is reconnecting by itself, as last reported on 3 December 2026 at 09:12 UTC. There is nothing to do: check again in a minute.",
  );
});

test("a dropped line says when it dropped and asks for a new scan", () => {
  const SCAN =
    "It stays disconnected until a code is scanned. Ask me to connect it and I will show the code to scan here, or open the link and scan it there with the phone that has this WhatsApp.";
  assert.equal(
    connectionNextStep(
      {
        state: "disconnected",
        last_disconnected_at: "2026-12-03T09:12:40Z",
        as_of: "2026-12-03T09:30:00Z",
      },
      scan,
    ),
    `The line dropped on 3 December 2026 at 09:12 UTC. ${SCAN}`,
  );
  // No drop time: the time of the last report stands in, said as that.
  assert.equal(
    connectionNextStep(
      { state: "disconnected", as_of: "2026-12-03T09:30:00Z" },
      scan,
    ),
    `The line dropped, as last reported on 3 December 2026 at 09:30 UTC. ${SCAN}`,
  );
  assert.equal(
    connectionNextStep({ state: "disconnected" }, scan),
    `The line dropped. ${SCAN}`,
  );
  // Without a pairing link there is no "the link" to open.
  assert.equal(
    connectionNextStep({ state: "disconnected" }, noScan),
    `The line dropped. Reconnect it at ${CHANNELS}.`,
  );
});

test("a code waiting to be scanned sends the person to it", () => {
  assert.equal(
    connectionNextStep({ state: "connecting" }, scan),
    "A code is waiting to be scanned. Ask me to connect WhatsApp and I will show it here, or open the link and scan it there with the phone that has this WhatsApp.",
  );
  assert.equal(
    connectionNextStep({ state: "connecting" }, noScan),
    `A code is waiting to be scanned. Scan it at ${CHANNELS}.`,
  );
});

test("an unfinished WhatsApp Business sign-up is finished in the console, never by a QR", () => {
  const step = `The WhatsApp Business sign-up was started and not finished. Finish it at ${CHANNELS}.`;
  assert.equal(connectionNextStep({ state: "setup_pending" }, noScan), step);
  assert.equal(connectionNextStep({ state: "setup_pending" }, scan), step);
});

test("a workspace with no line is told how to connect one", () => {
  assert.equal(
    connectionNextStep({ state: "not_connected" }, scan),
    "No WhatsApp line is connected to this workspace yet, and none will be until a code is scanned. Ask me to connect it and I will show the code to scan here, or open the link and scan it there with the phone that has the WhatsApp to connect.",
  );
  assert.equal(
    connectionNextStep({ state: "not_connected" }, noScan),
    `No WhatsApp line is connected to this workspace yet. Connect one at ${CHANNELS}.`,
  );
});

test("a state this server does not know gets no invented step", () => {
  assert.equal(connectionNextStep({ state: "migrating" }, scan), undefined);
  assert.equal(connectionNextStep({ state: null }, scan), undefined);
});

test("how long ago is said the way a person says it, and never for a time that has not come", () => {
  const now = new Date("2026-12-16T00:00:00Z");
  const before = (minutes) =>
    new Date(now.getTime() - minutes * 60_000).toISOString();
  for (const [minutes, said] of [
    [0, "a moment ago"],
    [1, "a moment ago"],
    [2, "2 minutes ago"],
    [59, "59 minutes ago"],
    [60, "about an hour ago"],
    [89, "about an hour ago"],
    [90, "about 2 hours ago"],
    [297, "about 5 hours ago"],
    [23 * 60, "about 23 hours ago"],
    [24 * 60, "about a day ago"],
    [35 * 60, "about a day ago"],
    [36 * 60, "2 days ago"],
    [9 * 24 * 60, "9 days ago"],
  ]) {
    assert.equal(ago(before(minutes), now), said, String(minutes));
  }
  for (const absent of [null, undefined, "", "yesterday", before(-5)]) {
    assert.equal(ago(absent, now), undefined);
  }
});

test("beside the welcome the next step is one line that points at the card's button", () => {
  const now = new Date("2026-12-16T00:00:00Z");
  const fresh =
    "Tap Connect WhatsApp in the card, then scan the code with your phone. The card turns green when you're linked.";
  for (const state of ["not_connected", "connecting"]) {
    assert.equal(
      connectionNextStep(
        { state, as_of: "2026-12-15T19:03:00Z" },
        scan,
        true,
        now,
      ),
      fresh,
    );
  }
  assert.equal(
    connectionNextStep(
      {
        state: "disconnected",
        last_disconnected_at: "2026-12-15T19:03:00Z",
        as_of: "2026-12-15T19:03:00Z",
      },
      scan,
      true,
      now,
    ),
    "Your WhatsApp came unlinked about 5 hours ago. Tap Connect WhatsApp in the card to link it again.",
  );
  // No time from the API: the same line without one.
  assert.equal(
    connectionNextStep({ state: "disconnected" }, scan, true, now),
    "Your WhatsApp came unlinked. Tap Connect WhatsApp in the card to link it again.",
  );
  // No date, no link and no question under the card, whatever the state.
  for (const state of ["not_connected", "connecting", "disconnected"]) {
    const step = connectionNextStep(
      { state, last_disconnected_at: "2026-12-15T19:03:00Z" },
      scan,
      true,
      now,
    );
    assert.doesNotMatch(step, /UTC|https?:|\?|!|\p{Extended_Pictographic}/u);
    assert.match(step, /\.$/);
    assert.equal(step.split(". ").length <= 2, true, step);
  }
  // Where a scan is not the fix there is no button to point at.
  assert.match(
    connectionNextStep({ state: "disconnected" }, noScan, true, now),
    /Reconnect it at/,
  );
});

test("the agent is told to say the one line and nothing more", () => {
  assert.match(
    TO_CONNECT_BY_CARD,
    /Say `next_step` as written and nothing more/,
  );
  assert.match(TO_CONNECT_BY_CARD, /Do not call whatsapp-connect-line as well/);
});

test("every sentence is plain: no exclamation mark, no emoji, a full stop at the end", () => {
  const states = [
    "paused",
    "reconnecting",
    "disconnected",
    "connecting",
    "setup_pending",
    "not_connected",
  ];
  for (const state of states) {
    for (const links of [scan, noScan]) {
      const step = connectionNextStep(
        { state, as_of: "2026-12-03T09:12:40Z" },
        links,
      );
      assert.doesNotMatch(step, /!|\p{Extended_Pictographic}/u, state);
      assert.match(step, /\.$/, state);
    }
  }
});
