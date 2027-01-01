import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CardNumbers } from "../dist/card/CardNumbers.js";
import { CardTimes } from "../dist/card/CardTimes.js";
import { nowCardPayload } from "../dist/card/NowCardAnswer.js";
import { readNowCardPayload } from "../dist/card/NowCardPayload.js";
import { NowCardRollout } from "../dist/card/NowCardRollout.js";
import {
  planCardPayload,
  planSummary,
  usageMeter,
} from "../dist/card/PlanCardAnswer.js";
import { planCopy } from "../dist/card/PlanCardCopy.js";
import {
  daysObserved,
  messagesLeft,
  meterShare,
  nextPlanFace,
  planMark,
  planToOffer,
  runningLow,
  shouldWatch,
  WATCH_FOR_MS,
} from "../dist/card/PlanCardFace.js";
import {
  readPlanCardPayload,
  readUsageMeter,
} from "../dist/card/PlanCardPayload.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { BESIDE_THE_PLAN_CARD } from "../dist/tools/PlanStanding.js";
import { WITH_THE_PLAN_CARD } from "../dist/tools/UsageTool.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// The plan faces: the period's messages on the "right now" card, boards
// paused at the limit, which plan fits, and boards open again. What the API
// answers is made up here; the server and the card's own rules are the real
// ones.

const NOW = Date.parse("2026-12-29T12:00:00Z");
const DAY = 86_400_000;
const LINK = "https://whatsapp.calypso.so/project/billing/whatsapp";
const iso = (ms) => new Date(ms).toISOString();

const PLANS = [
  {
    plan_id: "wa_start_v2",
    name: "Start",
    messages: 1500,
    people: 3,
    price_usd: 39,
    logs: false,
  },
  {
    plan_id: "wa_grow_v2",
    name: "Grow",
    messages: 5000,
    people: 10,
    price_usd: 99,
    logs: true,
  },
  {
    plan_id: "wa_scale_v2",
    name: "Scale",
    messages: 12500,
    people: 25,
    price_usd: 249,
    logs: true,
  },
];

/** The API's usage answer for a Free workspace, twelve days into its period. */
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
const brief = (from) => ({
  counted_in: from.counted_in,
  used: from.used,
  allowed: from.allowed,
  left: from.left,
  period_ends_at: from.period_ends_at,
  limit_reached: from.limit_reached,
  runs_out_at: from.runs_out_at,
});

const OVERVIEW = {
  boards: [
    {
      board: "Sales",
      name: "Sales",
      open_chats: 9,
      unanswered: 0,
      unread: 0,
      taken: 0,
      agent_on: true,
    },
  ],
  inbox: 0,
  groups: 0,
  longest_wait_minutes: null,
  line: "personal_qr",
  lines: ["personal_qr"],
  open_now: true,
};

// --- the meter on the "right now" faces ---------------------------------------

test("the meter is the period's messages, only for a workspace counted by message", () => {
  const low = usage({
    used: 126,
    left: 24,
    runs_out_at: iso(NOW + 2 * DAY),
  });
  assert.deepEqual(usageMeter({ ...OVERVIEW, usage: brief(low) }), {
    used: 126,
    allowed: 150,
    runsOutAtMs: NOW + 2 * DAY,
  });
  assert.equal(usageMeter(OVERVIEW), undefined);
  assert.equal(usageMeter({ ...OVERVIEW, usage: null }), undefined);
  assert.equal(
    usageMeter({
      ...OVERVIEW,
      usage: { ...brief(low), counted_in: "ai_conversations" },
    }),
    undefined,
  );
});

test("the card's payload carries the meter, and a card reads it back; without one it is the payload it was", () => {
  const meter = { used: 126, allowed: 150, runsOutAtMs: NOW + 2 * DAY };
  const without = nowCardPayload(OVERVIEW, undefined, NOW, LINK);
  assert.equal("usage" in without, false);
  const payload = nowCardPayload(OVERVIEW, undefined, NOW, LINK, meter);
  assert.deepEqual(payload, { ...without, usage: meter });
  assert.deepEqual(readNowCardPayload({ _meta: { now: payload } }), payload);
  // A meter the card cannot read costs the line, never the card.
  assert.deepEqual(
    readNowCardPayload({ _meta: { now: { ...payload, usage: { used: -1 } } } }),
    without,
  );
  assert.equal(readUsageMeter({ used: 1, allowed: 2, runsOutAtMs: 0 }), null);
});

