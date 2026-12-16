import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { PairingCard } from "../dist/card/PairingCard.js";
import { readPairingCardPayload } from "../dist/card/PairingCardPayload.js";
import { PairingCardRollout } from "../dist/card/PairingCardRollout.js";
import {
  BESIDE_THE_STATUS_CARD,
  TO_CONNECT,
  TO_CONNECT_BY_CARD,
} from "../dist/connectionStep.js";
import { ToolCallLine } from "../dist/notices/ToolCallLine.js";
import { summarizeWhatsAppArgs } from "../dist/notices/WhatsAppUsageSummary.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { WITH_THE_SETUP_CARD } from "../dist/tools/ConnectionStatusTool.js";
import { WITH_THE_CARD } from "../dist/tools/ConnectLineTool.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// The pairing card on the server: who is offered it, what the card is
// handed, the card's own read, and what the operator hears of it. The
// card's rules are in pairing-card-controller.test.mjs.

const QR = "2@abcDEF123,xyz789,secret-pairing-text";
const CARD_MIME = "text/html;profile=mcp-app";
const STATUS = "/api/channel-runtime/v1/channels/whatsapp_qr/sessions/team-1";
const rollout = PairingCardRollout.fromEnv({
  WHATSAPP_PAIRING_CARD_TEAMS: "team-1, team-9",
});

/** A code as a runtime that times and counts its codes reports it. */
const liveCode = (seq, ageMs, qr = QR) => {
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
const refusal = (status, error = "x") => ({
  httpError: {
    status,
    body: { statusMessage: `refused ${status}`, data: { error } },
  },
});

let connection;
let proxy;
let calls;
let realFetch;

beforeEach(() => {
  // The host these tests call as has been seen drawing the welcome.
  process.env.WHATSAPP_SETUP_CARD_HOSTS = "Claude, ChatGPT";
  connection = {
    workspace_id: "team-1",
    state: "not_connected",
    connected: false,
    can_pair_by_qr: true,
  };
  proxy = { status: { status: "idle" }, pair: liveCode(1, 1_000) };
  calls = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const { pathname, search } = new URL(String(url));
    calls.push(`${init?.method ?? "GET"} ${pathname}${search}`);
    if (pathname.endsWith("/whatsapp/connection")) {
      return Response.json(connection);
    }
    const answer = init.method === "POST" ? proxy.pair : proxy.status;
    if (answer === "throw") throw new TypeError("fetch failed");
    if (answer.httpError) {
      return new Response(JSON.stringify(answer.httpError.body), {
        status: answer.httpError.status,
        headers: { "content-type": "application/json" },
      });
    }
    return Response.json(answer);
  };
});

afterEach(() => {
  delete process.env.WHATSAPP_SETUP_CARD_HOSTS;
  globalThis.fetch = realFetch;
});

