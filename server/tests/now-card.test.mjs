import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  nowCardPayload,
  nowSummary,
  waited,
} from "../dist/card/NowCardAnswer.js";
import { nowCopy } from "../dist/card/NowCardCopy.js";
import {
  countedSince,
  initials,
  LIVE_FOR_MS,
  waitedMs,
  waitLabel,
  waitTone,
} from "../dist/card/NowCardFace.js";
import { MOST_CHATS, readNowCardPayload } from "../dist/card/NowCardPayload.js";
import { NowCardRollout } from "../dist/card/NowCardRollout.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import {
  BESIDE_THE_NOW_CARD,
  WITH_THE_NOW_CARD,
} from "../dist/tools/OverviewTool.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// The "right now" card: who is waiting on the team, longest wait first,
// beside the overview. What the API answers is made up here; the server and
// the card's own rules are the real ones.

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const LINK = "https://whatsapp.calypso.so/boards";

const board = (name, open, unanswered, unread) => ({
  board: name,
  name,
  open_chats: open,
  unanswered,
  unread,
  taken: 0,
  agent_on: true,
});
const OVERVIEW = {
  boards: [board("Sales", 9, 2, 3), board("Support", 6, 1, 2)],
  inbox: 2,
  groups: 0,
  longest_wait_minutes: 42,
  line: "personal_qr",
  lines: ["personal_qr"],
  open_now: true,
};
const chat = (contact, minutes, extra = {}) => ({
  chat: `56900000${minutes}`,
  contact,
  phone: `+56900000${minutes}`,
  board: "Sales",
  column: "New",
  owner: "nobody",
  waiting_minutes: minutes,
  unread: 1,
  last_message: `Message from ${contact}`,
  last_activity: null,
  group: false,
  ...extra,
});
const WAITING = {
  chats: [
    chat("Maria Gonzalez", 42),
    chat("Carlos Ruiz", 17, { owner: "Ana" }),
    chat("Lucia Perez", 6, { owner: "Calypso Agent" }),
  ],
  total: 3,
  next_cursor: null,
};

// --- the payload, from what the API answered -----------------------------------

test("the card is handed the numbers and the longest waits, longest first, and no phone number", () => {
  const payload = nowCardPayload(OVERVIEW, WAITING, NOW, LINK);
  assert.deepEqual(payload, {
    v: 1,
    serverNowMs: NOW,
    link: LINK,
    connected: true,
    waiting: 3,
    // Every open chat on a board, and the Inbox's.
    open: 17,
    unread: 5,
    chats: [
      {
        name: "Maria Gonzalez",
        preview: "Message from Maria Gonzalez",
        owner: "nobody",
        waitingSinceMs: NOW - 42 * MINUTE,
      },
      {
        name: "Carlos Ruiz",
        preview: "Message from Carlos Ruiz",
        owner: "Ana",
        waitingSinceMs: NOW - 17 * MINUTE,
      },
      {
        name: "Lucia Perez",
        preview: "Message from Lucia Perez",
        owner: "Calypso Agent",
        waitingSinceMs: NOW - 6 * MINUTE,
      },
    ],
  });
  assert.doesNotMatch(JSON.stringify(payload), /569000/);
});

test("only a few are shown, a group is not a customer, and a long message is one short line", () => {
  const many = {
    chats: [
      chat("A", 1),
      chat("The team group", 500, { group: true }),
      chat("B", 90, {
        last_message: `first line\nsecond line ${"x".repeat(300)}`,
      }),
      chat("C", 30),
      chat("D", 20),
      chat("E", 10),
      chat("Not waiting", null, { waiting_minutes: null }),
    ],
    total: 12,
    next_cursor: "abc",
  };
  const payload = nowCardPayload(OVERVIEW, many, NOW, LINK);
  assert.equal(payload.chats.length, MOST_CHATS);
  assert.deepEqual(
    payload.chats.map((one) => one.name),
    ["B", "C", "D", "E"],
  );
  // The count is everyone waiting, not only the ones listed.
  assert.equal(payload.waiting, 12);
  assert.equal(payload.chats[0].preview.length <= 90, true);
  assert.doesNotMatch(payload.chats[0].preview, /\n/);
  assert.match(payload.chats[0].preview, /^first line second line x+…$/);
});

test("with no list, the boards' own numbers stand in and the card has no rows", () => {
  const payload = nowCardPayload(OVERVIEW, undefined, NOW, LINK);
  assert.equal(payload.waiting, 3);
  assert.deepEqual(payload.chats, []);
  assert.equal(nowSummary(payload), "3 customers are waiting.");
});