test("the meter says so once few messages are left, and not when none are", () => {
  const meter = (used) => ({ used, allowed: 150, runsOutAtMs: null });
  assert.equal(runningLow(meter(119)), false);
  assert.equal(runningLow(meter(120)), true);
  assert.equal(runningLow(meter(149)), true);
  // At the limit the boards are paused: that is the paused face's to say.
  assert.equal(runningLow(meter(150)), false);
  assert.equal(messagesLeft(meter(126)), 24);
  assert.equal(messagesLeft(meter(162)), 0);
  assert.equal(meterShare(meter(162)), 1);
  assert.equal(meterShare({ used: 5, allowed: 0, runsOutAtMs: null }), 0);
});

// --- the plan's standing, from what the API answered -----------------------------

test("the plan faces are handed the standing as the API gave it, and read it back", () => {
  const payload = planCardPayload(PAUSED, NOW, LINK);
  assert.deepEqual(payload, {
    v: 1,
    serverNowMs: NOW,
    link: LINK,
    paused: true,
    planId: "wa_free_v2",
    plan: "Free",
    used: 162,
    allowed: 150,
    waiting: 12,
    periodStartedAtMs: NOW - 12 * DAY,
    periodEndsAtMs: NOW + 18 * DAY,
    perDay: 77,
    perMonth: 2310,
    fits: "wa_grow_v2",
    plans: [
      {
        id: "wa_start_v2",
        name: "Start",
        messages: 1500,
        people: 3,
        priceUsd: 39,
        logs: false,
      },
      {
        id: "wa_grow_v2",
        name: "Grow",
        messages: 5000,
        people: 10,
        priceUsd: 99,
        logs: true,
      },
      {
        id: "wa_scale_v2",
        name: "Scale",
        messages: 12500,
        people: 25,
        priceUsd: 249,
        logs: true,
      },
    ],
    pack: null,
  });
  assert.deepEqual(readPlanCardPayload({ _meta: { plan: payload } }), payload);
  assert.equal(readPlanCardPayload({ _meta: {} }), null);
  assert.equal(
    readPlanCardPayload({ _meta: { plan: { ...payload, v: 2 } } }),
    null,
  );
  assert.equal(
    readPlanCardPayload({
      _meta: { plan: { ...payload, link: "http://example.test" } },
    }),
    null,
  );
});

test("a workspace not counted by message has no plan faces", () => {
  assert.equal(
    planCardPayload(usage({ counted_in: "ai_conversations" }), NOW, LINK),
    undefined,
  );
  assert.equal(planCardPayload({}, NOW, LINK), undefined);
});

test("a pack travels only where the plan may add one", () => {
  const paid = planCardPayload(
    usage({
      plan_id: "wa_start_v2",
      plan: "Start",
      pack: { messages: 1500, price_usd: 39 },
    }),
    NOW,
    LINK,
  );
  assert.deepEqual(paid.pack, { messages: 1500, priceUsd: 39 });
  assert.equal(planCardPayload(usage(), NOW, LINK).pack, null);
});

test("the one line to say: paused, standing, and the plan a pace fits", () => {
  assert.equal(
    planSummary(planCardPayload(PAUSED, NOW, LINK)),
    "The boards are paused: all 150 messages in the Free plan are used. 12 messages are saved and waiting. Nothing is lost. They open again on January 16, or at once on a bigger plan.",
  );
  assert.equal(
    planSummary(planCardPayload(usage(), NOW, LINK)),
    "62 of 150 messages are used this period. At about 150 messages a month, the plan fits.",
  );
  assert.equal(
    planSummary(
      planCardPayload(
        usage({ per_day: 77, per_month: 2310, fits: "wa_grow_v2" }),
        NOW,
        LINK,
      ),
    ),
    "62 of 150 messages are used this period. At about 2,310 messages a month, Grow is the plan that fits.",
  );
  assert.equal(
    planSummary(
      planCardPayload(
        usage({ used: 0, per_day: null, per_month: null, fits: null }),
        NOW,
        LINK,
      ),
    ),
    "0 of 150 messages are used this period.",
  );
});

// --- how the card reads the plan ------------------------------------------------