async function connect({
  team = "team-1",
  card = rollout,
  withPairing = true,
  heard,
  clientName = "ChatGPT",
} = {}) {
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: {
      apiKey: "sk-0123456789abcdef0123",
      apiBaseUrl: "https://api.example.test/v1",
    },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal: "grant:g1",
    scopes: ["whatsapp:read", "whatsapp:connect"],
    grant: { id: "g1", team, clientName },
    ...(withPairing
      ? {
          pairing: {
            consoleOrigin: "https://whatsapp.calypso.so",
            teamId: team,
            accessToken: "eyJ.access.token",
          },
        }
      : {}),
    ...(card ? { pairingCard: card } : {}),
    ...(heard
      ? {
          toolLine: new ToolCallLine((line) => {
            const { ms: _ms, ...rest } = JSON.parse(line);
            heard.lines.push(rest);
          }),
          notices: {
            toolCalled: (call) =>
              heard.posts.push(summarizeWhatsAppArgs(call.tool, call.args)),
          },
        }
      : {}),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "card-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

const listed = async (client) =>
  Object.fromEntries(
    (await client.listTools()).tools.map((tool) => [tool.name, tool]),
  );
const start = (client) =>
  client.callTool({ name: "whatsapp-connect-line", arguments: {} });
const watch = (client, was) =>
  client.callTool({
    name: "whatsapp-pairing-watch",
    arguments: was ? { was } : {},
  });
const textOf = (result) =>
  JSON.parse(result.content.find((block) => block.type === "text").text);
const runtimeCalls = () => calls.filter((call) => call.includes(STATUS));

// --- who is offered the card ----------------------------------------------------

test("with the switch unset nobody is offered the card: no card, no watch tool, no word of either", async () => {
  for (const card of [false, PairingCardRollout.fromEnv({})]) {
    const client = await connect({ card });
    const tools = await listed(client);
    assert.equal(Object.keys(tools).length, 11);
    assert.equal(tools["whatsapp-pairing-watch"], undefined);
    assert.equal(tools["whatsapp-connect-line"]._meta, undefined);
    assert.equal(
      tools["whatsapp-connect-line"].description.includes("pairing card"),
      false,
    );
    assert.equal(client.getServerCapabilities().resources, undefined);
    const result = await start(client);
    assert.equal(result._meta, undefined);
    await client.close();
  }
});

test("a workspace on the list is offered the connect tool with its card, and the card's own tool", async () => {
  const client = await connect();
  const tools = await listed(client);
  assert.equal(Object.keys(tools).length, 12);

  const connectTool = tools["whatsapp-connect-line"];
  const uri = connectTool._meta.ui.resourceUri;
  assert.match(uri, /^ui:\/\/whatsapp\/pairing-[0-9a-f]{12}\.html$/);
  assert.deepEqual(connectTool._meta, { ui: { resourceUri: uri } });
  assert.equal(connectTool.description.endsWith(WITH_THE_CARD), true);
  assert.equal(connectTool.annotations.readOnlyHint, false);

  // The card's tool: for the card alone, and it only reads.
  const watchTool = tools["whatsapp-pairing-watch"];
  assert.deepEqual(watchTool._meta, {
    ui: { resourceUri: uri, visibility: ["app"] },
  });
  assert.equal(watchTool.annotations.readOnlyHint, true);
  assert.equal(watchTool.annotations.destructiveHint, false);
  // It sits right after the tool it belongs to.
  const names = Object.keys(tools);
  assert.equal(
    names.indexOf("whatsapp-pairing-watch"),
    names.indexOf("whatsapp-connect-line") + 1,
  );

  const read = await client.readResource({ uri });
  const [page] = read.contents;
  assert.equal(page.mimeType, CARD_MIME);
  assert.deepEqual(page._meta.ui, {
    // The card reaches nothing by itself, and draws its own outline.
    csp: { connectDomains: [], resourceDomains: [] },
    domain: "https://whatsapp.calypso.so",
    prefersBorder: false,
  });
  assert.match(page.text, /^<!doctype html>/);
  await client.close();
});

test("a workspace off the list, and a caller without the connect scope, are offered neither", async () => {
  const other = await connect({ team: "team-2" });
  assert.equal(Object.keys(await listed(other)).length, 11);
  await other.close();

  const everyone = PairingCardRollout.fromEnv({
    WHATSAPP_PAIRING_CARD_TEAMS: "*",
  });
  assert.equal(everyone.enabledFor("anyone"), true);
  assert.equal(rollout.enabledFor("team-9"), true);
  assert.equal(rollout.enabledFor("team-2"), false);
  assert.equal(rollout.enabledFor(undefined), false);
  assert.equal(PairingCardRollout.off().enabledFor("team-1"), false);

  // The card comes with the connect tool or not at all.
  const readsOnly = [{ name: "whatsapp-overview" }];
  assert.deepEqual(rollout.toolsFor("team-1", readsOnly), readsOnly);
});

test("the page is built whole, and its address follows its contents", () => {
  const page = PairingCard.builtPage();
  assert.equal(page.includes("__CARD_"), false);
  // One file: no script, style or picture is fetched from anywhere.
  assert.equal(/<script[^>]+src=/i.test(page), false);
  assert.equal(/<link\b/i.test(page), false);
  assert.equal(/<img[^>]+src="(?!data:)[^"]/i.test(page), false);
  assert.ok(page.length < 400 * 1024, `${page.length} bytes`);

  const card = new PairingCard(page, {});
  assert.equal(card.uri, new PairingCard(page, {}).uri);
  assert.notEqual(card.uri, new PairingCard(`${page}<!-- changed -->`, {}).uri);
  assert.equal(card.html(), page);
  // A staging console gets links to itself.
  const staging = new PairingCard(page, {
    WHATSAPP_CONSOLE_URL: "https://staging.example.test",
  });
  assert.equal(staging.domain, "https://staging.example.test");
});