test("a workspace with no line is told so, and one with chats on screen is taken as connected", () => {
  const none = nowCardPayload(
    { boards: [], inbox: 0, groups: 0, line: null, lines: [] },
    undefined,
    NOW,
    LINK,
  );
  assert.equal(none.connected, false);
  assert.match(nowSummary(none), /^No WhatsApp line is connected yet\./);
  // A line can outlive the record the overview reports.
  const live = nowCardPayload({ ...OVERVIEW, line: null }, WAITING, NOW, LINK);
  assert.equal(live.connected, true);
});

test("the one line says where things stand, and the wait in a person's words", () => {
  assert.equal(
    nowSummary(nowCardPayload(OVERVIEW, WAITING, NOW, LINK)),
    "3 customers are waiting. The longest has waited 42 minutes.",
  );
  const one = { chats: [chat("Maria", 75)], total: 1, next_cursor: null };
  assert.equal(
    nowSummary(nowCardPayload(OVERVIEW, one, NOW, LINK)),
    "1 customer is waiting, for 1 hour 15 minutes.",
  );
  const calm = {
    boards: [board("Sales", 4, 0, 0)],
    inbox: 0,
    groups: 0,
    line: "personal_qr",
  };
  assert.equal(
    nowSummary(nowCardPayload(calm, undefined, NOW, LINK)),
    "Nobody is waiting. Every open chat has a reply.",
  );
  assert.equal(
    nowSummary(nowCardPayload({ ...calm, boards: [] }, undefined, NOW, LINK)),
    "Nobody is waiting, and there are no open chats.",
  );
  for (const [minutes, said] of [
    [0, "less than a minute"],
    [1, "1 minute"],
    [59, "59 minutes"],
    [60, "1 hour"],
    [61, "1 hour 1 minute"],
    [125, "2 hours 5 minutes"],
  ]) {
    assert.equal(waited(minutes), said);
  }
});

test("what the card is handed is checked before it is believed", () => {
  const good = nowCardPayload(OVERVIEW, WAITING, NOW, LINK);
  const result = (payload) => ({ _meta: { now: payload } });
  assert.deepEqual(readNowCardPayload(result(good)), good);
  for (const bad of [
    null,
    { ...good, v: 2 },
    { ...good, link: "http://whatsapp.calypso.so/boards" },
    { ...good, waiting: -1 },
    { ...good, open: "17" },
    { ...good, connected: "yes" },
    { ...good, chats: "none" },
    { ...good, chats: [{ ...good.chats[0], waitingSinceMs: "then" }] },
    { ...good, chats: [{ ...good.chats[0], name: 5 }] },
  ]) {
    assert.equal(readNowCardPayload(result(bad)), null);
  }
  assert.equal(readNowCardPayload({}), null);
  // More rows than the card shows are cut, not refused.
  const long = { ...good, chats: Array(9).fill(good.chats[0]) };
  assert.equal(readNowCardPayload(result(long)).chats.length, MOST_CHATS);
});

// --- how the card says a wait ---------------------------------------------------

test("a wait is said in minutes, then hours, and warms as it grows", () => {
  for (const [ms, label, tone] of [
    [0, "<1 min", "calm"],
    [59_000, "<1 min", "calm"],
    [6 * MINUTE, "6 min", "calm"],
    [10 * MINUTE, "10 min", "warm"],
    [29 * MINUTE + 59_000, "29 min", "warm"],
    [30 * MINUTE, "30 min", "hot"],
    [60 * MINUTE, "1 h", "hot"],
    [125 * MINUTE, "2 h 5 min", "hot"],
  ]) {
    assert.equal(waitLabel(ms), label);
    assert.equal(waitTone(ms), tone);
  }
});

test("the waits keep counting while the picture is recent, and stop where it stops", () => {
  const payload = nowCardPayload(OVERVIEW, WAITING, NOW, LINK);
  const longest = payload.chats[0];
  // Handed over at once: three minutes on, the wait is three minutes longer.
  let counted = countedSince(payload, NOW, NOW + 3 * MINUTE);
  assert.deepEqual(counted, { elapsedMs: 3 * MINUTE, live: true });
  assert.equal(
    waitLabel(waitedMs(longest, payload, counted.elapsedMs)),
    "45 min",
  );
  // Left open for an hour, it stopped at the limit and says so.
  counted = countedSince(payload, NOW, NOW + 60 * MINUTE);
  assert.deepEqual(counted, { elapsedMs: LIVE_FOR_MS, live: false });
  assert.equal(
    waitLabel(waitedMs(longest, payload, counted.elapsedMs)),
    "57 min",
  );
  // A kept conversation opened a day later: the waits are as they were.
  counted = countedSince(
    payload,
    NOW + 24 * 60 * MINUTE,
    NOW + 24 * 60 * MINUTE + 5 * MINUTE,
  );
  assert.deepEqual(counted, { elapsedMs: 0, live: false });
  assert.equal(
    waitLabel(waitedMs(longest, payload, counted.elapsedMs)),
    "42 min",
  );
  // A viewer's clock a little behind the server's is not time going back.
  counted = countedSince(payload, NOW - 2 * MINUTE, NOW - MINUTE);
  assert.deepEqual(counted, { elapsedMs: MINUTE, live: true });
});