test("each plan is marked against the workspace's own pace, and one is put forward", () => {
  const payload = planCardPayload(PAUSED, NOW, LINK);
  assert.deepEqual(
    payload.plans.map((plan) => planMark(plan, payload)),
    ["small", "fits", "none"],
  );
  assert.equal(planToOffer(payload).name, "Grow");
  assert.equal(daysObserved(payload), 12);

  // No pace yet: nothing is called too small, and the next plan up is offered.
  const fresh = planCardPayload(
    usage({ used: 0, per_day: null, per_month: null, fits: null }),
    NOW,
    LINK,
  );
  assert.deepEqual(
    fresh.plans.map((plan) => planMark(plan, fresh)),
    ["none", "none", "none"],
  );
  assert.equal(planToOffer(fresh).name, "Start");

  // On Start, with a pace Start fits: it is theirs, and Grow is the step up.
  const onStart = planCardPayload(
    usage({
      plan_id: "wa_start_v2",
      plan: "Start",
      allowed: 1500,
      used: 400,
      per_day: 33,
      per_month: 990,
      fits: "wa_start_v2",
    }),
    NOW,
    LINK,
  );
  assert.deepEqual(
    onStart.plans.map((plan) => planMark(plan, onStart)),
    ["yours", "none", "none"],
  );
  assert.equal(planToOffer(onStart).name, "Grow");

  // On the largest there is nothing bigger to offer.
  const onScale = planCardPayload(
    usage({ plan_id: "wa_scale_v2", plan: "Scale", allowed: 12500 }),
    NOW,
    LINK,
  );
  assert.equal(planToOffer(onScale), null);
});

test("boards that were paused and no longer are have opened again; asked fresh, it is the plan that fits", () => {
  const paused = planCardPayload(PAUSED, NOW, LINK);
  const open = planCardPayload(
    usage({ plan_id: "wa_start_v2", plan: "Start", allowed: 1500, used: 162 }),
    NOW,
    LINK,
  );
  assert.equal(nextPlanFace(null, paused), "paused");
  assert.equal(nextPlanFace("fit", paused), "paused");
  assert.equal(nextPlanFace(null, open), "fit");
  assert.equal(nextPlanFace("paused", open), "open");
  // Looked at again while open, it stays said.
  assert.equal(nextPlanFace("open", open), "open");
});

test("the card looks again only while paused, and only for a while after the person left for the console", () => {
  assert.equal(shouldWatch("paused", null, NOW), false);
  assert.equal(shouldWatch("paused", NOW - 60_000, NOW), true);
  assert.equal(shouldWatch("paused", NOW - WATCH_FOR_MS, NOW), false);
  assert.equal(shouldWatch("fit", NOW - 60_000, NOW), false);
  assert.equal(shouldWatch("open", NOW - 60_000, NOW), false);
  assert.equal(shouldWatch(null, NOW - 60_000, NOW), false);
});

// --- the words and the numbers ---------------------------------------------------

test("numbers and prices are written for the viewer's language", () => {
  assert.equal(new CardNumbers("en-US").count(12500), "12,500");
  // Spanish would leave four digits ungrouped beside 12.500.
  assert.equal(new CardNumbers("es-MX").count(1500), "1,500");
  assert.equal(new CardNumbers("es-ES").count(1500), "1.500");
  assert.equal(new CardNumbers("pt-BR").count(1500), "1.500");
  assert.equal(new CardNumbers("en-US").usd(39), "$39");
  assert.equal(new CardNumbers("en-US").usd(9.99), "$9.99");
  assert.equal(new CardNumbers("not a locale").count(1500), "1,500");
});

test("the day messages run out is a weekday within the week, a date after it", () => {
  const times = new CardTimes("en-US", "UTC");
  assert.equal(times.weekday(NOW + 2 * DAY, NOW), "Thursday");
  assert.equal(times.weekday(NOW + 9 * DAY, NOW), null);
  assert.equal(times.weekday(NOW - DAY, NOW), null);
  assert.equal(times.date(NOW + 18 * DAY, NOW), "Jan 16");
  assert.equal(times.date(NOW + 400 * DAY, NOW), "Feb 2, 2028");
  assert.equal(times.date(NOW + 2 * DAY, NOW), "Dec 31");
});

test("the words exist in the three languages, and English stands in for any other", () => {
  const keys = Object.keys(planCopy("en")).sort();
  for (const locale of ["es-MX", "pt_BR"]) {
    assert.deepEqual(Object.keys(planCopy(locale)).sort(), keys);
  }
  assert.equal(planCopy("fr").pausedWord, "Paused");
  assert.equal(
    planCopy("en").lowNote(24, "24", "Thursday"),
    "24 messages left. At this pace they run out on Thursday.",
  );
  assert.equal(planCopy("en").lowNote(1, "1", ""), "1 message left.");
  assert.equal(
    planCopy("es").lowNote(24, "24", "jueves"),
    "Quedan 24 mensajes. A este ritmo se acaban el jueves.",
  );
  assert.equal(
    planCopy("pt").lowNote(1, "1", "31 de dez"),
    "Resta 1 mensagem. Neste ritmo, acabam em 31 de dez.",
  );
  assert.equal(
    planCopy("en").planLine("5,000", 10, true),
    "5,000 messages · 10 people · Logs",
  );
});

