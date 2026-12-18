import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, afterEach, before, beforeEach, test } from "node:test";
import {
  ApiKeyStrategy,
  BearerAuthenticator,
  HttpServer,
  ProtectedResourceMetadata,
  RateLimiter,
  StatelessMcpEndpoint,
} from "@calypsohq/elephant-mcp-server/kit";
import { REPLY_HOSTS_ENV } from "../dist/card/CardHosts.js";
import { ReplyCard } from "../dist/card/ReplyCard.js";
import { readReplyCardPayload } from "../dist/card/ReplyCardPayload.js";
import { ToolCallLine } from "../dist/notices/ToolCallLine.js";
import {
  REPLY_PROMISE,
  REPLY_PROMISE_ASKED,
  WHATSAPP_AGENT,
} from "../dist/preset.js";
import { replyKey } from "../dist/reply/ReplyKey.js";
import { ReplyRollout } from "../dist/reply/ReplyRollout.js";
import { ReplyTickets, TICKET_LIFE_MS } from "../dist/reply/ReplyTicket.js";
import {
  REPLY_BOX,
  REPLY_DECLINED,
  replyQuestion,
} from "../dist/reply/ReplyWords.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// Replying from an app that draws no card but can ask the person a question
// itself: the draft is put to them in the app's own prompt, and it is sent
// only if they accept. The app is played here by raw requests on the
// 2026-07-28 protocol, against the real server over real HTTP: the question
// goes out, and the answer comes back as a new request to a server that
// remembers nothing. What the API and the console answer is made up.

const API_BASE = "https://api.example.test/v1";
const CONSOLE = "https://login.example.test";
const KEY = "sk-0123456789abcdef0123";
const TEAM = "team-1";
const SECRET = "a-secret-of-at-least-thirty-two-chars";
const NEW = "2026-07-28";
const HOUR = 3_600_000;
const CHAT = "56911112222";
const DRAFT = "We open at 9:00.";
const SEND_PATH = `/api/channel-runtime/v1/channels/whatsapp_qr/sessions/${TEAM}/messages/send`;

const iso = (ms) => new Date(ms).toISOString();
const chatDetail = (agoMs = HOUR) => ({
  chat: {
    chat: CHAT,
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
  },
  reply_window: { applies: false, open: true, closes_at: null },
  recent_messages: [
    {
      sender: "customer",
      at: iso(Date.now() - agoMs),
      text: "What time do you open?",
      attachment: null,
    },
  ],
  follow_ups: [],
});

const rollout = ReplyRollout.fromEnv(
  { WHATSAPP_REPLY: "on", WHATSAPP_REPLY_TICKET_SECRET: SECRET },
  () => new ReplyCard("<html>reply</html>", {}),
);

/** Who is calling: a test changes the app or the connection. */
let who;
/** What the API and the console answer, by path. */
let answers;
/** Every request the server made, to either. */
let calls;
/** One line per tool call, as the server logs it. */
let lines;

class Endpoint extends StatelessMcpEndpoint {
  async serverFor(_credential, caller) {
    return createWhatsAppMcpServer({
      preset: WHATSAPP_AGENT,
      api: { apiKey: KEY, apiBaseUrl: API_BASE },
      packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
      principal: who.principal,
      scopes: ["whatsapp:read", "whatsapp:connect", "whatsapp:send"],
      grant: { gid: "g-1", team: TEAM, clientName: who.app },
      reply: rollout,
      asks: caller.asks,
      toolLine: new ToolCallLine((line) => lines.push(JSON.parse(line))),
      pairing: {
        consoleOrigin: CONSOLE,
        teamId: TEAM,
        accessToken: "the-persons-token",
      },
    });
  }
}

let node;
let url;
const realFetch = globalThis.fetch;
const hostsBefore = process.env[REPLY_HOSTS_ENV];