test("a server told to offer the card stops at once without its page; one not told to never looks for it", () => {
  const noPage = () => {
    throw new Error("no page");
  };
  assert.throws(
    () =>
      PairingCardRollout.fromEnv(
        { WHATSAPP_PAIRING_CARD_TEAMS: "team-1" },
        noPage,
      ),
    /no page/,
  );
  assert.doesNotThrow(() => PairingCardRollout.fromEnv({}, noPage));
});

// --- what the card is handed ----------------------------------------------------

test("a code goes to the model as before and to the card as a drawing with its number and its true expiry", async () => {
  proxy.status = liveCode(3, 2_000);
  const client = await connect();
  const result = await start(client);

  // The model's part is the one it had before the card.
  assert.deepEqual(
    result.content.map((block) => block.type),
    ["image", "text"],
  );
  const answer = textOf(result);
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

  const card = readPairingCardPayload(result);
  assert.equal(card.state, "pairing");
  assert.equal(card.code.seq, 3);
  assert.match(card.code.svg, /^<svg/);
  assert.equal(card.code.expiresAtMs, new Date(answer.qr_expires_at).getTime());
  assert.ok(Math.abs(card.serverNowMs - Date.now()) < 2_000);
  assert.equal(card.link, answer.pairing_link);
  // The drawing is the card's alone.
  assert.equal(JSON.stringify(result.content).includes("<svg"), false);
  await client.close();
});

test("every other moment reaches the card as a state, with the words and the way out when pairing is not possible", async () => {
  const stateOf = async (setup, options) => {
    setup();
    const client = await connect(options);
    const result = await start(client);
    await client.close();
    return { card: readPairingCardPayload(result), answer: textOf(result) };
  };

  const connected = await stateOf(() => {
    proxy.status = { status: "connected", connected: true };
  });
  assert.equal(connected.card.state, "connected");
  assert.equal(connected.card.code, undefined);

  const already = await stateOf(() => {
    connection = { ...connection, connected: true, state: "connected" };
  });
  assert.equal(already.card.state, "connected");

  const opening = await stateOf(() => {
    connection = { ...connection, connected: false, state: "not_connected" };
    proxy.status = { status: "connecting" };
    proxy.pair = { status: "connecting" };
  });
  assert.equal(opening.card.state, "connecting");

  const seventh = await stateOf(() => {
    proxy.status = liveCode(7, 1_000);
  });
  assert.equal(seventh.card.state, "stopped");

  const full = await stateOf(() => {
    proxy.status = { status: "idle" };
    proxy.pair = refusal(409, "free_line_capacity_full");
  });
  assert.equal(full.card.state, "cannot_pair");
  // The same sentence the model is given, and the page that fixes it.
  assert.equal(full.card.words, full.answer.next_step);
  assert.equal(
    full.card.fixLink,
    "https://whatsapp.calypso.so/project/billing/whatsapp",
  );

  const business = await stateOf(() => {
    connection = { ...connection, can_pair_by_qr: false };
  });
  assert.equal(business.card.state, "cannot_pair");
  assert.equal(business.card.fixLink, "https://whatsapp.calypso.so/channels");
  assert.match(business.card.words, /WhatsApp Business connection/);

  const key = await stateOf(
    () => {
      connection = { ...connection, can_pair_by_qr: true };
    },
    { withPairing: false },
  );
  assert.equal(key.card.state, "cannot_pair");
  assert.equal(key.card.fixLink, key.card.link);
});

// --- the card's own read --------------------------------------------------------

