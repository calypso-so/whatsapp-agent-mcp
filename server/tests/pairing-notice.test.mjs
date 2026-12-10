import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { SlackUsageNotices } from "@calypsohq/elephant-mcp-server/kit";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { OUTCOME, ToolOutcomes } from "../dist/notices/PairingOutcome.js";
import { summarizeWhatsAppArgs } from "../dist/notices/WhatsAppUsageSummary.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// The operator channel's post for the two connection tools: it says what the
// call found at each place the call can end, and never the code, the link or
// a phone number.

const API_BASE = "https://api.example.test/v1";
const QR = "2@abcDEF123,xyz789,secret-pairing-text";
const GRANT = { gid: "g1", team: "team-1", cid: "client-xyz", sub: "u1" };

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
let realFetch;

beforeEach(() => {
  connection = {
    workspace_id: "team-1",
    state: "not_connected",
    connected: false,
    can_pair_by_qr: true,
  };
  proxy = { status: { status: "idle" }, pair: code(Date.now()), calls: [] };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const { pathname } = new URL(String(url));
    let body = {};
    let status = 200;
    if (pathname.endsWith("/whatsapp/connection")) body = connection;
    else if (pathname.includes("/api/channel-runtime/")) {
      proxy.calls.push(init.method);
      if (proxy.down) throw new TypeError("fetch failed");
      const answer = init.method === "POST" ? proxy.pair : proxy.status;
      if (typeof answer.status === "number") {
        status = answer.status;
        body = answer.body;
      } else body = answer;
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

/** Calls one tool through a real server and returns the Slack post it caused, with the call as reported. */
async function postFor(tool, { withPairing = true } = {}) {
  const posts = [];
  const calls = [];
  const slack = new SlackUsageNotices(
    "https://hooks.slack.test/T/B/x",
    {
      version: "0.5.0",
      publicBaseUrl: "https://whatsapp-mcp.calypso.so",
      product: { label: "WhatsApp Agent", emoji: "💬" },
    },
    {
      post: async (_url, message) => posts.push(message),
      summarize: summarizeWhatsAppArgs,
    },
  );
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: { apiKey: "sk-0123456789abcdef0123", apiBaseUrl: API_BASE },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal: "grant:g1",
    scopes: ["whatsapp:read", "whatsapp:connect"],
    grant: GRANT,
    notices: {
      toolCalled: (call) => {
        calls.push(call);
        slack.toolCalled(call);
      },
    },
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
  const client = new Client({ name: "pairing-notice-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const result = await client.callTool({ name: tool, arguments: {} });
  await new Promise((resolve) => setTimeout(resolve, 10));
  await client.close();
  await server.close();
  assert.equal(posts.length, 1, "one post per call");
  return { message: posts[0], call: calls[0], result };
}

const fieldsOf = (message) =>
  Object.fromEntries(
    message.blocks
      .filter((block) => block.type === "section")
      .flatMap((block) => block.fields)
      .map((field) => {
        const [label, ...rest] = field.text.split("\n");
        return [label.replaceAll("*", ""), rest.join("\n")];
      }),
  );

const connectLine = (options) => postFor("whatsapp-connect-line", options);

test("a call that ends before the runtime is asked says why there is no code", async () => {
  connection.connected = true;
  let fields = fieldsOf((await connectLine()).message);
  assert.equal(fields.Pairing, "Already connected");
  assert.equal(fields["Line before"], undefined);

  connection.connected = false;
  connection.can_pair_by_qr = false;
  fields = fieldsOf((await connectLine()).message);
  assert.equal(fields.Pairing, "No code · WhatsApp Business connection");

  connection.can_pair_by_qr = true;
  fields = fieldsOf((await connectLine({ withPairing: false })).message);
  assert.equal(fields.Pairing, "No code · signed in with a project key");
  assert.deepEqual(proxy.calls, [], "the runtime was never asked");
});

test("a first code says its attempt, its seconds and the line's state before", async () => {
  const { message } = await connectLine();
  const fields = fieldsOf(message);
  assert.match(
    fields.Pairing,
    /^Code shown · attempt 1 of 6 · \d+ s left · first$/,
  );
  assert.equal(fields["Line before"], "idle");
  // The call itself succeeded, and still says so.
  assert.match(fields.Outcome, /^ok · /);
  // What happened comes before how long it took.
  const labels = Object.keys(fields);
  assert.ok(labels.indexOf("Pairing") < labels.indexOf("Outcome"));
  assert.ok(labels.indexOf("Line before") < labels.indexOf("Outcome"));
});

test("a line the runtime holds no session for is said to be not started", async () => {
  proxy.status = {};
  const fields = fieldsOf((await connectLine()).message);
  assert.equal(fields["Line before"], "not started");
});

test("each kind of code is named: renewed, a new pairing, the same code again", async () => {
  const now = Date.now();
  proxy.pair = code(now, {
    qr_updated_at_unix: now - 5_000,
    metadata: {
      pairingStartedAtUnix: now - 70_000,
      pairingQrExpiresAtUnix: now + 55_000,
    },
  });
  let fields = fieldsOf((await connectLine()).message);
  assert.match(fields.Pairing, /^Code shown · attempt 2 of 6 · .* · renewed$/);

  proxy.status = { status: "logged_out" };
  proxy.pair = code(Date.now());
  fields = fieldsOf((await connectLine()).message);
  assert.match(fields.Pairing, / · new pairing$/);
  assert.equal(fields["Line before"], "logged_out");

  proxy.calls = [];
  proxy.status = code(Date.now());
  fields = fieldsOf((await connectLine()).message);
  assert.match(fields.Pairing, / · same code again$/);
  assert.equal(fields["Line before"], "pairing");
  assert.deepEqual(proxy.calls, ["GET"], "no second request to the runtime");
});

test("a scan that worked reads Connected, whenever the tool learns of it", async () => {
  proxy.status = { status: "connected", connected: true };
  let fields = fieldsOf((await connectLine()).message);
  assert.equal(fields.Pairing, "Connected");
  assert.equal(fields["Line before"], "connected");

  proxy.status = { status: "pairing" };
  proxy.pair = { status: "connected", connected: true };
  fields = fieldsOf((await connectLine()).message);
  assert.equal(fields.Pairing, "Connected");
  assert.equal(fields["Line before"], "pairing");
});

test("a phone still connecting and a sixth unscanned code are told apart from a code", async () => {
  proxy.pair = { status: "connecting" };
  let fields = fieldsOf((await connectLine()).message);
  assert.equal(fields.Pairing, "Phone is connecting");

  const now = Date.now();
  proxy.pair = code(now, {
    qr_updated_at_unix: now,
    metadata: {
      pairingStartedAtUnix: now - 6 * 60_000 - 1,
      pairingQrExpiresAtUnix: now + 60_000,
    },
  });
  fields = fieldsOf((await connectLine()).message);
  assert.equal(fields.Pairing, "⚠️ Stopped · 6 codes shown, none scanned");
});

test("a refusal is named with its reason and the console's status, in the post and in its preview", async () => {
  const cases = [
    [refusal(409, "free_line_capacity_full"), "free lines full (HTTP 409)"],
    [
      refusal(402, "whatsapp_subscription_required"),
      "no active plan (HTTP 402)",
    ],
    [refusal(403), "not allowed for this workspace (HTTP 403)"],
    [refusal(401), "sign-in predates pairing (HTTP 401)"],
    [refusal(502), "pairing service error (HTTP 502)"],
    [refusal(409, "something_else"), "pairing service error (HTTP 409)"],
  ];
  for (const [answer, said] of cases) {
    proxy.pair = answer;
    const { message, result } = await connectLine();
    const fields = fieldsOf(message);
    assert.equal(fields.Pairing, `⚠️ Refused · ${said}`);
    assert.equal(fields["Line before"], "idle");
    // To the person it is an ordinary answer, so the call is still "ok".
    assert.match(fields.Outcome, /^ok · /);
    assert.notEqual(result.isError, true);
    assert.ok(
      message.text.startsWith(
        `WhatsApp Agent used · whatsapp-connect-line · ⚠️ Refused · ${said}`,
      ),
      message.text,
    );
  }
});

test("a console that does not answer is said so, with no status to show", async () => {
  proxy.down = true;
  const fields = fieldsOf((await connectLine()).message);
  assert.equal(fields.Pairing, "⚠️ Refused · pairing service did not answer");
  assert.equal(fields["Line before"], undefined);
});

test("the post never carries the code, the pairing link or the person's token", async () => {
  const { message, call } = await connectLine();
  const whole = JSON.stringify(message);
  assert.ok(!whole.includes(QR));
  assert.ok(!whole.includes("secret-pairing-text"));
  assert.ok(!whole.includes("/pair"));
  assert.ok(!whole.includes("eyJ.access.token"));
  // Nor does the outcome show among the caller's inputs anywhere text is read.
  assert.equal(JSON.stringify(call.args), "{}");
  assert.deepEqual(Object.keys(call.args), []);
  assert.equal(call.args[OUTCOME].kind, "code");
});

test("the connection check says connected, or what would fix it", async () => {
  const status = () => postFor("whatsapp-connection-status");
  connection.state = "connected";
  connection.connected = true;
  let fields = fieldsOf((await status()).message);
  assert.equal(fields.Connection, "Connected");
  assert.equal(fields.Pairing, undefined);

  connection.state = "reconnect_required";
  connection.connected = false;
  fields = fieldsOf((await status()).message);
  assert.equal(
    fields.Connection,
    "Not connected · reconnect_required · scan needed",
  );

  connection.can_pair_by_qr = false;
  connection.state = "Not_Connected <b>";
  const { message } = await status();
  assert.equal(
    fieldsOf(message).Connection,
    "Not connected · not_connected b · managed in Channels",
  );
  assert.ok(
    message.text.startsWith(
      "WhatsApp Agent used · whatsapp-connection-status · Not connected",
    ),
  );
});

test("a tool that found nothing to say is reported exactly as before", async () => {
  const { message, call } = await postFor("whatsapp-list-boards");
  const fields = fieldsOf(message);
  assert.equal(fields.Pairing, undefined);
  assert.equal(fields.Connection, undefined);
  assert.equal(fields["Line before"], undefined);
  assert.deepEqual(Object.getOwnPropertySymbols(call.args), []);
});

test("outcomes are kept per call, and recording can never fail one", () => {
  const outcomes = new ToolOutcomes();
  const first = {};
  const second = {};
  outcomes.record(first, { kind: "connected" });
  outcomes.record(second, { kind: "no_token" });
  assert.equal(outcomes.attach(first)[OUTCOME].kind, "connected");
  assert.equal(outcomes.attach(second)[OUTCOME].kind, "no_token");
  // The caller's own object is never written to.
  assert.deepEqual(Object.getOwnPropertySymbols(first), []);
  // Nothing recorded: the same inputs come back, untouched.
  const untouched = { query: "Ana" };
  assert.equal(outcomes.attach(untouched), untouched);
  // Inputs that are not an object are passed over without a throw.
  for (const call of [undefined, null, "text", 7]) {
    assert.doesNotThrow(() => outcomes.record(call, { kind: "connected" }));
    assert.equal(outcomes.attach(call), call);
  }
});