before(async () => {
  const metadata = new ProtectedResourceMetadata(
    "https://whatsapp.example.test",
    CONSOLE,
  );
  const http = new HttpServer({
    endpoints: [
      new Endpoint({
        preset: WHATSAPP_AGENT,
        authenticator: new BearerAuthenticator([new ApiKeyStrategy()], (p) =>
          metadata.urlFor(p),
        ),
        limiter: new RateLimiter(1000),
        newProtocol: true,
      }),
    ],
    metadata,
    maxBodyBytes: 1024 * 1024,
    version: "0.0.0-test",
    log: () => {},
  });
  node = createServer((req, res) => void http.route(req, res));
  await new Promise((resolve) => node.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${node.address().port}${WHATSAPP_AGENT.path}`;
});

after(async () => {
  await new Promise((resolve) => node.close(resolve));
});

beforeEach(() => {
  who = { app: "Claude Code", principal: "grant:g-1" };
  answers = {
    [`/whatsapp/chats/${CHAT}`]: { body: chatDetail() },
    "/whatsapp/connection": { body: { connected: true, line: "personal_qr" } },
    [SEND_PATH]: { body: { sent: true, messageId: "wamid-1" } },
  };
  calls = [];
  lines = [];
  process.env[REPLY_HOSTS_ENV] = "ChatGPT";
  globalThis.fetch = async (to, init) => {
    const { origin, pathname } = new URL(String(to));
    const path = origin === CONSOLE ? pathname : pathname.replace("/v1", "");
    calls.push({
      to: origin === CONSOLE ? "console" : "api",
      path,
      method: init.method,
      authorization: new Headers(init.headers).get("authorization"),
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
  if (hostsBefore === undefined) delete process.env[REPLY_HOSTS_ENV];
  else process.env[REPLY_HOSTS_ENV] = hostsBefore;
});

/** One request from the app. `asks`: it says it can put a question to the person. */
async function request(method, params = {}, { asks = true } = {}) {
  const response = await realFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${KEY}`,
      "MCP-Protocol-Version": NEW,
      "Mcp-Method": method,
      ...(params.name ? { "Mcp-Name": params.name } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": NEW,
          "io.modelcontextprotocol/clientInfo": { name: "app", version: "0" },
          "io.modelcontextprotocol/clientCapabilities": asks
            ? { elicitation: {} }
            : {},
        },
      },
    }),
  });
  const body = await response.json();
  assert.equal(body.error, undefined, JSON.stringify(body.error));
  return body.result;
}

/** The assistant asks for a reply to be drafted. */
const draft = (more = {}, options = {}) =>
  request(
    "tools/call",
    {
      name: "whatsapp-draft-reply",
      arguments: { chat: CHAT, text: DRAFT },
      ...more,
    },
    options,
  );

/** The app calls again with what the person did with the question. */
const answer = (question, did) =>
  draft({
    inputResponses: { send: did },
    requestState: question.requestState,
  });

const accept = (reply) => ({ action: "accept", content: { reply } });
const said = (result) => JSON.parse(result.content[0].text);
const sends = () => calls.filter((call) => call.to === "console");
const draftTool = async (options) => {
  const { tools } = await request("tools/list", {}, options);
  return tools.find((tool) => tool.name === "whatsapp-draft-reply");
};