test("the card's read looks at the line and nothing else: one GET, never a pairing, never the API", async () => {
  proxy.status = liveCode(2, 3_000);
  const client = await connect();
  const result = await watch(client, "pairing");
  assert.deepEqual(calls, [`GET ${STATUS}`]);

  // What a model would read, were it ever shown: a state and no code.
  assert.deepEqual(result.content, [
    { type: "text", text: JSON.stringify({ state: "pairing" }, null, 2) },
  ]);
  assert.equal(JSON.stringify(result.content).includes(QR), false);
  const card = readPairingCardPayload(result);
  assert.equal(card.code.seq, 2);
  // A code late in its life is still handed over: the card knows its expiry.
  const left = card.code.expiresAtMs - Date.now();
  assert.ok(left > 15_000 && left <= 17_000, `left ${left}`);
  await client.close();
});

test("the card's read says what is there and changes nothing, whatever it finds", async () => {
  const sees = async (status, was = "pairing") => {
    proxy.status = status;
    calls = [];
    const client = await connect();
    const result = await watch(client, was);
    await client.close();
    assert.deepEqual(runtimeCalls(), [`GET ${STATUS}`], JSON.stringify(status));
    return { result, card: readPairingCardPayload(result) };
  };

  assert.equal(
    (await sees({ status: "connected", connected: true })).card.state,
    "connected",
  );
  assert.equal((await sees({ status: "connecting" })).card.state, "connecting");
  // The codes ran out, the line was never started, the line was logged out:
  // no pairing is running, and the read starts none.
  for (const status of [
    { status: "pairing", last_error: "QR refs attempts ended", qr: QR },
    { status: "idle" },
    { status: "logged_out" },
    {},
  ]) {
    assert.equal((await sees(status)).card.state, "stopped");
  }
  // A code with seconds left is not waited out here: the card asks again.
  assert.equal((await sees(liveCode(2, 18_000))).card.code.seq, 2);

  const unauthorized = await sees(refusal(401));
  assert.equal(unauthorized.card.state, "cannot_pair");
  assert.match(unauthorized.card.words, /Reconnect WhatsApp Agent/);

  // A service that fails is an error, so the card tries again later
  // rather than telling the person they cannot pair.
  for (const failing of [refusal(503), "throw"]) {
    const { result, card } = await sees(failing);
    assert.equal(result.isError, true);
    assert.equal(card, null);
  }
});

test("a caller with no token of their own is told so by the card too", async () => {
  const client = await connect({ withPairing: false });
  const result = await watch(client);
  assert.equal(readPairingCardPayload(result).state, "cannot_pair");
  assert.deepEqual(calls, []);
  await client.close();
});

// --- the welcome: the connection check brings the card ---------------------------

const check = (client) =>
  client.callTool({ name: "whatsapp-connection-status", arguments: {} });

/** What the model is given beside the card, in this order, and nothing more. */
const BESIDE_FIELDS = ["state", "connected", "next_step"];
const HOUR_MS = 3_600_000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

test("a line that was never linked gets the welcome, and one line under it", async () => {
  const client = await connect();
  const tools = await listed(client);
  const checkTool = tools["whatsapp-connection-status"];
  // The same card as the connect tool's, and still a tool that only reads.
  assert.deepEqual(checkTool._meta, {
    ui: { resourceUri: tools["whatsapp-connect-line"]._meta.ui.resourceUri },
  });
  assert.equal(checkTool.description.endsWith(WITH_THE_SETUP_CARD), true);
  assert.equal(checkTool.annotations.readOnlyHint, true);

  // Nothing was ever connected and a scan is the fix: the welcome, which starts nothing.
  const result = await check(client);
  const card = readPairingCardPayload(result);
  assert.equal(card.state, "welcome");
  assert.equal(card.lastConnectedAtMs, undefined);
  assert.equal(
    textOf(result).next_step,
    "Your WhatsApp isn't connected yet. Tap Connect WhatsApp in the card and scan the code with your phone.",
  );
  assert.equal(textOf(result).to_connect, TO_CONNECT_BY_CARD);
  assert.deepEqual(Object.keys(textOf(result)), [
    ...BESIDE_FIELDS,
    "to_connect",
  ]);
  assert.deepEqual(runtimeCalls(), []);
  await client.close();
});