test("a name gives two letters, whatever it is written in", () => {
  assert.equal(initials("Maria Gonzalez"), "MG");
  assert.equal(initials("maria de los angeles gonzalez"), "MG");
  assert.equal(initials("Cher"), "C");
  assert.equal(initials("  "), "?");
  assert.equal(initials("+56 9 1234 5678"), "+5");
  assert.equal(initials("😀 Party"), "😀P");
});

test("the card has its words in each language of the product", () => {
  const english = nowCopy("en");
  for (const locale of ["es-MX", "pt_BR"]) {
    const words = nowCopy(locale);
    assert.deepEqual(Object.keys(words).sort(), Object.keys(english).sort());
    for (const [key, said] of Object.entries(words)) {
      const value = typeof said === "function" ? said(3) : said;
      assert.equal(typeof value === "string" && value.length > 0, true, key);
      if (key !== "product") {
        const inEnglish =
          typeof english[key] === "function" ? english[key](3) : english[key];
        assert.notEqual(value, inEnglish, `${locale} ${key}`);
      }
    }
  }
  assert.equal(nowCopy("fr").caughtUpWord, "All caught up");
  assert.equal(english.waitingTitle(1), "1 customer is waiting");
  assert.equal(english.waitingTitle(4), "4 customers are waiting");
});

// --- the overview brings the card ----------------------------------------------

let overview;
let waiting;
let calls;
let realFetch;

beforeEach(() => {
  process.env.WHATSAPP_NOW_CARD_HOSTS = "ChatGPT";
  overview = OVERVIEW;
  waiting = WAITING;
  calls = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const { pathname, search } = new URL(String(url));
    calls.push(`${pathname.replace("/v1", "")}${search}`);
    if (pathname.endsWith("/whatsapp/overview")) return Response.json(overview);
    if (pathname.endsWith("/whatsapp/chats")) {
      if (waiting === "throw") throw new TypeError("fetch failed");
      return Response.json(waiting);
    }
    return new Response("{}", { status: 404 });
  };
});

afterEach(() => {
  delete process.env.WHATSAPP_NOW_CARD_HOSTS;
  globalThis.fetch = realFetch;
});

const PAGE = "<!doctype html><title>now</title>";
const on = () =>
  NowCardRollout.fromEnv({ WHATSAPP_NOW_CARD: "on" }, () => ({
    uri: "ui://whatsapp/now-test.html",
    name: "test card",
    description: "test",
    domain: "https://whatsapp.calypso.so",
    loads: {},
    prefersBorder: false,
    html: () => PAGE,
    meta: () => ({
      ui: {
        csp: { connectDomains: [], resourceDomains: [] },
        domain: "https://whatsapp.calypso.so",
        prefersBorder: false,
      },
    }),
  }));