test("each app is listed the tool as it will behave there", async () => {
  // An app that asks the person itself: the call can end in a send.
  const asked = await draftTool();
  assert.equal(asked.title, "Reply to a customer, once you confirm");
  assert.match(asked.description, /asks the user, in this app's own prompt/);
  assert.deepEqual(
    [asked.annotations.readOnlyHint, asked.annotations.openWorldHint],
    [false, true],
  );
  const discovered = await request("server/discover");
  assert.ok(discovered.instructions.includes(REPLY_PROMISE_ASKED));

  // An app that cannot ask: the call never sends, and the listing says so.
  const shown = await draftTool({ asks: false });
  assert.equal(shown.title, "Draft a reply");
  assert.equal(shown.annotations.readOnlyHint, true);
  const plain = await request("server/discover", {}, { asks: false });
  assert.ok(plain.instructions.includes(REPLY_PROMISE));

  // An app that draws the card: the yes is the press in the card, whatever
  // else the app says it can do.
  who.app = "ChatGPT";
  const inTheCard = await draftTool();
  assert.equal(inTheCard.title, "Draft a reply");
  assert.equal(inTheCard.annotations.readOnlyHint, true);
  const card = await request("server/discover");
  assert.ok(card.instructions.includes(REPLY_PROMISE));
});

test("the draft is put to the person in their app, and nothing is sent", async () => {
  const question = await draft();
  assert.equal(question.resultType, "input_required");
  assert.equal(question.content, undefined);
  assert.deepEqual(Object.keys(question.inputRequests), ["send"]);
  const asked = question.inputRequests.send;
  assert.equal(asked.method, "elicitation/create");
  assert.equal(
    asked.params.message,
    "Send this WhatsApp reply to Ana Torres?\n\nAna Torres wrote: “What time do you open?”",
  );
  // One box, open on the draft, that takes what a reply may be.
  assert.deepEqual(asked.params.requestedSchema.properties, {
    reply: {
      type: "string",
      minLength: 1,
      maxLength: 1000,
      default: DRAFT,
      title: "Reply",
      description: REPLY_BOX,
    },
  });
  // What goes out with the question is the draft's signed ticket.
  const opened = new ReplyTickets(SECRET).open(
    question.requestState,
    Date.now(),
  );
  assert.equal(opened.draft.chat, CHAT);
  assert.equal(opened.draft.person, "grant:g-1");
  assert.deepEqual(sends(), []);
  assert.ok(calls.every((call) => call.method === "GET"));
});

test("accepted, the reply leaves once, in the words the person left in the box", async () => {
  const question = await draft();
  const result = said(await answer(question, accept("We open at 9:30.")));
  assert.equal(result.state, "sent");
  assert.equal(result.sent, true);
  assert.equal(result.reply, "We open at 9:30.");
  assert.match(result.summary, /^Sent\./);

  const [send, ...more] = sends();
  assert.deepEqual(more, []);
  assert.equal(send.path, SEND_PATH);
  assert.equal(send.authorization, "Bearer the-persons-token");
  assert.deepEqual(send.body, {
    conversation_id: CHAT,
    text: "We open at 9:30.",
    idempotency_key: replyKey({
      team: TEAM,
      chat: CHAT,
      lastCustomerAtMs: new ReplyTickets(SECRET).open(
        question.requestState,
        Date.now(),
      ).draft.lastCustomerAtMs,
      text: "We open at 9:30.",
    }),
  });
  // The answer needed no second look at the chat: the ticket says it all.
  assert.equal(calls.filter((call) => call.to === "api").length, 2);
});

test("the box left as it opened sends the draft", async () => {
  const question = await draft();
  const result = said(await answer(question, { action: "accept" }));
  assert.equal(result.reply, DRAFT);
  assert.equal(sends()[0].body.text, DRAFT);
});

test("the same yes delivered twice is one reply", async () => {
  const question = await draft();
  await answer(question, accept(DRAFT));
  // The runtime answers a held key from its record.
  answers[SEND_PATH] = { body: { sent: true, duplicate: true } };
  const again = said(await answer(question, accept(DRAFT)));
  assert.equal(again.sent, true);
  assert.match(again.summary, /already been sent, so nothing was sent twice/);
  const [first, second] = sends();
  assert.equal(first.body.idempotency_key, second.body.idempotency_key);
});

test("declined, or closed, nothing is sent", async () => {
  for (const action of ["decline", "cancel"]) {
    const question = await draft();
    const result = said(await answer(question, { action }));
    assert.deepEqual(result, {
      state: "not_sent",
      sent: false,
      summary: REPLY_DECLINED,
    });
  }
  assert.deepEqual(sends(), []);
});

test("an answer needs the ticket its question went out with", async () => {
  const question = await draft();
  // No state, or a state that was never signed here: the app is asked again.
  for (const requestState of [undefined, "not-a-ticket"]) {
    const result = await draft({
      inputResponses: { send: accept(DRAFT) },
      ...(requestState ? { requestState } : {}),
    });
    if (requestState) {
      assert.deepEqual(
        [said(result).state, said(result).reason],
        ["not_sent", "refused"],
      );
    } else {
      assert.equal(result.resultType, "input_required");
    }
  }
  // Another connection's ticket is not this one's to send with.
  who.principal = "grant:g-2";
  const other = said(await answer(question, accept(DRAFT)));
  assert.deepEqual([other.state, other.reason], ["not_sent", "refused"]);
  assert.deepEqual(sends(), []);
});

test("an answer that comes too late sends nothing, and says to ask again", async () => {
  const lastCustomerAtMs = Date.now() - HOUR;
  const { ticket } = new ReplyTickets(SECRET).issue(
    { team: TEAM, person: "grant:g-1", chat: CHAT, lastCustomerAtMs },
    Date.now() - TICKET_LIFE_MS - 1_000,
  );
  const result = said(await answer({ requestState: ticket }, accept(DRAFT)));
  assert.deepEqual([result.state, result.reason], ["not_sent", "expired"]);
  assert.match(result.summary, /waited too long.*try again/);
  assert.deepEqual(sends(), []);
});

test("a yes that does not end in a send says which way it ended", async () => {
  const question = await draft();
  answers[SEND_PATH] = { status: 429, body: {} };
  const limited = said(await answer(question, accept(DRAFT)));
  assert.deepEqual(
    [limited.state, limited.sent, limited.reason],
    ["not_sent", false, "limit"],
  );
  assert.match(limited.summary, /^Nothing was sent\./);

  answers[SEND_PATH] = { throws: true };
  const unknown = said(await answer(question, accept(DRAFT)));
  assert.deepEqual([unknown.state, unknown.sent], ["unconfirmed", "unknown"]);
  assert.match(unknown.summary, /^It may or may not have been sent\./);
  assert.match(unknown.summary, /do not call this tool again/);
});

test("an empty box, or one too full, is no answer: the person is asked again", async () => {
  const question = await draft();
  for (const reply of ["", "x".repeat(1001)]) {
    const again = await answer(question, accept(reply));
    assert.equal(again.resultType, "input_required");
  }
  assert.deepEqual(sends(), []);
});

test("a chat that cannot be answered is said so, and nobody is asked", async () => {
  answers[`/whatsapp/chats/${CHAT}`] = { body: chatDetail(25 * HOUR) };
  const result = await draft();
  assert.equal(result.resultType, "complete");
  assert.deepEqual(
    [said(result).state, said(result).reason],
    ["cannot_reply", "window_closed"],
  );
});

test("an app that cannot ask gets the draft and the link, and one that draws the card gets the card", async () => {
  const handed = said(await draft({}, { asks: false }));
  assert.equal(handed.state, "draft_only");
  assert.equal(handed.draft, DRAFT);

  who.app = "ChatGPT";
  const result = await draft();
  assert.equal(said(result).state, "draft_shown");
  assert.equal(readReplyCardPayload(result).draft, DRAFT);
  assert.deepEqual(sends(), []);
});

test("the question's words fit what is known of the chat", () => {
  assert.equal(
    replyQuestion("", ""),
    "Send this WhatsApp reply to the customer?",
  );
  assert.equal(
    replyQuestion("", "  Hello\n there  "),
    "Send this WhatsApp reply to the customer?\n\nThe customer wrote: “Hello there”",
  );
  const long = replyQuestion("Ana", "x".repeat(400));
  assert.ok(long.endsWith("…”"));
  assert.ok(long.length < 340);
});

test("the log says how each step ended, and never the words or the ticket", async () => {
  const question = await draft({
    arguments: { chat: CHAT, text: "A private word." },
  });
  const again = { chat: CHAT, text: "A private word." };
  await draft({
    arguments: again,
    inputResponses: { send: { action: "decline" } },
    requestState: question.requestState,
  });
  await draft({
    arguments: again,
    inputResponses: { send: accept("A private word, changed.") },
    requestState: question.requestState,
  });
  assert.deepEqual(
    lines.map((line) => line.outcome),
    ["reply_draft_prompt", "reply_declined", "reply_sent"],
  );
  const written = JSON.stringify(lines);
  assert.ok(!written.includes("private"));
  assert.ok(!written.includes(question.requestState));
});