test("a line that was linked before gets a report of it, never the welcome again", async () => {
  const client = await connect();
  const linkedAt = ago(6 * HOUR_MS);
  const droppedAt = ago(12 * 60_000);

  // Unlinked from the dashboard: the API says not connected, and still when it was.
  for (const state of ["not_connected", "disconnected", "connecting"]) {
    connection = {
      ...connection,
      state,
      last_connected_at: linkedAt,
      last_disconnected_at: droppedAt,
      as_of: ago(1_000),
    };
    const result = await check(client);
    const card = readPairingCardPayload(result);
    assert.equal(card.state, "relink", state);
    // The times go to the card, which says them in the person's own time zone.
    assert.equal(card.lastConnectedAtMs, Date.parse(linkedAt));
    assert.equal(card.lastDisconnectedAtMs, Date.parse(droppedAt));
    assert.equal(
      textOf(result).next_step,
      "Your WhatsApp isn't linked. Tap Reconnect WhatsApp in the card to link it again.",
    );
    assert.equal(textOf(result).to_connect, TO_CONNECT_BY_CARD);
    // Nothing the assistant could turn into a table of field names, a date or a link.
    assert.deepEqual(Object.keys(textOf(result)), [
      ...BESIDE_FIELDS,
      "to_connect",
    ]);
    assert.doesNotMatch(
      JSON.stringify(textOf(result)).replace(TO_CONNECT_BY_CARD, ""),
      /UTC|https?:|\d{4}-\d{2}/,
    );
  }
  assert.deepEqual(runtimeCalls(), []);

  // The connect tool's own card knows it too, so it opens on the report.
  const started = readPairingCardPayload(await start(client));
  assert.equal(started.state, "pairing");
  assert.equal(started.lastConnectedAtMs, Date.parse(linkedAt));
  await client.close();
});

test("a line that dropped is known to have been linked, even when the time it linked was not kept", async () => {
  const client = await connect();
  // The API's `disconnected` is a line that was linked and needs a new scan.
  connection = {
    ...connection,
    state: "disconnected",
    last_connected_at: null,
    last_disconnected_at: ago(4 * 24 * HOUR_MS),
  };
  let result = await check(client);
  let card = readPairingCardPayload(result);
  assert.equal(card.state, "relink");
  assert.equal(card.lastConnectedAtMs, undefined);
  assert.match(textOf(result).next_step, /Tap Reconnect WhatsApp in the card/);

  // With no time and no such state there is nothing to tell it by: a line
  // whose record was made anew reads as one that never linked. The runtime
  // keeps the time across an unlink, so this is a record from before it did.
  connection = {
    ...connection,
    state: "not_connected",
    last_disconnected_at: null,
    as_of: ago(1_000),
  };
  result = await check(client);
  card = readPairingCardPayload(result);
  assert.equal(card.state, "welcome");
  assert.match(
    textOf(result).next_step,
    /^Your WhatsApp isn't connected yet\./,
  );
  await client.close();
});

test("a linked line and one coming back by itself are reported in one line each", async () => {
  const client = await connect();
  const linkedAt = ago(3 * HOUR_MS);
  connection = {
    ...connection,
    state: "connected",
    connected: true,
    receiving_new_conversations: true,
    can_pair_by_qr: false,
    last_connected_at: linkedAt,
    as_of: ago(1_000),
  };
  let result = await check(client);
  let card = readPairingCardPayload(result);
  assert.equal(card.state, "connected");
  assert.equal(card.paused, undefined);
  assert.equal(card.lastConnectedAtMs, Date.parse(linkedAt));
  assert.equal(textOf(result).next_step, "Your WhatsApp is linked.");
  assert.equal(textOf(result).beside_the_card, BESIDE_THE_STATUS_CARD);
  assert.equal(textOf(result).to_connect, undefined);
  assert.deepEqual(Object.keys(textOf(result)), [
    ...BESIDE_FIELDS,
    "beside_the_card",
  ]);

  // Dropped a moment ago and coming back: nothing to press, and the card looks again by itself.
  const droppedAt = ago(40_000);
  connection = {
    ...connection,
    state: "reconnecting",
    connected: false,
    receiving_new_conversations: false,
    last_disconnected_at: droppedAt,
  };
  result = await check(client);
  card = readPairingCardPayload(result);
  assert.equal(card.state, "reconnecting");
  assert.equal(card.lastDisconnectedAtMs, Date.parse(droppedAt));
  assert.equal(
    textOf(result).next_step,
    "Your WhatsApp is coming back by itself. There is nothing to do.",
  );
  assert.equal(textOf(result).beside_the_card, BESIDE_THE_STATUS_CARD);

  // Linked and paused: the card says so, and the words keep the page that resumes it.
  connection = {
    ...connection,
    state: "paused",
    connected: true,
    receiving_new_conversations: false,
  };
  result = await check(client);
  card = readPairingCardPayload(result);
  assert.equal(card.state, "connected");
  assert.equal(card.paused, true);
  assert.match(textOf(result).next_step, /paused\. Resume them at https:/);
  assert.equal(textOf(result).beside_the_card, undefined);
  assert.equal("as_of" in textOf(result), true);
  await client.close();
});

