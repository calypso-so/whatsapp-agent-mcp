import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ToolCallLine } from "../dist/notices/ToolCallLine.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// The server's own log: one JSON line per tool call, for every tool. It says
// which tool ran and how the call ended, and never the code, the pairing
// link, a token, an email, a person's name or a phone number.

const API_BASE = "https://api.example.test/v1";
const API_KEY = "sk-0123456789abcdef0123";
const TOKEN = "eyJ.access.token";
const QR = "2@abcDEF123,xyz789,secret-pairing-text";
const GRANT = {
  gid: "grant-9Zk",
  team: "team-1",
  cid: "client-xyz",
  sub: "user-7Qx",
  personName: "Ana Morales",
  personEmail: "ana@example.test",
  teamName: "Morales Dental",
  clientName: "ChatGPT",
};

const code = (now, overrides = {}) => ({
  status: "pairing",
  connected: false,
  linked: false,
  qr: QR,
  qr_updated_at_unix: now - 10_000,
  metadata: {
    pairingStartedAtUnix: now - 10_000,
    pairingQrExpiresAtUnix: now + 50_000,
  },
  ...overrides,
});
const refusal = (status, error) => ({
  status,
  body: error ? { data: { error } } : {},
});

let connection;
let proxy;
let api;
let realFetch;