// --- the server: the switch, the tools and what they answer ------------------------

let answers;
let calls;
let realFetch;

beforeEach(() => {
  process.env.WHATSAPP_NOW_CARD_HOSTS = "ChatGPT";
  answers = {
    overview: { ...OVERVIEW, usage: brief(usage()) },
    usage: usage(),
  };
  calls = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const { pathname } = new URL(String(url));
    calls.push(pathname.replace("/v1", ""));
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
  delete process.env.WHATSAPP_NOW_CARD_HOSTS;
  globalThis.fetch = realFetch;
});

const refused = (status, code, details = {}) =>
  Response.json(
    { error: { code, message: `refused: ${code}`, details } },
    { status },
  );
const AT_THE_LIMIT = refused(402, "message_limit_reached", { waiting: 12 });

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
const rollout = (env) => NowCardRollout.fromEnv(env, card);
const WITH_PLANS = { WHATSAPP_NOW_CARD: "on", WHATSAPP_PLAN_CARDS: "on" };

async function connect(nowCard, clientName = "ChatGPT") {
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
  const client = new Client({ name: "plan-card-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}
const names = async (client) =>
  (await client.listTools()).tools.map((tool) => tool.name);
const call = (client, name) => client.callTool({ name, arguments: {} });
const textOf = (result) =>
  JSON.parse(result.content.find((block) => block.type === "text").text);

test("without the plan switch nothing of the plan is offered, carried or said", async () => {
  const plain = await names(await connect(undefined));
  for (const env of [
    { WHATSAPP_NOW_CARD: "on" },
    // The plan faces live on the card: without it there are none.
    { WHATSAPP_PLAN_CARDS: "on" },
  ]) {
    const client = await connect(rollout(env));
    assert.deepEqual(await names(client), plain);
    const result = await call(client, "whatsapp-overview");
    assert.equal(result._meta?.now?.usage, undefined);
    assert.equal(result._meta?.plan, undefined);
    assert.deepEqual(calls, ["/whatsapp/overview"]);
    calls = [];
    // Boards paused at the limit fail as they did.
    answers.overview = AT_THE_LIMIT;
    const failed = await call(client, "whatsapp-overview");
    assert.equal(failed.isError, true);
    assert.deepEqual(calls, ["/whatsapp/overview"]);
    answers.overview = { ...OVERVIEW, usage: brief(usage()) };
    calls = [];
    await client.close();
  }
});

test("switched on, two tools follow the overview: one for the person's question, one for the card alone", async () => {
  const client = await connect(rollout(WITH_PLANS));
  const { tools } = await client.listTools();
  const listed = tools.map((tool) => tool.name);
  const at = listed.indexOf("whatsapp-overview");
  assert.deepEqual(listed.slice(at, at + 3), [
    "whatsapp-overview",
    "whatsapp-usage",
    "whatsapp-usage-watch",
  ]);
  const usageTool = tools[at + 1];
  const watch = tools[at + 2];
  assert.equal(usageTool._meta.ui.resourceUri, "ui://whatsapp/now-test.html");
  assert.ok(usageTool.description.endsWith(WITH_PLAN_CARD_SAID));
  assert.equal(usageTool.annotations.readOnlyHint, true);
  // Kept from the model: the host calls it for the card.
  assert.deepEqual(watch._meta.ui.visibility, ["app"]);
  assert.equal(watch.annotations.readOnlyHint, true);
  // What a directory review reads says what the tools do, and sells nothing.
  for (const tool of [usageTool, watch]) {
    assert.doesNotMatch(tool.description, /\$|free|trial|upgrade|discount/i);
  }
  await client.close();
});
const WITH_PLAN_CARD_SAID = WITH_THE_PLAN_CARD;

test("the overview carries the period's messages to the card", async () => {
  const client = await connect(rollout(WITH_PLANS));
  const result = await call(client, "whatsapp-overview");
  assert.deepEqual(result._meta.now.usage, {
    used: 62,
    allowed: 150,
    runsOutAtMs: null,
  });
  assert.equal(result._meta.plan, undefined);
  assert.deepEqual(calls, ["/whatsapp/overview"]);
  await client.close();
});

test("boards paused at the limit are answered with how the plan stands, not with a failure", async () => {
  answers.overview = AT_THE_LIMIT;
  answers.usage = PAUSED;
  const client = await connect(rollout(WITH_PLANS));
  const result = await call(client, "whatsapp-overview");
  assert.notEqual(result.isError, true);
  assert.deepEqual(calls, ["/whatsapp/overview", "/whatsapp/usage"]);
  const said = textOf(result);
  assert.match(said.summary, /^The boards are paused: all 150 messages/);
  assert.equal(said.beside_the_card, BESIDE_THE_PLAN_CARD);
  assert.equal(said.boards_paused, true);
  assert.equal(said.waiting, 12);
  assert.equal(
    said.change_plan_at,
    "https://whatsapp.calypso.so/project/billing/whatsapp?manage=plans&offer=wa_grow_v2",
  );
  assert.equal(result._meta.plan.paused, true);
  assert.equal(result._meta.plan.waiting, 12);
  assert.equal(result._meta.now, undefined);
  await client.close();
});

test("a plan that cannot be read leaves the paused boards' failure as it was", async () => {
  answers.overview = AT_THE_LIMIT;
  answers.usage = refused(404, "usage_not_tracked");
  const client = await connect(rollout(WITH_PLANS));
  const result = await call(client, "whatsapp-overview");
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result.content), /message_limit_reached/);
  await client.close();
});

test("any other failure of the overview is not taken for paused boards", async () => {
  answers.overview = refused(403, "not_a_whatsapp_team");
  const client = await connect(rollout(WITH_PLANS));
  const result = await call(client, "whatsapp-overview");
  assert.equal(result.isError, true);
  assert.deepEqual(calls, ["/whatsapp/overview"]);
  await client.close();
});

test("asked about the plan, the tool answers the API's numbers with the one line to say and the card's part", async () => {
  answers.usage = usage({ per_day: 77, per_month: 2310, fits: "wa_grow_v2" });
  const client = await connect(rollout(WITH_PLANS));
  const result = await call(client, "whatsapp-usage");
  const said = textOf(result);
  assert.equal(
    said.summary,
    "62 of 150 messages are used this period. At about 2,310 messages a month, Grow is the plan that fits.",
  );
  assert.equal(said.beside_the_card, BESIDE_THE_PLAN_CARD);
  assert.equal(said.boards_paused, false);
  assert.equal(said.fits, "wa_grow_v2");
  assert.equal(said.plans.length, 3);
  assert.equal(result._meta.plan.fits, "wa_grow_v2");
  assert.deepEqual(calls, ["/whatsapp/usage"]);
  await client.close();
});

test("a host not seen drawing the card is told nothing about a card", async () => {
  const client = await connect(rollout(WITH_PLANS), "Claude Code");
  const said = textOf(await call(client, "whatsapp-usage"));
  assert.equal(said.beside_the_card, undefined);
  assert.match(said.summary, /^62 of 150 messages/);
  await client.close();
});

test("a workspace not counted by message gets the API's answer as it came, and no card", async () => {
  const legacy = usage({
    counted_in: "ai_conversations",
    used: 3,
    allowed: 25,
    per_day: null,
    per_month: null,
    fits: null,
    plans: [],
  });
  answers.usage = legacy;
  const client = await connect(rollout(WITH_PLANS));
  const result = await call(client, "whatsapp-usage");
  assert.deepEqual(textOf(result), legacy);
  assert.equal(result._meta?.plan, undefined);
  await client.close();
});

test("the card's own look reads the plan and says only whether the boards are paused", async () => {
  answers.usage = PAUSED;
  const client = await connect(rollout(WITH_PLANS));
  const paused = await call(client, "whatsapp-usage-watch");
  assert.deepEqual(textOf(paused), { boards_paused: true });
  assert.equal(paused._meta.plan.paused, true);
  answers.usage = usage({
    plan_id: "wa_start_v2",
    plan: "Start",
    allowed: 1500,
    used: 162,
  });
  const open = await call(client, "whatsapp-usage-watch");
  assert.deepEqual(textOf(open), { boards_paused: false });
  assert.equal(open._meta.plan.plan, "Start");
  assert.deepEqual(calls, ["/whatsapp/usage", "/whatsapp/usage"]);
  await client.close();
});