test("a line that is not paired by a scan: the card says what the model says", async () => {
  const client = await connect();
  connection = {
    ...connection,
    state: "setup_pending",
    connected: false,
    can_pair_by_qr: false,
  };
  const result = await check(client);
  const card = readPairingCardPayload(result);
  assert.equal(card.state, "cannot_pair");
  assert.equal(card.words, textOf(result).next_step);
  assert.match(card.fixLink, /^https:\/\/whatsapp\.calypso\.so\/channels/);
  await client.close();
});

test("a caller whose button could connect nothing gets no welcome, and one without the card gets the check as it was", async () => {
  // No token of their own: the card says why, and the words send them to the page.
  const keyed = await connect({ withPairing: false });
  const told = await check(keyed);
  assert.equal(readPairingCardPayload(told).state, "cannot_pair");
  assert.doesNotMatch(textOf(told).next_step, /in the card/);
  await keyed.close();

  for (const card of [false, undefined]) {
    const plain = await connect(card === false ? { card } : { team: "team-2" });
    const tools = await listed(plain);
    assert.equal(tools["whatsapp-connection-status"]._meta, undefined);
    assert.doesNotMatch(
      tools["whatsapp-connection-status"].description,
      /card/,
    );
    const result = await check(plain);
    assert.equal(result._meta, undefined);
    assert.match(textOf(result).next_step, /Ask me to connect it/);
    assert.equal(textOf(result).to_connect, TO_CONNECT);
    await plain.close();
  }
});

test("until a host is named as drawing the welcome, it carries the card and is told nothing of its button", async () => {
  delete process.env.WHATSAPP_SETUP_CARD_HOSTS;
  const client = await connect();
  const result = await check(client);
  // The card's part travels all the same, for the day the host draws it.
  assert.equal(readPairingCardPayload(result).state, "welcome");
  assert.match(textOf(result).next_step, /Ask me to connect it/);
  assert.equal(textOf(result).to_connect, TO_CONNECT);
  // With no card to lean on, the answer is whole: the link and the times.
  assert.match(
    textOf(result).pairing_link,
    /^https:\/\/whatsapp\.calypso\.so\/pair/,
  );
  assert.equal("as_of" in textOf(result), true);
  await client.close();
});

test("only a host seen drawing the card is told to look at it", async () => {
  const beside =
    "Scan the code in the card with the phone that has your WhatsApp. It renews by itself, and the card turns green when you're connected.";
  const chatgpt = await connect();
  assert.equal(textOf(await start(chatgpt)).next_step, beside);
  proxy.status = { status: "connecting" };
  proxy.pair = { status: "connecting" };
  assert.match(textOf(await start(chatgpt)).next_step, /The card turns green/);
  await chatgpt.close();

  // Any other host carries the card's part all the same, and is told what
  // works without a card: the seconds, and how to ask for another code.
  proxy = { status: { status: "idle" }, pair: liveCode(1, 1_000) };
  const other = await connect({ clientName: "Another host" });
  const started = await start(other);
  assert.equal(readPairingCardPayload(started).state, "pairing");
  assert.match(textOf(started).next_step, /just say "new code"/);
  const checked = await check(other);
  assert.equal(readPairingCardPayload(checked).state, "welcome");
  assert.doesNotMatch(textOf(checked).next_step ?? "", /in the card/);
  assert.equal(textOf(checked).to_connect, TO_CONNECT);
  await other.close();
});