beforeEach(() => {
  connection = {
    workspace_id: "team-1",
    state: "not_connected",
    connected: false,
    can_pair_by_qr: true,
  };
  proxy = { status: { status: "idle" }, pair: code(Date.now()) };
  api = { status: 200 };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const { pathname } = new URL(String(url));
    let body = {};
    let status = api.status;
    if (pathname.includes("/api/channel-runtime/")) {
      if (proxy.down) throw new TypeError("fetch failed");
      const answer = init.method === "POST" ? proxy.pair : proxy.status;
      status = typeof answer.status === "number" ? answer.status : 200;
      body = typeof answer.status === "number" ? answer.body : answer;
    } else if (pathname.endsWith("/whatsapp/connection")) body = connection;
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Calls tools through a real server and returns what was written, as text and as parsed lines. */
async function linesFor(
  tools,
  { withPairing = true, grant = GRANT, write, notices } = {},
) {
  const written = [];
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: { apiKey: API_KEY, apiBaseUrl: API_BASE },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal: grant ? `grant:${grant.gid}` : "key:sk-…0123",
    scopes: ["whatsapp:read", "whatsapp:connect"],
    ...(grant ? { grant } : {}),
    // No Slack channel unless a test asks for one: the line does not need it.
    ...(notices ? { notices } : {}),
    toolLine: new ToolCallLine(write ?? ((line) => written.push(line))),
    ...(withPairing
      ? {
          pairing: {
            consoleOrigin: "https://whatsapp.calypso.so",
            teamId: "team-1",
            accessToken: TOKEN,
          },
        }
      : {}),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "tool-call-line-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  await client.listTools();
  const results = [];
  for (const name of [tools].flat()) {
    results.push(await client.callTool({ name, arguments: {} }));
  }
  await client.close();
  await server.close();
  return { written, lines: written.map((line) => JSON.parse(line)), results };
}

const connectLine = async (options) => {
  const { lines, written, results } = await linesFor(
    "whatsapp-connect-line",
    options,
  );
  assert.equal(lines.length, 1, "one line per call");
  return { line: lines[0], text: written[0], result: results[0] };
};

const whoAndHowLong = (line, tool) => {
  assert.equal(line.evt, "tool");
  assert.equal(line.tool, tool);
  assert.equal(line.team, "team-1");
  assert.equal(line.client, "ChatGPT");
  assert.ok(Number.isInteger(line.ms) && line.ms >= 0, `ms: ${line.ms}`);
};

test("a pairing code shown leaves one line with its attempt and its seconds", async () => {
  const { line, text } = await connectLine();
  whoAndHowLong(line, "whatsapp-connect-line");
  assert.equal(line.outcome, "code_shown");
  assert.equal(line.attempt, 1);
  assert.ok(line.seconds > 0 && line.seconds <= 60, `seconds: ${line.seconds}`);
  assert.deepEqual(Object.keys(line), [
    "evt",
    "tool",
    "team",
    "client",
    "ms",
    "outcome",
    "attempt",
    "seconds",
  ]);
  // One line, and nothing a log reader has to join.
  assert.ok(!text.includes("\n"));
});

test("a refusal says its reason and the console's status", async () => {
  const cases = [
    [refusal(409, "free_line_capacity_full"), "full", 409],
    [refusal(402, "whatsapp_subscription_required"), "unentitled", 402],
    [refusal(403), "forbidden", 403],
    [refusal(401), "unauthorized", 401],
    [refusal(502), "unavailable", 502],
  ];
  for (const [answer, reason, http] of cases) {
    proxy.pair = answer;
    const { line, result } = await connectLine();
    whoAndHowLong(line, "whatsapp-connect-line");
    assert.equal(line.outcome, "refused");
    assert.equal(line.reason, reason);
    assert.equal(line.http, http);
    assert.deepEqual(Object.keys(line).slice(5), ["outcome", "reason", "http"]);
    // To the person it is an ordinary answer; the line still says refused.
    assert.notEqual(result.isError, true);
  }
});

test("a console that does not answer is a refusal with no status", async () => {
  proxy.down = true;
  const { line } = await connectLine();
  assert.equal(line.outcome, "refused");
  assert.equal(line.reason, "unavailable");
  assert.ok(!("http" in line));
});

test("an already connected line says so, with nothing else", async () => {
  connection.connected = true;
  const { line } = await connectLine();
  whoAndHowLong(line, "whatsapp-connect-line");
  assert.equal(line.outcome, "already_connected");
  assert.deepEqual(Object.keys(line), [
    "evt",
    "tool",
    "team",
    "client",
    "ms",
    "outcome",
  ]);
});

test("every other place a pairing call can end has its own word", async () => {
  connection.can_pair_by_qr = false;
  assert.equal((await connectLine()).line.outcome, "use_channels");

  connection.can_pair_by_qr = true;
  assert.equal(
    (await connectLine({ withPairing: false })).line.outcome,
    "no_token",
  );

  proxy.status = { status: "connected", connected: true };
  assert.equal((await connectLine()).line.outcome, "connected");

  proxy.status = { status: "idle" };
  proxy.pair = { status: "connecting" };
  assert.equal((await connectLine()).line.outcome, "connecting");

  const now = Date.now();
  proxy.pair = code(now, {
    qr_updated_at_unix: now,
    metadata: {
      pairingStartedAtUnix: now - 6 * 60_000 - 1,
      pairingQrExpiresAtUnix: now + 60_000,
    },
  });
  const { line } = await connectLine();
  assert.equal(line.outcome, "too_many");
  assert.equal(line.attempt, 7);
  assert.ok(!("seconds" in line));
});

test("the connection check says connected or not_connected", async () => {
  connection.state = "connected";
  connection.connected = true;
  let { lines } = await linesFor("whatsapp-connection-status");
  whoAndHowLong(lines[0], "whatsapp-connection-status");
  assert.equal(lines[0].outcome, "connected");

  connection.state = "disconnected";
  connection.connected = false;
  ({ lines } = await linesFor("whatsapp-connection-status"));
  assert.equal(lines[0].outcome, "not_connected");
  assert.deepEqual(Object.keys(lines[0]).slice(5), ["outcome"]);
});

test("a tool that is not about pairing says ok, and a failed call says error", async () => {
  let { lines, results } = await linesFor("whatsapp-list-boards");
  assert.equal(lines.length, 1);
  whoAndHowLong(lines[0], "whatsapp-list-boards");
  assert.notEqual(results[0].isError, true);
  assert.equal(lines[0].outcome, "ok");
  assert.deepEqual(Object.keys(lines[0]), [
    "evt",
    "tool",
    "team",
    "client",
    "ms",
    "outcome",
  ]);

  api.status = 500;
  ({ lines, results } = await linesFor([
    "whatsapp-list-boards",
    "whatsapp-connect-line",
  ]));
  // A pairing call that failed before it found anything is an error too.
  for (const [index, tool] of [
    "whatsapp-list-boards",
    "whatsapp-connect-line",
  ].entries()) {
    assert.equal(results[index].isError, true);
    whoAndHowLong(lines[index], tool);
    assert.equal(lines[index].outcome, "error");
    assert.deepEqual(Object.keys(lines[index]).slice(5), ["outcome"]);
  }
});

test("each call leaves exactly one line, and listing the tools leaves none", async () => {
  const { lines } = await linesFor([
    "whatsapp-overview",
    "whatsapp-connection-status",
    "whatsapp-connect-line",
  ]);
  assert.deepEqual(
    lines.map((line) => line.tool),
    [
      "whatsapp-overview",
      "whatsapp-connection-status",
      "whatsapp-connect-line",
    ],
  );
});

test("a project key has no team and no client to name", async () => {
  const { lines } = await linesFor("whatsapp-list-boards", {
    grant: null,
    withPairing: false,
  });
  assert.equal(lines[0].team, null);
  assert.equal(lines[0].client, null);
  assert.equal(lines[0].outcome, "ok");
});

test("the line never carries the code, the link, a token or who the person is", async () => {
  const { text, result } = await connectLine();
  // The answer to the person does carry the code and the link.
  const answer = JSON.stringify(result);
  assert.ok(answer.includes(QR));
  assert.ok(answer.includes("/pair"));
  for (const secret of [
    QR,
    "secret-pairing-text",
    "/pair",
    "http",
    TOKEN,
    API_KEY,
    GRANT.personName,
    "Morales",
    GRANT.personEmail,
    "@",
    GRANT.sub,
    GRANT.gid,
  ]) {
    assert.ok(!text.includes(secret), `the line carries ${secret}: ${text}`);
  }

  // Nor when the code was refused, or the line is checked and not connected.
  proxy.pair = refusal(409, "free_line_capacity_full");
  connection.state = "+54 9 11 5555-1234";
  const { written } = await linesFor([
    "whatsapp-connect-line",
    "whatsapp-connection-status",
  ]);
  for (const line of written) {
    for (const secret of [QR, "/pair", TOKEN, API_KEY, "Morales", "5555"]) {
      assert.ok(!line.includes(secret), `the line carries ${secret}: ${line}`);
    }
  }
});

test("a client name that holds an email or a phone number is masked and kept short", () => {
  const written = [];
  const line = new ToolCallLine((text) => written.push(text));
  const call = {
    tool: "whatsapp-overview",
    team: "team-1",
    durationMs: 12.6,
    outcome: "ok",
  };
  line.record(
    { ...call, client: "  Ana's bot ana@example.test +54 9 11 5555-1234 " },
    null,
  );
  line.record({ ...call, client: "x".repeat(200) }, null);
  line.record({ ...call, client: "   " }, null);
  const [masked, long, blank] = written.map((text) => JSON.parse(text));
  assert.equal(masked.client, "Ana's bot ••• •••34");
  assert.ok(!written[0].includes("@") && !written[0].includes("5555"));
  assert.equal(long.client.length, 60);
  assert.equal(blank.client, null);
  assert.equal(masked.ms, 13);
});

test("only named fields are written, whatever an outcome carries", () => {
  const written = [];
  const line = new ToolCallLine((text) => written.push(text));
  line.record(
    { tool: "whatsapp-connect-line", durationMs: 1, outcome: "ok" },
    {
      kind: "code",
      attempt: 2,
      seconds: 41,
      code: "renewed",
      lineBefore: "pairing",
      qr: QR,
      pairing_link: "https://whatsapp.calypso.so/pair?team=team-1",
    },
  );
  assert.deepEqual(JSON.parse(written[0]), {
    evt: "tool",
    tool: "whatsapp-connect-line",
    team: null,
    client: null,
    ms: 1,
    outcome: "code_shown",
    attempt: 2,
    seconds: 41,
  });
});

test("a writer that throws does not break the call, and the Slack notice is still told", async () => {
  const told = [];
  let tried = 0;
  const { results } = await linesFor("whatsapp-connect-line", {
    write: () => {
      tried += 1;
      throw new Error("stdout is closed");
    },
    notices: { toolCalled: (call) => told.push(call) },
  });
  const [result] = results;
  assert.equal(tried, 1, "the line was attempted");
  assert.notEqual(result.isError, true);
  const answer = JSON.parse(
    result.content.find((block) => block.type === "text").text,
  );
  assert.equal(answer.state, "pairing");
  assert.equal(told.length, 1);
  assert.equal(told[0].tool, "whatsapp-connect-line");

  // A line that cannot be built at all is dropped the same way.
  const line = new ToolCallLine(() => {});
  assert.doesNotThrow(() => line.record(undefined, null));
});

test("with no writer given, the line goes to stdout", () => {
  const realLog = console.log;
  const logged = [];
  console.log = (...parts) => logged.push(parts);
  try {
    new ToolCallLine().record(
      { tool: "whatsapp-overview", team: "t", durationMs: 3, outcome: "ok" },
      null,
    );
  } finally {
    console.log = realLog;
  }
  assert.deepEqual(logged, [
    [
      '{"evt":"tool","tool":"whatsapp-overview","team":"t","client":null,"ms":3,"outcome":"ok"}',
    ],
  ]);
});
