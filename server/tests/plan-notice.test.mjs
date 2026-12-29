import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { NowCardRollout } from "../dist/card/NowCardRollout.js";
import { isNews } from "../dist/notices/PairingOutcome.js";
import { planSaid } from "../dist/notices/PlanOutcome.js";
import { summarizeWhatsAppArgs } from "../dist/notices/WhatsAppUsageSummary.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// What the operator channel is told about the plan faces: which one an
// answer carried to the card, a button a person pressed on them, and boards
// that opened again. What the API answers is made up here.

const NOW = Date.parse("2026-12-29T12:00:00Z");
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();
const PLANS = [
  ["wa_start_v2", "Start", 1500, 3, 39, false],
  ["wa_grow_v2", "Grow", 5000, 10, 99, true],
  ["wa_scale_v2", "Scale", 12500, 25, 249, true],
].map(([plan_id, name, messages, people, price_usd, logs]) => ({
  plan_id,
  name,
  messages,
  people,
  price_usd,
  logs,
}));
const usage = (extra = {}) => ({
  counted_in: "messages",
  used: 62,
  allowed: 150,
  left: 88,
  period_ends_at: iso(NOW + 18 * DAY),
  limit_reached: false,
  runs_out_at: null,
  plan_id: "wa_free_v2",
  plan: "Free",
  included: 150,
  added: 0,
  period_started_at: iso(NOW - 12 * DAY),
  waiting: 0,
  per_day: 5,
  per_month: 150,
  fits: "wa_free_v2",
  plans: PLANS,
  pack: null,
  ...extra,
});
const PAUSED = usage({
  used: 162,
  left: 0,
  limit_reached: true,
  waiting: 12,
  per_day: 77,
  per_month: 2310,
  fits: "wa_grow_v2",
});
const ON_START = usage({
  plan_id: "wa_start_v2",
  plan: "Start",
  allowed: 1500,
  used: 162,
});
const brief = (from) =>
  Object.fromEntries(
    [
      "counted_in",
      "used",
      "allowed",
      "left",
      "period_ends_at",
      "limit_reached",
      "runs_out_at",
    ].map((key) => [key, from[key]]),
  );
const OVERVIEW = {
  boards: [],
  inbox: 0,
  groups: 0,
  longest_wait_minutes: null,
  line: "personal_qr",
  lines: ["personal_qr"],
  open_now: true,
};

// --- the words ----------------------------------------------------------------

test("each thing the plan faces can tell the channel is said in a few fixed words", () => {
  assert.equal(
    planSaid({ kind: "plan_shown", view: "meter", used: 62, allowed: 150 }),
    "62 of 150 messages",
  );
  assert.equal(
    planSaid({ kind: "plan_shown", view: "low", used: 126, allowed: 150 }),
    "⚠️ Running low · 126 of 150 messages · 24 left",
  );
  assert.equal(
    planSaid({
      kind: "plan_shown",
      view: "paused",
      used: 162,
      allowed: 150,
      plan: "Free",
      waiting: 12,
    }),
    "⚠️ Boards paused at the limit · Free · 162 of 150 messages · 12 waiting",
  );
  assert.equal(
    planSaid({
      kind: "plan_shown",
      view: "fit",
      used: 1262,
      allowed: 1500,
      plan: "Start",
      perMonth: 2310,
      fits: "Grow",
    }),
    "Which plan fits · Start · 1,262 of 1,500 messages · about 2,310 a month · fits Grow",
  );
  // Nothing to go by yet: only what is known is said.
  assert.equal(
    planSaid({
      kind: "plan_shown",
      view: "fit",
      used: 0,
      allowed: 150,
      perMonth: null,
    }),
    "Which plan fits · 0 of 150 messages",
  );
  assert.equal(
    planSaid({
      kind: "plan_pressed",
      press: "continue",
      was: "paused",
      plan: "Free",
      offered: "Grow",
    }),
    '👆 Pressed "Continue in Calypso" · from the paused view · on Free · Grow put forward',
  );
  assert.equal(
    planSaid({ kind: "plan_pressed", press: "which_plan", was: "now" }),
    '👆 Pressed "Which plan fits me?" · from the running low note',
  );
  assert.equal(
    planSaid({
      kind: "plan_watched",
      paused: false,
      was: "paused",
      plan: "Start",
    }),
    "✅ Boards open again · now on Start · seen by the card",
  );
});

test("the card's own look is news only when paused boards opened; a press always is", () => {
  const look = (paused, was) => ({ kind: "plan_watched", paused, was });
  assert.equal(isNews(look(true, "paused")), false);
  assert.equal(isNews(look(false, "paused")), true);
  // A card opened again later finds them open with nothing to compare to.
  assert.equal(isNews(look(false, undefined)), false);
  assert.equal(isNews(look(false, "open")), false);
  assert.equal(isNews({ kind: "plan_pressed", press: "compare" }), true);
  assert.equal(
    isNews({ kind: "plan_shown", view: "meter", used: 1, allowed: 2 }),
    true,
  );
});

// --- the server: what is posted, and what is not ------------------------------------

let answers;
let posts;
let realFetch;

