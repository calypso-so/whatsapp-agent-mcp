import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import {
  PairingRefused,
  WhatsAppPairing,
} from "../dist/api/WhatsAppPairing.js";
import {
  attemptOf,
  decide,
  MAX_CODES,
  nextStep,
  secondsToSay,
  TO_SHOW,
} from "../dist/pairing/PairingStep.js";
import { QR_IMAGE_WIDTH_PX, qrImage } from "../dist/pairing/QrImage.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// The pairing from the chat: a pure step that decides and words, a picture,
// a door (the console's proxy) and the tool that puts them together.

const NOW = 1_800_000_000_000;
const QR = "2@abcDEF123,xyz789,secret-pairing-text";
const links = {
  pairing: "https://whatsapp.calypso.so/pair?team=team-1",
  channels: "https://whatsapp.calypso.so/channels",
  billing: "https://whatsapp.calypso.so/project/billing/whatsapp",
  reconnect: "https://whatsapp.calypso.so/pair?team=team-1",
};

const pairing = (overrides = {}) => ({
  status: "pairing",
  connected: false,
  linked: false,
  qr: QR,
  qr_updated_at_unix: NOW - 10_000,
  metadata: {
    pairingStartedAtUnix: NOW - 10_000,
    pairingQrExpiresAtUnix: NOW + 50_000,
  },
  ...overrides,
});

// --- the step -----------------------------------------------------------------

test("a connected line needs nothing; a good code is shown as it is; a lapsing one is asked for again", () => {
  assert.deepEqual(decide({ status: "connected", connected: true }, NOW), {
    kind: "connected",
  });
  assert.deepEqual(decide(pairing(), NOW), {
    kind: "reuse",
    qr: QR,
    expiresAtMs: NOW + 50_000,
  });
  // Less than twenty seconds left: the round trip would eat it.
  const lapsing = pairing({
    metadata: {
      pairingStartedAtUnix: NOW - 50_000,
      pairingQrExpiresAtUnix: NOW + 12_000,
    },
  });
  assert.deepEqual(decide(lapsing, NOW), { kind: "pair" });
  // No pairing running at all.
  assert.deepEqual(decide({ status: "idle", linked: false }, NOW), {
    kind: "pair",
  });
  assert.deepEqual(decide({}, NOW), { kind: "pair" });
});

test("a pairing the runtime gave up on gets a new socket, never a resume", () => {
  for (const status of [
    { status: "logged_out" },
    { status: "runtime_unavailable" },
    { status: "disconnected", linked: true },
    { status: "pairing", last_error: "QR refs attempts ended", qr: QR },
    { status: "pairing", metadata: { disconnectReasonCategory: "qr_expired" } },
  ]) {
    assert.deepEqual(
      decide(status, NOW),
      { kind: "fresh" },
      JSON.stringify(status),
    );
  }
});

test("the seconds said are what the code has, less a round trip, never below zero", () => {
  assert.equal(secondsToSay(NOW + 50_000, NOW), 45);
  assert.equal(secondsToSay(NOW + 3_000, NOW), 0);
  assert.equal(secondsToSay(NOW - 1_000, NOW), 0);
  // No stamp from the runtime: a code lives sixty seconds, so fifty-five are said.
  assert.equal(secondsToSay(0, NOW), 55);
  // A stamp further out than a code lives is not believed.
  assert.equal(secondsToSay(NOW + 600_000, NOW), 55);
});

test("the attempt is counted from the runtime's own clock, one code a minute", () => {
  assert.equal(attemptOf(pairing()), 1);
  assert.equal(
    attemptOf(
      pairing({
        qr_updated_at_unix: NOW,
        metadata: { pairingStartedAtUnix: NOW - 4 * 60_000 - 1 },
      }),
    ),
    5,
  );
  assert.equal(attemptOf({}), 1);
  assert.equal(MAX_CODES, 6);
});

