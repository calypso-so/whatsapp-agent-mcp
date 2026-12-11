import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { TO_CONNECT } from "../dist/connectionStep.js";
import { retryHint, TO_RETRY } from "../dist/pairing/PairingStep.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// What the answer tells the calling agent, beside what it tells the person:
// which tool connects the line, and which one tries again after a refusal.

const API_BASE = "https://api.example.test/v1";
const BOTH = ["whatsapp:read", "whatsapp:connect"];
const DOOR = {
  consoleOrigin: "https://whatsapp.calypso.so",
  teamId: "team-1",
  accessToken: "eyJ.access.token",
};

let connection;
let pair;
let realFetch;

const line = (state, facts = {}) => ({
  workspace_id: "team-1",
  state,
  connected: false,
  line: "personal_qr",
  receiving_new_conversations: false,
  can_pair_by_qr: false,
  last_connected_at: null,
  last_disconnected_at: null,
  as_of: null,
  ...facts,
});

beforeEach(() => {
  connection = line("not_connected", { line: null, can_pair_by_qr: true });
  pair = { status: 409, body: { data: { error: "free_line_capacity_full" } } };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const { pathname } = new URL(String(url));
    let body = {};
    let status = 200;
    if (pathname.endsWith("/whatsapp/connection")) body = connection;
    else if (pathname.includes("/api/channel-runtime/")) {
      if (init.method === "POST") ({ status, body } = pair);
      else body = { status: "idle" };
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

async function connect({ scopes = BOTH, door = true } = {}) {
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: { apiKey: "sk-0123456789abcdef0123", apiBaseUrl: API_BASE },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal: "grant:g1",
    ...(scopes ? { scopes } : {}),
    ...(door ? { pairing: DOOR } : {}),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "hints-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

const answerOf = async (client, name) => {
  const result = await client.callTool({ name, arguments: {} });
  assert.notEqual(result.isError, true, result.content[0].text);
  return JSON.parse(result.content.find((block) => block.type === "text").text);
};
const status = (client) => answerOf(client, "whatsapp-connection-status");
const connectLine = (client) => answerOf(client, "whatsapp-connect-line");

test("a caller who can pair is told which tool connects the line, apart from the words for the person", async () => {
  const client = await connect();
  const answer = await status(client);
  assert.equal(answer.to_connect, TO_CONNECT);
  // After everything that was there before, so the earlier fields keep their places.
  assert.deepEqual(Object.keys(answer).slice(-3), [
    "pairing_link",
    "next_step",
    "to_connect",
  ]);
  // `next_step` is read out as written: it never names a tool.
  assert.doesNotMatch(answer.next_step, /whatsapp-/);
  assert.match(answer.next_step, /none will be until a code is scanned/);
  await client.close();
});

test("the hint is there exactly when a scan is the fix and the line is not connected", async () => {
  const client = await connect();
  const cases = [
    [line("not_connected", { line: null, can_pair_by_qr: true }), true],
    [line("disconnected", { can_pair_by_qr: true }), true],
    [line("connecting", { can_pair_by_qr: true }), true],
    [line("connected", { connected: true }), false],
    [line("connected", { connected: true, can_pair_by_qr: true }), false],
    [line("paused", { connected: true }), false],
    [line("reconnecting"), false],
    [line("setup_pending", { line: "business_app" }), false],
    // A workspace on the WhatsApp Business connection: no code, so no hint.
    [line("not_connected", { line: null }), false],
    [line("disconnected"), false],
  ];
  for (const [body, expected] of cases) {
    connection = body;
    const answer = await status(client);
    assert.equal("to_connect" in answer, expected, JSON.stringify(body));
  }
  await client.close();
});

test("a dropped line says it stays dropped until a code is scanned", async () => {
  connection = line("disconnected", { can_pair_by_qr: true });
  const client = await connect();
  const answer = await status(client);
  assert.match(
    answer.next_step,
    /It stays disconnected until a code is scanned\./,
  );
  assert.equal(answer.to_connect, TO_CONNECT);
  await client.close();
});

test("a caller who is not offered the connect tool is never pointed at it", async () => {
  // A connection made before pairing from the chat existed: read scope only.
  const older = await connect({ scopes: ["whatsapp:read"] });
  const { tools } = await older.listTools();
  assert.equal(
    tools.some((tool) => tool.name === "whatsapp-connect-line"),
    false,
  );
  assert.equal("to_connect" in (await status(older)), false);
  await older.close();

  // A project key: the tool is listed, and it can only send the person to the page.
  const key = await connect({ scopes: undefined, door: false });
  assert.equal("to_connect" in (await status(key)), false);
  await key.close();
});

test("a refusal for full free lines tells the agent how to try again, and the person not to wait on a check", async () => {
  const client = await connect();
  const answer = await connectLine(client);
  assert.equal(answer.reason, "full");
  assert.equal(answer.to_retry, TO_RETRY);
  assert.deepEqual(Object.keys(answer).slice(-2), ["next_step", "to_retry"]);
  assert.match(
    answer.next_step,
    /To try again, ask me to connect WhatsApp again later: checking the connection does not show when a line frees up\./,
  );
  assert.doesNotMatch(answer.next_step, /Connect later/);
  assert.doesNotMatch(answer.next_step, /whatsapp-/);
  await client.close();
});

test("no other answer of the connect tool carries the retry hint", async () => {
  const others = [
    {
      status: 402,
      body: { data: { error: "whatsapp_subscription_required" } },
    },
    { status: 401, body: {} },
    { status: 403, body: {} },
    { status: 503, body: {} },
  ];
  for (const refusal of others) {
    pair = refusal;
    const client = await connect();
    const answer = await connectLine(client);
    assert.equal("to_retry" in answer, false, String(refusal.status));
    await client.close();
  }
  // Connected already, and a project key sent to the page.
  connection = line("connected", { connected: true });
  const connected = await connect();
  assert.equal("to_retry" in (await connectLine(connected)), false);
  await connected.close();
  connection = line("not_connected", { line: null, can_pair_by_qr: true });
  const key = await connect({ scopes: undefined, door: false });
  assert.equal("to_retry" in (await connectLine(key)), false);
  await key.close();
});

test("the retry hint is for the one refusal that passes by itself", () => {
  assert.equal(retryHint({ kind: "refused", reason: "full" }), TO_RETRY);
  for (const reason of [
    "unentitled",
    "forbidden",
    "unauthorized",
    "unavailable",
  ])
    assert.equal(retryHint({ kind: "refused", reason }), undefined, reason);
  for (const kind of ["connected", "connecting", "too_many", "no_token"])
    assert.equal(retryHint({ kind }), undefined, kind);
});

test("both hints name only tools this server offers, and ask for nothing typed", () => {
  const offered = new Set(WHATSAPP_AGENT.tools.map((tool) => tool.name));
  for (const hint of [TO_CONNECT, TO_RETRY]) {
    const named = hint.match(/whatsapp-[a-z-]+/g) ?? [];
    assert.ok(named.length > 0, hint);
    for (const name of named) assert.ok(offered.has(name), name);
    assert.doesNotMatch(hint, /password|phone number|type|paste/i);
  }
  // The connect hint waits for the person: a run with nobody there has no one to scan.
  assert.match(TO_CONNECT, /when the user is present and wants to connect/);
  assert.match(TO_RETRY, /when the user asks/);
});