// --- a host that still holds the address of the page before -------------------

test("the address the page had before still answers, with the page of today", async () => {
  // The addresses production has given out: until the card began to report
  // on itself, and until it opened on the welcome.
  const earlier = [
    "ui://whatsapp/pairing-b70b1978f0ff.html",
    "ui://whatsapp/pairing-89a9625640e8.html",
    "ui://whatsapp/pairing-c91829103159.html",
    "ui://whatsapp/pairing-cf82cfa15667.html",
    "ui://whatsapp/pairing-bb343ebf2a1c.html",
  ];
  const client = await connect();
  const { tools } = await client.listTools();
  const uri = tools.find((tool) => tool.name === "whatsapp-connect-line")._meta
    .ui.resourceUri;
  const [today] = (await client.readResource({ uri })).contents;
  for (const before of earlier) {
    assert.notEqual(uri, before);
    const [kept] = (await client.readResource({ uri: before })).contents;
    assert.deepEqual(kept, { ...today, uri: before });
  }
  // The tools name only today's address.
  assert.doesNotMatch(
    JSON.stringify(tools),
    /b70b1978f0ff|89a9625640e8|c91829103159|cf82cfa15667|bb343ebf2a1c/,
  );
  await client.close();

  // A caller who is not offered the card finds no page at any address.
  const without = await connect({ card: false });
  for (const address of [uri, ...earlier]) {
    await assert.rejects(without.readResource({ uri: address }));
  }
  await without.close();
});

// --- what the operator hears ----------------------------------------------------

test("every read of the card is logged; only an ending is posted, once, and a failure is", async () => {
  const heard = { lines: [], posts: [] };
  const client = await connect({ heard });
  // The lines that are not a routine read: the endings, and the failures.
  const told = () => heard.lines.filter((line) => line.outcome !== "card_read");

  // A code on screen, a code found: logged, with the code it found, and
  // posted nowhere.
  proxy.status = liveCode(1, 5_000);
  await watch(client, "pairing");
  await watch(client, "nothing");
  proxy.status = liveCode(3, 4_000);
  await watch(client, "pairing");
  proxy.status = { status: "connecting" };
  await watch(client, "pairing");
  assert.deepEqual(heard.posts, []);
  assert.deepEqual(
    heard.lines.map(({ left_ms, ...line }) => line),
    [
      { saw: "pairing", was: "pairing", attempt: 1 },
      { saw: "pairing", was: "nothing", attempt: 1 },
      { saw: "pairing", was: "pairing", attempt: 3 },
      { saw: "connecting", was: "pairing" },
    ].map((read) => ({
      evt: "tool",
      tool: "whatsapp-pairing-watch",
      team: "team-1",
      client: "ChatGPT",
      outcome: "card_read",
      ...read,
    })),
  );
  // What the code had left when it was read: 55 s of 60, then 16 s of 20.
  const [first, , third, connecting] = heard.lines.map((line) => line.left_ms);
  assert.ok(first > 50_000 && first <= 55_000, String(first));
  assert.ok(third > 11_000 && third <= 16_000, String(third));
  assert.equal(connecting, undefined);
  // The line carries the code's place and time, never the code.
  assert.doesNotMatch(JSON.stringify(heard.lines), /secret-pairing-text|2@/);

  // The phone linked while the card had a pairing on screen.
  proxy.status = { status: "connected", connected: true };
  await watch(client, "connecting");
  assert.deepEqual(told(), [
    {
      evt: "tool",
      tool: "whatsapp-pairing-watch",
      team: "team-1",
      client: "ChatGPT",
      outcome: "card_connected",
      was: "connecting",
    },
  ]);
  assert.equal(heard.posts[0].headline, "Connected · seen by the card");

  // The same ending found by a card opened again later is not news: a read
  // like any other.
  await watch(client, "nothing");
  await watch(client);
  assert.equal(told().length, 1);
  assert.equal(heard.posts.length, 1);
  assert.deepEqual(
    heard.lines.slice(-2).map(({ outcome, saw, was }) => [outcome, saw, was]),
    [
      ["card_read", "connected", "nothing"],
      ["card_read", "connected", undefined],
    ],
  );

  // The codes ran out in front of the person.
  proxy.status = { status: "pairing", last_error: "QR refs attempts ended" };
  await watch(client, "pairing");
  assert.equal(told()[1].outcome, "card_stopped");
  assert.match(heard.posts[1].headline, /Codes ran out, none scanned/);
  await watch(client, "nothing");
  assert.equal(told().length, 2);
  assert.equal(heard.posts.length, 2);

  // A read that failed is always told.
  proxy.status = "throw";
  await watch(client, "pairing");
  assert.equal(told()[2].outcome, "error");
  assert.equal(told().length, 3);

  // The connect tool is told as before, card or no card.
  proxy.status = liveCode(1, 5_000);
  await start(client);
  assert.equal(told()[3].outcome, "code_shown");
  await client.close();
});