test("every moment has its words: seconds, one link, the steps on the phone", () => {
  const first = nextStep({ kind: "first", seconds: 45 }, links);
  assert.match(first, /about 45 seconds/);
  assert.match(first, /Linked devices → Link a device/);
  assert.match(first, /say "new code"/);
  assert.equal((first.match(/https?:\/\//g) ?? []).length, 1);
  assert.match(
    nextStep({ kind: "renewed", seconds: 50 }, links),
    /fresh code, good for about 50 seconds/,
  );
  assert.match(
    nextStep({ kind: "restarted", seconds: 55 }, links),
    /expired unscanned, so I started a new pairing/,
  );
  assert.match(
    nextStep({ kind: "connected" }, links),
    /Your WhatsApp is connected/,
  );
  assert.match(
    nextStep({ kind: "already_connected" }, links),
    /already connected; nothing to scan/,
  );
  assert.match(nextStep({ kind: "too_many" }, links), /6 codes without a scan/);
  assert.match(
    nextStep({ kind: "use_channels" }, links),
    /WhatsApp Business connection/,
  );
  assert.match(
    nextStep({ kind: "refused", reason: "full" }, links),
    /Free WhatsApp lines are full/,
  );
  assert.match(
    nextStep({ kind: "refused", reason: "unentitled" }, links),
    /no active plan/,
  );
  assert.match(
    nextStep({ kind: "refused", reason: "forbidden" }, links),
    /Reconnect WhatsApp Agent/,
  );
  assert.match(
    nextStep({ kind: "refused", reason: "unauthorized" }, links),
    /before pairing from the chat existed/,
  );
  assert.match(
    nextStep({ kind: "refused", reason: "unavailable" }, links),
    /did not answer/,
  );
  // Never minutes, never a module described.
  for (const kind of ["first", "renewed", "restarted"]) {
    const words = nextStep({ kind, seconds: 40 }, links);
    assert.doesNotMatch(words, /minute/);
    assert.doesNotMatch(words, /black|white|square|module/i);
  }
});

// --- the picture ----------------------------------------------------------------

test("the picture is a PNG of the given width that reads back to the code's text", async () => {
  const png = await qrImage(QR);
  assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  const decoded = PNG.sync.read(png);
  assert.equal(decoded.width, QR_IMAGE_WIDTH_PX);
  const read = jsQR(
    new Uint8ClampedArray(decoded.data),
    decoded.width,
    decoded.height,
  );
  assert.equal(read?.data, QR);
});

// --- the door ---------------------------------------------------------------------

function door(handle) {
  const calls = [];
  const fetchStub = async (url, init) => {
    const { pathname, search } = new URL(String(url));
    calls.push({
      path: pathname + search,
      method: init.method,
      authorization: init.headers.Authorization,
    });
    const answer = handle(pathname + search, init.method);
    return new Response(JSON.stringify(answer.body ?? {}), {
      status: answer.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { calls, fetch: fetchStub };
}

test("the door knocks on the console's proxy with the person's own token, for the pairing paths only", async () => {
  const { calls, fetch } = door(() => ({ body: pairing() }));
  const client = new WhatsAppPairing({
    consoleOrigin: "https://whatsapp.calypso.so/",
    teamId: "team 1/x",
    accessToken: "eyJ.token.sig",
    fetch,
  });
  await client.status();
  await client.pair();
  await client.pair(true);
  assert.deepEqual(
    calls.map((call) => [call.method, call.path]),
    [
      [
        "GET",
        "/api/channel-runtime/v1/channels/whatsapp_qr/sessions/team%201%2Fx",
      ],
      [
        "POST",
        "/api/channel-runtime/v1/channels/whatsapp_qr/sessions/team%201%2Fx/pair",
      ],
      [
        "POST",
        "/api/channel-runtime/v1/channels/whatsapp_qr/sessions/team%201%2Fx/pair?forceNew=true",
      ],
    ],
  );
  assert.ok(
    calls.every((call) => call.authorization === "Bearer eyJ.token.sig"),
  );
});

test("the console's refusals come back typed", async () => {
  const cases = [
    [409, { data: { error: "free_line_capacity_full" } }, "full"],
    [402, { data: { error: "whatsapp_subscription_required" } }, "unentitled"],
    [403, {}, "forbidden"],
    [401, {}, "unauthorized"],
    [502, {}, "unavailable"],
    [409, { data: { error: "something_else" } }, "unavailable"],
  ];
  for (const [status, body, kind] of cases) {
    const { fetch } = door(() => ({ status, body }));
    const client = new WhatsAppPairing({
      consoleOrigin: "https://c.test",
      teamId: "t",
      accessToken: "x",
      fetch,
    });
    await assert.rejects(
      client.pair(),
      (error) => error instanceof PairingRefused && error.kind === kind,
      String(status),
    );
  }
  const { fetch } = door(() => {
    throw new TypeError("fetch failed");
  });
  const client = new WhatsAppPairing({
    consoleOrigin: "https://c.test",
    teamId: "t",
    accessToken: "x",
    fetch,
  });
  await assert.rejects(client.pair(), (error) => error.kind === "unavailable");
});

// --- the tool -------------------------------------------------------------------------

const API_BASE = "https://api.example.test/v1";
let connection;
let proxy;
let realFetch;

beforeEach(() => {
  connection = {
    workspace_id: "team-1",
    state: "not_connected",
    connected: false,
    can_pair_by_qr: true,
  };
  const now = Date.now();
  proxy = {
    status: { status: "idle" },
    pair: pairing({
      qr_updated_at_unix: now - 10_000,
      metadata: {
        pairingStartedAtUnix: now - 10_000,
        pairingQrExpiresAtUnix: now + 50_000,
      },
    }),
  };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const { pathname, search } = new URL(String(url));
    let body = {};
    let status = 200;
    if (pathname.endsWith("/whatsapp/connection")) body = connection;
    else if (pathname.includes("/api/channel-runtime/")) {
      const answer = init.method === "POST" ? proxy.pair : proxy.status;
      if (answer.status && answer.status >= 400) {
        status = answer.status;
        body = answer.body;
      } else body = answer;
      proxy.calls = [
        ...(proxy.calls ?? []),
        `${init.method} ${pathname}${search}`,
      ];
    }
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

async function connect(withPairing = true, grant = undefined) {
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: { apiKey: "sk-0123456789abcdef0123", apiBaseUrl: API_BASE },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal: "grant:g1",
    scopes: ["whatsapp:read", "whatsapp:connect"],
    ...(grant ? { grant } : {}),
    ...(withPairing
      ? {
          pairing: {
            consoleOrigin: "https://whatsapp.calypso.so",
            teamId: "team-1",
            accessToken: "eyJ.access.token",
          },
        }
      : {}),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "pairing-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

const call = (client) =>
  client.callTool({ name: "whatsapp-connect-line", arguments: {} });
const textOf = (result) =>
  JSON.parse(result.content.find((block) => block.type === "text").text);

test("the code's link names the assistant the person came from", async () => {
  const client = await connect(true, {
    gid: "g1",
    team: "team-1",
    clientName: "ChatGPT",
  });
  const answer = textOf(await call(client));
  assert.equal(answer.pairing_link, `${links.pairing}&from=ChatGPT`);
  await client.close();
});

/** No answer without a code may carry the code's text, or the hint about it. */
const assertNoCode = (answer, where) => {
  assert.equal("qr_code" in answer, false, where);
  assert.equal("to_show" in answer, false, where);
  assert.ok(!JSON.stringify(answer).includes("secret-pairing-text"), where);
};

test("a first code comes back as a picture first, then the words, the seconds and the link", async () => {
  const client = await connect();
  const result = await call(client);
  assert.notEqual(result.isError, true, result.content[0].text);
  assert.deepEqual(
    result.content.map((block) => block.type),
    ["image", "text"],
  );
  assert.equal(result.content[0].mimeType, "image/png");
  const png = Buffer.from(result.content[0].data, "base64");
  const decoded = PNG.sync.read(png);
  assert.equal(
    jsQR(new Uint8ClampedArray(decoded.data), decoded.width, decoded.height)
      ?.data,
    QR,
  );
  const answer = textOf(result);
  assert.equal(answer.state, "pairing");
  assert.equal(answer.attempt, 1);
  assert.ok(
    answer.qr_valid_for_seconds >= 40 && answer.qr_valid_for_seconds <= 45,
    String(answer.qr_valid_for_seconds),
  );
  assert.equal(answer.pairing_link, links.pairing);
  assert.match(
    answer.next_step,
    /Scan this with the phone that has your WhatsApp/,
  );
  // The code's own text comes too, the same text the picture reads back to,
  // for the agent whose host does not show the picture and draws the code.
  assert.equal(answer.qr_code, QR);
  assert.equal(answer.to_show, TO_SHOW);
  assert.deepEqual(Object.keys(answer), [
    "state",
    "attempt",
    "qr_valid_for_seconds",
    "qr_expires_at",
    "qr_code",
    "to_show",
    "pairing_link",
    "next_step",
  ]);
  // The text is in the answer once, and in no other field of it.
  const { qr_code: _code, ...rest } = answer;
  assert.ok(!JSON.stringify(rest).includes("secret-pairing-text"));
  // Status first, then a pairing started: no fresh socket for a line never paired.
  assert.deepEqual(proxy.calls, [
    "GET /api/channel-runtime/v1/channels/whatsapp_qr/sessions/team-1",
    "POST /api/channel-runtime/v1/channels/whatsapp_qr/sessions/team-1/pair",
  ]);
  await client.close();
});

test("a code still good is shown as it is, with no second request to the runtime", async () => {
  proxy.status = pairing();
  const client = await connect();
  const answer = textOf(await call(client));
  assert.equal(answer.state, "pairing");
  assert.equal(answer.qr_code, QR);
  assert.equal(answer.to_show, TO_SHOW);
  assert.deepEqual(proxy.calls, [
    "GET /api/channel-runtime/v1/channels/whatsapp_qr/sessions/team-1",
  ]);
  await client.close();
});

test("a pairing the runtime gave up on is started over, and says so", async () => {
  proxy.status = {
    status: "pairing",
    last_error: "QR refs attempts ended",
    qr: QR,
  };
  const client = await connect();
  const answer = textOf(await call(client));
  assert.match(answer.next_step, /started a new pairing/);
  assert.ok(proxy.calls[1].endsWith("/pair?forceNew=true"));
  await client.close();
});

test("after six codes the picture stops and the link carries the pairing", async () => {
  proxy.status = pairing({
    qr_updated_at_unix: NOW,
    metadata: {
      pairingStartedAtUnix: NOW - 6 * 60_000 - 1,
      pairingQrExpiresAtUnix: Date.now() + 50_000,
    },
  });
  const client = await connect();
  const result = await call(client);
  assert.deepEqual(
    result.content.map((block) => block.type),
    ["text"],
  );
  const answer = textOf(result);
  assert.equal(answer.attempt, 7);
  assert.match(answer.next_step, /6 codes without a scan/);
  assertNoCode(answer, "too many codes");
  await client.close();
});

test("a connected line, before or after the scan, gets no picture and the right words", async () => {
  connection = {
    ...connection,
    state: "connected",
    connected: true,
    can_pair_by_qr: false,
  };
  let client = await connect();
  let answer = textOf(await call(client));
  assert.equal(answer.state, "connected");
  assert.match(answer.next_step, /already connected/);
  assertNoCode(answer, "already connected");
  assert.equal(proxy.calls, undefined);
  await client.close();

  connection = {
    workspace_id: "team-1",
    state: "connecting",
    connected: false,
    can_pair_by_qr: true,
  };
  proxy.status = { status: "connected", connected: true, linked: true };
  client = await connect();
  answer = textOf(await call(client));
  assert.equal(answer.state, "connected");
  assert.match(answer.next_step, /Your WhatsApp is connected/);
  assertNoCode(answer, "connected after the scan");
  await client.close();
});

test("a workspace on the WhatsApp Business connection gets no code and is sent to the console", async () => {
  connection = { ...connection, state: "setup_pending", can_pair_by_qr: false };
  const client = await connect();
  const answer = textOf(await call(client));
  assert.match(answer.next_step, /WhatsApp Business connection/);
  assertNoCode(answer, "WhatsApp Business connection");
  assert.equal(proxy.calls, undefined);
  await client.close();
});

test("the console's refusals are said in words, with the way forward", async () => {
  const cases = [
    [
      409,
      { data: { error: "free_line_capacity_full" } },
      /Free WhatsApp lines are full/,
      "full",
    ],
    [
      402,
      { data: { error: "whatsapp_subscription_required" } },
      /no active plan/,
      "unentitled",
    ],
    [401, {}, /before pairing from the chat existed/, "unauthorized"],
    [503, {}, /did not answer/, "unavailable"],
  ];
  for (const [status, body, words, reason] of cases) {
    proxy = { status: { status: "idle" }, pair: { status, body } };
    const client = await connect();
    const result = await call(client);
    assert.notEqual(result.isError, true);
    const answer = textOf(result);
    assert.equal(answer.reason, reason);
    assert.match(answer.next_step, words);
    assert.equal(answer.pairing_link, links.pairing);
    assertNoCode(answer, reason);
    await client.close();
  }
});

test("a project-key caller is sent to the page: there is no person's token to pair with", async () => {
  const client = await connect(false);
  const answer = textOf(await call(client));
  assert.match(answer.next_step, /signed in with a project key/);
  assertNoCode(answer, "project key");
  assert.equal(proxy.calls, undefined);
  await client.close();
});

test("a phone still connecting gets no code and no text of one", async () => {
  proxy.status = { status: "connecting" };
  proxy.pair = { status: "connecting" };
  const client = await connect();
  const result = await call(client);
  assert.deepEqual(
    result.content.map((block) => block.type),
    ["text"],
  );
  const answer = textOf(result);
  assert.equal(answer.state, "connecting");
  assertNoCode(answer, "connecting");
  await client.close();
});

test("the hint about the code's text is for drawing it, and asks for nothing typed", () => {
  // It names the two fields it is about, and nothing the answer does not carry.
  assert.deepEqual(TO_SHOW.match(/`[a-z_]+`/g), [
    "`qr_code`",
    "`qr_code`",
    "`qr_expires_at`",
  ]);
  assert.match(TO_SHOW, /^If the image is not shown to the user, draw/);
  assert.match(TO_SHOW, /Never write `qr_code` out as text/);
  // Said to the agent: it names no tool, so it starts no call by itself.
  assert.doesNotMatch(TO_SHOW, /whatsapp-/);
  assert.doesNotMatch(TO_SHOW, /password|phone number|type|paste/i);
});

test("the tool's own words say the code comes as a picture and as text to draw, never to print", () => {
  const tool = WHATSAPP_AGENT.tools.find(
    (each) => each.name === "whatsapp-connect-line",
  );
  assert.match(tool.description, /as an image and as `qr_code`/);
  assert.match(tool.description, /Never write `qr_code` out as text/);
});
