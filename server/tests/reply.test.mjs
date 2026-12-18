import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { WhatsAppSend } from "../dist/api/WhatsAppSend.js";
import { REPLY_HOSTS_ENV } from "../dist/card/CardHosts.js";
import { ReplyCard } from "../dist/card/ReplyCard.js";
import {
  readReplyCardPayload,
  readReplySendPayload,
} from "../dist/card/ReplyCardPayload.js";
import { ToolCallLine } from "../dist/notices/ToolCallLine.js";
import {
  READ_ONLY_PROMISE,
  REPLY_PROMISE,
  WHATSAPP_AGENT,
} from "../dist/preset.js";
import { readReplyChat, withLastCustomer } from "../dist/reply/ReplyChat.js";
import { checkReply } from "../dist/reply/ReplyCheck.js";
import { replyKey } from "../dist/reply/ReplyKey.js";
import { ReplyRollout } from "../dist/reply/ReplyRollout.js";
import { ReplyTickets, TICKET_LIFE_MS } from "../dist/reply/ReplyTicket.js";
import { REPLY_WINDOW_MS, replyWindow } from "../dist/reply/ReplyWindow.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// Replying to a customer: the assistant drafts, the person presses Send, and
// a reply leaves at most once. What the API and the console answer is made
// up here; every rule under test is the real one.

const API_BASE = "https://api.example.test/v1";
const CONSOLE = "https://login.example.test";
const KEY = "sk-0123456789abcdef0123";
const TEAM = "team-1";
const SECRET = "a-secret-of-at-least-thirty-two-chars";
const HOUR = 3_600_000;
const SEND_PATH = `/api/channel-runtime/v1/channels/whatsapp_qr/sessions/${TEAM}/messages/send`;

const iso = (ms) => new Date(ms).toISOString();
const chatDetail = ({ agoMs = HOUR, extra = {}, window = {} } = {}) => ({
  chat: {
    chat: "56911112222",
    contact: "Ana Torres",
    phone: "+56911112222",
    board: "Sales",
    column: "New",
    owner: "nobody",
    waiting_minutes: 60,
    unread: 1,
    last_message: "What time do you open?",
    last_activity: iso(Date.now() - agoMs),
    group: false,
    ...extra,
  },
  reply_window: { applies: false, open: true, closes_at: null, ...window },
  recent_messages: [
    { sender: "teammate", at: iso(Date.now() - agoMs - HOUR), text: "Hello" },
    {
      sender: "customer",
      at: iso(Date.now() - agoMs),
      text: "What time do you open?",
      attachment: null,
    },
  ],
  follow_ups: [],
});

/** What the API and the console answer, by path; a test swaps in what it needs. */
let answers;
/** Every request made, to either. */
let calls;
let realFetch;
let envBefore;