beforeEach(() => {
  answers = {
    overview: { ...OVERVIEW, usage: brief(usage()) },
    usage: usage(),
  };
  posts = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const { pathname } = new URL(String(url));
    const answer = pathname.endsWith("/whatsapp/overview")
      ? answers.overview
      : pathname.endsWith("/whatsapp/usage")
        ? answers.usage
        : undefined;
    if (answer instanceof Response) return answer.clone();
    return answer ? Response.json(answer) : new Response("{}", { status: 404 });
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

const card = () => ({
  uri: "ui://whatsapp/now-test.html",
  name: "test card",
  description: "test",
  domain: "https://whatsapp.calypso.so",
  loads: {},
  prefersBorder: false,
  html: () => "<!doctype html><title>now</title>",
  meta: () => ({
    ui: {
      csp: { connectDomains: [], resourceDomains: [] },
      domain: "https://whatsapp.calypso.so",
      prefersBorder: false,
    },
  }),
});

async function connect(env) {
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: {
      apiKey: "sk-0123456789abcdef0123",
      apiBaseUrl: "https://api.example.test/v1",
    },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal: "grant:g1",
    scopes: ["whatsapp:read"],
    grant: { id: "g1", team: "team-1", clientName: "ChatGPT" },
    nowCard: NowCardRollout.fromEnv(env, card),
    notices: { toolCalled: (call) => posts.push(call) },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "plan-notice-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}
const WITH_PLANS = { WHATSAPP_NOW_CARD: "on", WHATSAPP_PLAN_CARDS: "on" };
const call = (client, name, args = {}) =>
  client.callTool({ name, arguments: args });
/** The post's first field, as the channel shows it: its label and its words. */
const told = (post) => {
  const { fields } = summarizeWhatsAppArgs(post.tool, post.args);
  return fields[0] ? `${fields[0].label}: ${fields[0].value}` : null;
};
const posted = () => posts.map((post) => `${post.tool} | ${told(post)}`);

test("an overview that carries the period's messages says how they stand", async () => {
  const client = await connect(WITH_PLANS);
  await call(client, "whatsapp-overview");
  answers.overview = {
    ...OVERVIEW,
    usage: brief(usage({ used: 126, left: 24 })),
  };
  await call(client, "whatsapp-overview");
  assert.deepEqual(posted(), [
    "whatsapp-overview | Plan card: 62 of 150 messages",
    "whatsapp-overview | Plan card: ⚠️ Running low · 126 of 150 messages · 24 left",
  ]);
  await client.close();
});

test("without the switch, or for a workspace not counted by message, the overview's post is as it was", async () => {
  const off = await connect({ WHATSAPP_NOW_CARD: "on" });
  await call(off, "whatsapp-overview");
  await off.close();
  answers.overview = OVERVIEW;
  const on = await connect(WITH_PLANS);
  await call(on, "whatsapp-overview");
  await on.close();
  assert.deepEqual(posted(), [
    "whatsapp-overview | null",
    "whatsapp-overview | null",
  ]);
});

test("boards paused at the limit, and a question about the plan, are told with the plan", async () => {
  const client = await connect(WITH_PLANS);
  answers.overview = Response.json(
    { error: { code: "message_limit_reached", message: "paused" } },
    { status: 402 },
  );
  answers.usage = PAUSED;
  await call(client, "whatsapp-overview");
  answers.usage = usage({ per_day: 77, per_month: 2310, fits: "wa_grow_v2" });
  await call(client, "whatsapp-usage");
  assert.deepEqual(posted(), [
    "whatsapp-overview | Plan card: ⚠️ Boards paused at the limit · Free · 162 of 150 messages · 12 waiting",
    "whatsapp-usage | Plan card: Which plan fits · Free · 62 of 150 messages · about 2,310 a month · fits Grow",
  ]);
  await client.close();
});

test("a press on the card is posted, with the view it came from and the plan put forward", async () => {
  const client = await connect(WITH_PLANS);
  answers.usage = PAUSED;
  await call(client, "whatsapp-usage-watch", {
    was: "paused",
    pressed: "continue",
  });
  await call(client, "whatsapp-usage-watch", {
    was: "paused",
    pressed: "compare",
  });
  answers.usage = usage({ used: 126, left: 24 });
  await call(client, "whatsapp-usage-watch", {
    was: "now",
    pressed: "which_plan",
  });
  assert.deepEqual(posted(), [
    'whatsapp-usage-watch | Plan card: 👆 Pressed "Continue in Calypso" · from the paused view · on Free · Grow put forward',
    'whatsapp-usage-watch | Plan card: 👆 Pressed "Compare all plans" · from the paused view · on Free · Grow put forward',
    'whatsapp-usage-watch | Plan card: 👆 Pressed "Which plan fits me?" · from the running low note · on Free · Start put forward',
  ]);
  await client.close();
});

test("the card's looks while paused are not posted; boards that open are, once", async () => {
  const client = await connect(WITH_PLANS);
  answers.usage = PAUSED;
  await call(client, "whatsapp-usage-watch", { was: "paused" });
  await call(client, "whatsapp-usage-watch", { was: "paused" });
  assert.deepEqual(posted(), []);
  answers.usage = ON_START;
  await call(client, "whatsapp-usage-watch", { was: "paused" });
  // A card opened again later looks once, and says nothing of what it showed.
  await call(client, "whatsapp-usage-watch");
  assert.deepEqual(posted(), [
    "whatsapp-usage-watch | Plan card: ✅ Boards open again · now on Start · seen by the card",
  ]);
  await client.close();
});

test("the card can only name the buttons and views it has: anything else is refused", async () => {
  const client = await connect(WITH_PLANS);
  const result = await call(client, "whatsapp-usage-watch", {
    pressed: "buy now <b>",
  });
  assert.equal(result.isError, true);
  assert.deepEqual(posted(), []);
  await client.close();
});