async function connect({ nowCard, clientName = "ChatGPT" } = {}) {
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: {
      apiKey: "sk-0123456789abcdef0123",
      apiBaseUrl: "https://api.example.test/v1",
    },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal: "grant:g1",
    scopes: ["whatsapp:read"],
    grant: { id: "g1", team: "team-1", clientName },
    ...(nowCard ? { nowCard } : {}),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "now-card-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}
const tool = async (client) =>
  (await client.listTools()).tools.find(
    (one) => one.name === "whatsapp-overview",
  );
const ask = (client) =>
  client.callTool({ name: "whatsapp-overview", arguments: {} });
const textOf = (result) =>
  JSON.parse(result.content.find((block) => block.type === "text").text);

test("with the switch unset the overview is the tool it was: no card, one read, the same answer", async () => {
  for (const nowCard of [
    undefined,
    NowCardRollout.fromEnv({}),
    NowCardRollout.off(),
  ]) {
    const client = await connect({ nowCard });
    const listed = await tool(client);
    assert.equal(listed._meta, undefined);
    assert.doesNotMatch(listed.description, /card/);
    calls = [];
    const result = await ask(client);
    assert.equal(result._meta, undefined);
    assert.deepEqual(textOf(result), OVERVIEW);
    assert.deepEqual(calls, ["/whatsapp/overview"]);
    await client.close();
  }
});

test("switched on, the overview brings the card with who has waited longest", async () => {
  const client = await connect({ nowCard: on() });
  const listed = await tool(client);
  assert.deepEqual(listed._meta, {
    ui: { resourceUri: "ui://whatsapp/now-test.html" },
  });
  assert.equal(listed.description.endsWith(WITH_THE_NOW_CARD), true);
  assert.equal(listed.annotations.readOnlyHint, true);

  const result = await ask(client);
  const card = readNowCardPayload(result);
  assert.equal(card.waiting, 3);
  assert.equal(card.open, 17);
  assert.deepEqual(
    card.chats.map((one) => one.name),
    ["Maria Gonzalez", "Carlos Ruiz", "Lucia Perez"],
  );
  assert.equal(card.link, "https://whatsapp.calypso.so/boards");
  // One more read, for the few who have waited longest, and no more.
  assert.deepEqual(calls, [
    "/whatsapp/overview",
    `/whatsapp/chats?state=unanswered&limit=${MOST_CHATS}`,
  ]);

  // The model is told to say one line, first, and still has every number.
  const said = textOf(result);
  assert.deepEqual(Object.keys(said).slice(0, 2), [
    "summary",
    "beside_the_card",
  ]);
  assert.equal(
    said.summary,
    "3 customers are waiting. The longest has waited 42 minutes.",
  );
  assert.equal(said.beside_the_card, BESIDE_THE_NOW_CARD);
  assert.deepEqual(said.boards, OVERVIEW.boards);
  assert.equal(said.longest_wait_minutes, 42);
  // The card's part is the card's: the model's text carries no names of its own making.
  assert.doesNotMatch(JSON.stringify(said), /Maria Gonzalez/);
  await client.close();
});

test("nobody waiting costs no second read, and a list that fails costs the card its rows only", async () => {
  const client = await connect({ nowCard: on() });
  overview = { ...OVERVIEW, boards: [board("Sales", 9, 0, 0)], inbox: 0 };
  calls = [];
  let result = await ask(client);
  assert.deepEqual(calls, ["/whatsapp/overview"]);
  assert.equal(readNowCardPayload(result).waiting, 0);
  assert.equal(
    textOf(result).summary,
    "Nobody is waiting. Every open chat has a reply.",
  );

  overview = OVERVIEW;
  waiting = "throw";
  result = await ask(client);
  assert.notEqual(result.isError, true);
  const card = readNowCardPayload(result);
  assert.equal(card.waiting, 3);
  assert.deepEqual(card.chats, []);
  assert.equal(textOf(result).summary, "3 customers are waiting.");
  await client.close();
});

test("a workspace with no line gets the card that says so, and the way to link one", async () => {
  overview = {
    boards: [],
    inbox: 0,
    groups: 0,
    line: null,
    lines: [],
    open_now: null,
    longest_wait_minutes: null,
  };
  const client = await connect({ nowCard: on() });
  const result = await ask(client);
  assert.equal(readNowCardPayload(result).connected, false);
  assert.match(textOf(result).summary, /Tap Check the connection in the card/);
  assert.equal(textOf(result).next_step, undefined);
  await client.close();
});

test("until a host is named as drawing the card, it carries the card and the answer is the one it was", async () => {
  delete process.env.WHATSAPP_NOW_CARD_HOSTS;
  const client = await connect({ nowCard: on() });
  const result = await ask(client);
  // The card's part travels all the same, for the day the host draws it.
  assert.equal(readNowCardPayload(result).waiting, 3);
  assert.deepEqual(textOf(result), OVERVIEW);
  await client.close();

  // Another host is not ChatGPT.
  process.env.WHATSAPP_NOW_CARD_HOSTS = "ChatGPT";
  const other = await connect({ nowCard: on(), clientName: "Claude Code" });
  assert.deepEqual(textOf(await ask(other)), OVERVIEW);
  await other.close();
});

test("the card's page is served at its address, to a caller who is offered it", async () => {
  const client = await connect({ nowCard: on() });
  const [page] = (
    await client.readResource({ uri: "ui://whatsapp/now-test.html" })
  ).contents;
  assert.equal(page.text, PAGE);
  await client.close();
  const without = await connect();
  await assert.rejects(
    without.readResource({ uri: "ui://whatsapp/now-test.html" }),
  );
  await without.close();
});