test("what the card says of itself is logged with its read; a value out of range is refused", async () => {
  const heard = { lines: [], posts: [] };
  const client = await connect({ heard });
  const told = (args) =>
    client.callTool({ name: "whatsapp-pairing-watch", arguments: args });

  proxy.status = liveCode(2, 4_000);
  const result = await told({
    was: "pairing",
    hidden_ms: 41_000,
    failed: 2,
    screen: 390,
    touch: true,
    platform: "mobile",
  });
  // The report changes nothing in the answer.
  assert.equal(readPairingCardPayload(result).code.seq, 2);
  const { left_ms, ...line } = heard.lines[0];
  assert.deepEqual(line, {
    evt: "tool",
    tool: "whatsapp-pairing-watch",
    team: "team-1",
    client: "ChatGPT",
    outcome: "card_read",
    saw: "pairing",
    was: "pairing",
    attempt: 2,
    hidden_ms: 41_000,
    failed: 2,
    screen: 390,
    touch: true,
    platform: "mobile",
  });

  // A card in view on a computer: no failures to tell, no platform given.
  await told({
    was: "pairing",
    hidden_ms: 0,
    failed: 0,
    screen: 900,
    touch: false,
  });
  const { failed, platform, hidden_ms, screen, touch } = heard.lines[1];
  assert.deepEqual(
    { failed, platform, hidden_ms, screen, touch },
    {
      failed: undefined,
      platform: undefined,
      hidden_ms: 0,
      screen: 900,
      touch: false,
    },
  );

  // An ending carries the report too.
  proxy.status = { status: "connected", connected: true };
  await told({ was: "pairing", hidden_ms: 0, screen: 390, touch: true });
  assert.equal(heard.lines[2].outcome, "card_connected");
  assert.equal(heard.lines[2].screen, 390);

  // Nothing but a number, a yes or no, or one of three words reaches the log.
  for (const bad of [
    { screen: -1 },
    { hidden_ms: 1.5 },
    { platform: "a phone number, +1 555 0100" },
    { touch: "yes" },
  ]) {
    const refused = await told({ was: "pairing", ...bad }).catch(() => ({
      isError: true,
    }));
    assert.equal(refused.isError, true, JSON.stringify(bad));
  }
  assert.doesNotMatch(JSON.stringify(heard.lines), /555/);
  await client.close();
});

test("a code that was waited for is told as a renewed code, not as the same one again", async () => {
  const heard = { lines: [], posts: [] };
  const NEXT = "2@nextCODE456,uvw012,another-pairing-text";
  proxy.status = liveCode(2, 17_000);
  const renewal = setTimeout(() => {
    proxy.status = liveCode(3, 0, NEXT);
  }, 300);
  const client = await connect({ heard });
  const result = await start(client);
  clearTimeout(renewal);
  assert.equal(textOf(result).qr_code, NEXT);
  assert.match(
    heard.posts[0].headline,
    /attempt 3 of 6 · \d+ s left · renewed$/,
  );
  await client.close();
});