beforeEach(() => {
  answers = {
    "/whatsapp/chats/56911112222": { body: chatDetail() },
    "/whatsapp/connection": { body: { connected: true, line: "personal_qr" } },
    [SEND_PATH]: { body: { sent: true, messageId: "wamid-1" } },
  };
  calls = [];
  realFetch = globalThis.fetch;
  envBefore = process.env[REPLY_HOSTS_ENV];
  process.env[REPLY_HOSTS_ENV] = "ChatGPT";
  globalThis.fetch = async (url, init) => {
    const { origin, pathname } = new URL(String(url));
    const path = origin === CONSOLE ? pathname : pathname.replace("/v1", "");
    const headers = new Headers(init.headers);
    calls.push({
      to: origin === CONSOLE ? "console" : "api",
      path,
      method: init.method,
      authorization: headers.get("authorization"),
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    const answer = answers[path] ?? { status: 404, body: {} };
    if (answer.throws) throw new Error("no answer");
    return new Response(JSON.stringify(answer.body ?? {}), {
      status: answer.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  if (envBefore === undefined) delete process.env[REPLY_HOSTS_ENV];
  else process.env[REPLY_HOSTS_ENV] = envBefore;
});

const rollout = (on = true) =>
  ReplyRollout.fromEnv(
    on ? { WHATSAPP_REPLY: "on", WHATSAPP_REPLY_TICKET_SECRET: SECRET } : {},
    () => new ReplyCard("<html>reply</html>", {}),
  );

/** A person signed in from `client`, with the scopes given. */
async function connect({
  scopes = ["whatsapp:read", "whatsapp:connect", "whatsapp:send"],
  client: clientName = "ChatGPT",
  person = true,
  reply = rollout(),
  toolLine,
  principal = "grant:g-1",
} = {}) {
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: { apiKey: KEY, apiBaseUrl: API_BASE },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal,
    scopes,
    grant: { gid: "g-1", team: TEAM, clientName },
    reply,
    ...(toolLine ? { toolLine } : {}),
    ...(person
      ? {
          pairing: {
            consoleOrigin: CONSOLE,
            teamId: TEAM,
            accessToken: "the-persons-token",
          },
        }
      : {}),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "reply-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

const json = (result) => JSON.parse(result.content[0].text);
const draft = (client, text = "We open at 9:00.") =>
  client.callTool({
    name: "whatsapp-draft-reply",
    arguments: { chat: "56911112222", text },
  });
const press = (client, ticket, text = "We open at 9:00.") =>
  client.callTool({
    name: "whatsapp-send-reply",
    arguments: { ticket, text },
  });
const sends = () => calls.filter((call) => call.to === "console");

// ── The rules, one at a time ──────────────────────────────────────────────

test("the window is 24 hours from the customer's last message", () => {
  const at = 1_800_000_000_000;
  assert.deepEqual(replyWindow(at, at + REPLY_WINDOW_MS - 1), {
    open: true,
    closesAtMs: at + REPLY_WINDOW_MS,
  });
  assert.equal(replyWindow(at, at + REPLY_WINDOW_MS).open, false);
  assert.deepEqual(replyWindow(undefined, at), { open: false });
});

test("a reply's id is its chat, the message it answers and its words", () => {
  const reply = {
    team: TEAM,
    chat: "c-1",
    lastCustomerAtMs: 1,
    text: "We open at 9.",
  };
  const id = replyKey(reply);
  assert.match(id, /^[A-Za-z0-9._:-]{1,128}$/);
  // The same reply, however it is typed around the edges.
  assert.equal(replyKey({ ...reply, text: "  We open at 9.\r\n" }), id);
  for (const other of [
    { text: "We open at 10." },
    { chat: "c-2" },
    { lastCustomerAtMs: 2 },
    { team: "team-2" },
  ]) {
    assert.notEqual(replyKey({ ...reply, ...other }), id);
  }
});

test("a ticket opens only as it was signed, and only in time", () => {
  const tickets = new ReplyTickets(SECRET);
  const now = 1_800_000_000_000;
  const for_ = {
    team: TEAM,
    person: "grant:g-1",
    chat: "c-1",
    lastCustomerAtMs: now - HOUR,
  };
  const { ticket, expiresAtMs } = tickets.issue(for_, now);
  assert.equal(expiresAtMs, now + TICKET_LIFE_MS);
  assert.deepEqual(tickets.open(ticket, now + 1), {
    draft: for_,
    expiresAtMs,
  });
  assert.deepEqual(tickets.open(ticket, expiresAtMs), { refused: "expired" });
  const [body, signature] = ticket.split(".");
  const other = Buffer.from(
    JSON.stringify({ v: 1, t: "team-2", p: "x", c: "c", a: 1, e: now * 2 }),
  ).toString("base64url");
  assert.deepEqual(tickets.open(`${other}.${signature}`, now), {
    refused: "forged",
  });
  assert.deepEqual(tickets.open(body, now), { refused: "malformed" });
  assert.deepEqual(new ReplyTickets(`${SECRET}-other`).open(ticket, now), {
    refused: "forged",
  });
});

test("a ticket never outlives the 24 hours", () => {
  const tickets = new ReplyTickets(SECRET);
  const now = 1_800_000_000_000;
  const lastCustomerAtMs = now - REPLY_WINDOW_MS + 60_000;
  const { expiresAtMs } = tickets.issue(
    { team: TEAM, person: "p", chat: "c", lastCustomerAtMs },
    now,
  );
  assert.equal(expiresAtMs, now + 60_000);
});

test("a short secret is refused at start, and replying on without one too", () => {
  assert.throws(() => new ReplyTickets("short"));
  assert.throws(() => ReplyRollout.fromEnv({ WHATSAPP_REPLY: "on" }));
});

test("the customer's last message is the newest they wrote, found further back when needed", () => {
  const chat = readReplyChat(chatDetail());
  assert.equal(chat.name, "Ana Torres");
  assert.equal(chat.lastCustomer.text, "What time do you open?");
  assert.equal(readReplyChat({ nope: true }), null);

  const quiet = readReplyChat({
    ...chatDetail(),
    recent_messages: [{ sender: "teammate", at: iso(Date.now()), text: "x" }],
  });
  assert.equal(quiet.lastCustomer, undefined);
  const found = withLastCustomer(quiet, {
    messages: [
      { sender: "customer", at: iso(5_000), text: "older" },
      { sender: "customer", at: iso(9_000), text: "newer" },
    ],
  });
  assert.deepEqual(found.lastCustomer, { atMs: 9_000, text: "newer" });
});

test("why a chat cannot be answered: what it is comes before what time it is", () => {
  const now = Date.now();
  const linked = { linked: true };
  const base = readReplyChat(chatDetail());
  assert.equal(checkReply(base, linked, now).ok, true);
  const why = (chat, line = linked, at = now) => checkReply(chat, line, at).why;
  assert.equal(why({ ...base, group: true }), "group");
  assert.equal(why({ ...base, businessLine: true }), "business_line");
  assert.equal(why({ ...base, lastCustomer: undefined }), "never_wrote");
  assert.equal(why(base, linked, now + REPLY_WINDOW_MS), "window_closed");
  assert.equal(why(base, { linked: false }), "not_linked");
});

// ── Who is offered it ────────────────────────────────────────────────────

test("off, nothing changes: eleven tools and the read-only promise", async () => {
  const client = await connect({ reply: rollout(false) });
  const { tools } = await client.listTools();
  assert.equal(tools.length, 11);
  assert.ok(client.getInstructions().includes(READ_ONLY_PROMISE));
});

test("on, a person with the send scope gets a draft tool, and a send tool for the card alone", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  assert.equal(tools.length, 13);
  const drafts = tools.find((tool) => tool.name === "whatsapp-draft-reply");
  const sending = tools.find((tool) => tool.name === "whatsapp-send-reply");
  assert.equal(drafts.annotations.readOnlyHint, true);
  assert.equal(drafts._meta.ui.visibility, undefined);
  assert.deepEqual(sending._meta.ui.visibility, ["app"]);
  assert.deepEqual(
    [
      sending.annotations.readOnlyHint,
      sending.annotations.destructiveHint,
      sending.annotations.openWorldHint,
    ],
    [false, false, true],
  );
  const said = client.getInstructions();
  assert.ok(said.includes(REPLY_PROMISE));
  assert.ok(!said.includes(READ_ONLY_PROMISE));
});

test("without the scope, or without a person, it is not offered", async () => {
  for (const options of [
    { scopes: ["whatsapp:read", "whatsapp:connect"] },
    { person: false },
  ]) {
    const client = await connect(options);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 11);
    assert.ok(client.getInstructions().includes(READ_ONLY_PROMISE));
  }
});

// ── The draft ────────────────────────────────────────────────────────────

test("a draft is shown in the card, and nothing is sent", async () => {
  const client = await connect();
  const result = await draft(client);
  const said = json(result);
  assert.equal(said.state, "draft_shown");
  assert.equal(said.sent, false);
  assert.match(said.summary, /Nothing has been sent/);
  // The assistant is not handed the draft back, nor a ticket.
  assert.equal(said.draft, undefined);
  assert.ok(!result.content[0].text.includes("ticket"));

  const card = readReplyCardPayload(result);
  assert.equal(card.state, "draft");
  assert.equal(card.name, "Ana Torres");
  assert.equal(card.draft, "We open at 9:00.");
  assert.equal(card.last.text, "What time do you open?");
  assert.ok(card.ticket);
  assert.equal(card.windowClosesAtMs, card.last.atMs + REPLY_WINDOW_MS);
  assert.deepEqual(sends(), []);
  assert.ok(calls.every((call) => call.method === "GET"));
});

test("where no card is drawn, the draft is handed over with the link and nothing is sent", async () => {
  const client = await connect({ client: "Claude Code" });
  const said = json(await draft(client));
  assert.equal(said.state, "draft_only");
  assert.equal(said.sent, false);
  assert.equal(said.draft, "We open at 9:00.");
  assert.equal(said.boards_link, "https://whatsapp.calypso.so/boards");
  assert.match(said.summary, /^Nothing was sent\./);
  assert.deepEqual(sends(), []);
});

test("after 24 hours there is no ticket, and the card is told the window closed", async () => {
  answers["/whatsapp/chats/56911112222"] = {
    body: chatDetail({ agoMs: 25 * HOUR }),
  };
  const client = await connect();
  const result = await draft(client);
  const said = json(result);
  assert.equal(said.state, "cannot_reply");
  assert.equal(said.reason, "window_closed");
  assert.match(said.summary, /^Nothing was sent\..*24 hours/);
  const card = readReplyCardPayload(result);
  assert.equal(card.state, "cannot");
  assert.equal(card.why, "window_closed");
  assert.equal(card.ticket, undefined);
  // The draft is kept, to copy into Calypso.
  assert.equal(card.draft, "We open at 9:00.");
});

test("a group and a Business line are refused, whatever the time", async () => {
  const client = await connect();
  for (const [detail, reason] of [
    [chatDetail({ extra: { group: true } }), "group"],
    [chatDetail({ window: { applies: true } }), "business_line"],
  ]) {
    answers["/whatsapp/chats/56911112222"] = { body: detail };
    assert.equal(json(await draft(client)).reason, reason);
  }
});

test("a line that is not linked stops the draft", async () => {
  answers["/whatsapp/connection"] = { body: { connected: false } };
  const client = await connect();
  assert.equal(json(await draft(client)).reason, "not_linked");
});

test("a reply that is too long is said so, to the assistant", async () => {
  const client = await connect();
  const result = await draft(client, "x".repeat(1001));
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /1001 characters; the most is 1000/);
});

// ── The press ────────────────────────────────────────────────────────────

test("the press sends the reply through the console, with the person's token and nothing extra", async () => {
  const client = await connect();
  const { ticket } = readReplyCardPayload(await draft(client));
  const result = await press(client, ticket, "We open at 9:30.");
  const sent = readReplySendPayload(result);
  assert.equal(sent.outcome, "sent");
  assert.ok(sent.sentAtMs > 0);

  const [send] = sends();
  assert.equal(send.path, SEND_PATH);
  assert.equal(send.method, "POST");
  assert.equal(send.authorization, "Bearer the-persons-token");
  assert.deepEqual(Object.keys(send.body).sort(), [
    "conversation_id",
    "idempotency_key",
    "text",
  ]);
  assert.equal(send.body.conversation_id, "56911112222");
  assert.equal(send.body.text, "We open at 9:30.");
});

test("the same reply asked twice carries the same key, so it leaves once", async () => {
  const client = await connect();
  const { ticket } = readReplyCardPayload(await draft(client));
  await press(client, ticket);
  // The runtime answers a held key from its record.
  answers[SEND_PATH] = { body: { sent: true, duplicate: true } };
  const again = readReplySendPayload(await press(client, ticket));
  assert.equal(again.outcome, "sent");
  assert.equal(again.again, true);
  assert.equal(again.sentAtMs, undefined);
  const [first, second] = sends();
  assert.equal(first.body.idempotency_key, second.body.idempotency_key);

  // Other words are another reply.
  await press(client, ticket, "Something else.");
  assert.notEqual(sends()[2].body.idempotency_key, first.body.idempotency_key);
});

test("a second draft of the same words for the same message is the same reply", async () => {
  const client = await connect();
  const one = readReplyCardPayload(await draft(client));
  const two = readReplyCardPayload(await draft(client));
  await press(client, one.ticket);
  await press(client, two.ticket);
  const [first, second] = sends();
  assert.equal(first.body.idempotency_key, second.body.idempotency_key);
});

test("a ticket that is forged, or another connection's, sends nothing", async () => {
  const client = await connect();
  const { ticket } = readReplyCardPayload(await draft(client));
  const forged = `${ticket.split(".")[0]}.${"A".repeat(43)}`;
  assert.deepEqual(
    [readReplySendPayload(await press(client, forged)).outcome],
    ["not_sent"],
  );
  const other = await connect({ principal: "grant:g-2" });
  const refused = readReplySendPayload(await press(other, ticket));
  assert.deepEqual([refused.outcome, refused.why], ["not_sent", "refused"]);
  assert.deepEqual(sends(), []);
});

test("an expired ticket sends nothing and says the draft expired", async () => {
  const tickets = new ReplyTickets(SECRET);
  const { ticket } = tickets.issue(
    {
      team: TEAM,
      person: "grant:g-1",
      chat: "56911112222",
      lastCustomerAtMs: Date.now() - HOUR,
    },
    Date.now() - TICKET_LIFE_MS - 1,
  );
  const client = await connect();
  const refused = readReplySendPayload(await press(client, ticket));
  assert.deepEqual([refused.outcome, refused.why], ["not_sent", "expired"]);
  assert.deepEqual(sends(), []);
});

test("each way a send can end is told apart", async () => {
  const client = await connect();
  const { ticket } = readReplyCardPayload(await draft(client));
  const ends = async (answer) => {
    answers[SEND_PATH] = answer;
    const { outcome, why } = readReplySendPayload(await press(client, ticket));
    return why ? `${outcome}:${why}` : outcome;
  };
  const refusal = (status, code) => ({ status, body: { error: { code } } });
  assert.equal(
    await ends(refusal(409, "personal_qr_reconnect_required")),
    "not_sent:not_linked",
  );
  assert.equal(
    await ends(refusal(409, "wrong_lane")),
    "not_sent:business_line",
  );
  assert.equal(
    await ends(refusal(503, "send_reservation_unavailable")),
    "not_sent:busy",
  );
  assert.equal(await ends({ status: 429, body: {} }), "not_sent:limit");
  // The console's own refusals for a token, by the word they carry.
  const door = (status, error) => ({ status, body: { data: { error } } });
  assert.equal(
    await ends(door(409, "reply_window_closed")),
    "not_sent:window_closed",
  );
  assert.equal(await ends(door(429, "reply_limit_reached")), "not_sent:limit");
  assert.equal(
    await ends(door(503, "reply_check_unavailable")),
    "not_sent:busy",
  );
  assert.equal(await ends({ status: 403, body: {} }), "not_sent:refused");
  // A key held with no finished send, a gateway error and no answer at all:
  // none of them proves the message did not leave.
  assert.equal(
    await ends({ body: { sent: false, duplicate: true } }),
    "unconfirmed",
  );
  assert.equal(await ends({ status: 502, body: {} }), "unconfirmed");
  assert.equal(await ends({ throws: true }), "unconfirmed");
});

test("the send's own caller reads the three outcomes the same way", async () => {
  const send = new WhatsAppSend({
    consoleOrigin: `${CONSOLE}/`,
    teamId: TEAM,
    accessToken: "t",
  });
  const message = { chat: "c", text: "hi", key: "reply-1" };
  assert.deepEqual(await send.reply(message), {
    kind: "sent",
    duplicate: false,
  });
  answers[SEND_PATH] = { throws: true };
  assert.deepEqual(await send.reply(message), { kind: "unconfirmed" });
});

// ── What is written down ─────────────────────────────────────────────────

test("the log says how a reply ended, and never its words or its ticket", async () => {
  const lines = [];
  const client = await connect({
    toolLine: new ToolCallLine((line) => lines.push(line)),
  });
  const { ticket } = readReplyCardPayload(
    await draft(client, "A private word."),
  );
  await press(client, ticket, "A private word.");
  answers[SEND_PATH] = { status: 429, body: {} };
  await press(client, ticket, "A private word.");

  assert.deepEqual(
    lines.map((line) => JSON.parse(line).outcome),
    ["reply_draft_card", "reply_sent", "reply_not_sent"],
  );
  assert.equal(JSON.parse(lines[2]).reason, "limit");
  const written = lines.join("\n");
  assert.ok(!written.includes("private"));
  assert.ok(!written.includes(ticket));
});
