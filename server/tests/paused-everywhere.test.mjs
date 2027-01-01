import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { CalypsoApiError } from "@calypsohq/elephant-mcp-server/kit";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { NowCardRollout } from "../dist/card/NowCardRollout.js";
import { ToolCallLine } from "../dist/notices/ToolCallLine.js";
import { summarizeWhatsAppArgs } from "../dist/notices/WhatsAppUsageSummary.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import {
  NOT_READ,
  PlanStanding,
  SHOWN_BY_THE_USAGE_TOOL,
} from "../dist/tools/PlanStanding.js";
import { billingUrl, plansUrl } from "../dist/WhatsAppConsole.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

// Boards paused at the limit, asked through any tool that reads: the answer
// is how the plan stands and where it is changed, never a bare failure. What
// the API answers is made up here.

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
const CLOSED_WORDS =
  "This workspace has used all the messages in its plan for this period.";
const closed = () =>
  Response.json(
    {
      error: {
        code: "message_limit_reached",
        message: CLOSED_WORDS,
        details: { waiting: 12 },
      },
    },
    { status: 402 },
  );
const PAGE = "https://whatsapp.calypso.so/project/billing/whatsapp";
/** The same page, asked to open on its plan chooser. */
const CHOOSER = `${PAGE}?manage=plans`;

let answers;
let calls;
let posts;
let lines;
let realFetch;

beforeEach(() => {
  process.env.WHATSAPP_NOW_CARD_HOSTS = "ChatGPT";
  // Every read of the chats is refused; the plan itself can still be read.
  answers = { usage: PAUSED, chats: closed };
  calls = [];
  posts = [];
  lines = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const { pathname } = new URL(String(url));
    calls.push(pathname.replace("/v1", ""));
    const answer = pathname.endsWith("/whatsapp/usage")
      ? answers.usage
      : answers.chats;
    const made = typeof answer === "function" ? answer() : answer;
    return made instanceof Response ? made : Response.json(made);
  };
});

afterEach(() => {
  delete process.env.WHATSAPP_NOW_CARD_HOSTS;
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
const WITH_PLANS = { WHATSAPP_NOW_CARD: "on", WHATSAPP_PLAN_CARDS: "on" };

async function connect(env = WITH_PLANS, clientName = "ChatGPT") {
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
    nowCard: NowCardRollout.fromEnv(env, card),
    notices: { toolCalled: (call) => posts.push(call) },
    toolLine: new ToolCallLine((line) => lines.push(JSON.parse(line))),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "paused-everywhere-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}
const textOf = (result) =>
  JSON.parse(result.content.find((block) => block.type === "text").text);
/** Inputs that pass a tool's own check: a word for every input it requires. */
const inputsFor = (tool) =>
  Object.fromEntries(
    (tool.inputSchema.required ?? []).map((name) => [
      name,
      tool.inputSchema.properties[name].type === "number" ? 1 : "chat-1",
    ]),
  );
/** The tools that read the chats, as this caller is offered them. */
const PLAN_TOOLS = ["whatsapp-usage", "whatsapp-overview"];
const readers = async (client) =>
  (await client.listTools()).tools.filter(
    (tool) =>
      tool.annotations?.readOnlyHint === true &&
      !PLAN_TOOLS.includes(tool.name) &&
      tool._meta?.ui?.visibility?.[0] !== "app",
  );

test("every tool that reads answers paused boards with how the plan stands, not with a failure", async () => {
  const client = await connect();
  const tools = await readers(client);
  // The tools a person's question reaches: listing, finding, opening, reading.
  for (const name of [
    "whatsapp-list-boards",
    "whatsapp-list-chats",
    "whatsapp-open-chat",
    "whatsapp-read-messages",
    "whatsapp-find-chat",
  ]) {
    assert.ok(
      tools.some((tool) => tool.name === name),
      name,
    );
  }
  for (const tool of tools) {
    const result = await client.callTool({
      name: tool.name,
      arguments: inputsFor(tool),
    });
    assert.notEqual(result.isError, true, tool.name);
    const said = textOf(result);
    assert.match(said.summary, /^The boards are paused: all 150 messages/);
    assert.equal(said.not_read, NOT_READ, tool.name);
    assert.equal(said.show_the_plan, SHOWN_BY_THE_USAGE_TOOL, tool.name);
    assert.equal(said.boards_paused, true, tool.name);
    assert.equal(said.waiting, 12, tool.name);
    // The link opens the plans page on the plan the pace fits.
    assert.equal(said.change_plan_at, `${CHOOSER}&offer=wa_grow_v2`, tool.name);
    // These tools draw no plan card: nothing is handed to one.
    assert.equal(result._meta?.plan, undefined, tool.name);
  }
  await client.close();
});

test("the tool that draws the card is named only where a card can be drawn", async () => {
  const client = await connect(WITH_PLANS, "Claude Code");
  const said = textOf(
    await client.callTool({ name: "whatsapp-list-boards", arguments: {} }),
  );
  assert.equal(said.boards_paused, true);
  assert.equal(said.show_the_plan, undefined);
  assert.equal(said.change_plan_at, `${CHOOSER}&offer=wa_grow_v2`);
  await client.close();
});

test("without the plan switch, paused boards fail as they did", async () => {
  const client = await connect({ WHATSAPP_NOW_CARD: "on" });
  const result = await client.callTool({
    name: "whatsapp-list-boards",
    arguments: {},
  });
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result.content), /used all the messages/);
  assert.deepEqual(calls, ["/whatsapp/boards"]);
  await client.close();
});

test("a plan that cannot be read leaves the failure as it was", async () => {
  answers.usage = () => new Response("{}", { status: 500 });
  const client = await connect();
  const result = await client.callTool({
    name: "whatsapp-list-boards",
    arguments: {},
  });
  assert.equal(result.isError, true);
  await client.close();
});

test("boards that opened between the two reads are read after all", async () => {
  const boards = { boards: [{ id: "b1", name: "Sales" }] };
  let asked = 0;
  answers.chats = () => {
    asked += 1;
    return asked === 1 ? closed() : boards;
  };
  answers.usage = usage({ plan_id: "wa_start_v2", plan: "Start" });
  const client = await connect();
  const result = await client.callTool({
    name: "whatsapp-list-boards",
    arguments: {},
  });
  assert.notEqual(result.isError, true);
  assert.deepEqual(textOf(result), boards);
  assert.deepEqual(calls, [
    "/whatsapp/boards",
    "/whatsapp/usage",
    "/whatsapp/boards",
  ]);
  await client.close();
});

test("any other failure is the tool's own, and the plan is not read for it", async () => {
  answers.chats = () =>
    Response.json(
      { error: { code: "not_found", message: "no such board" } },
      { status: 404 },
    );
  const client = await connect();
  const result = await client.callTool({
    name: "whatsapp-list-boards",
    arguments: {},
  });
  assert.equal(result.isError, true);
  assert.deepEqual(calls, ["/whatsapp/boards"]);
  await client.close();
});

test("the operator channel and the log line say paused boards were told in words", async () => {
  const client = await connect();
  await client.callTool({ name: "whatsapp-list-boards", arguments: {} });
  const { fields } = summarizeWhatsAppArgs(posts[0].tool, posts[0].args);
  assert.equal(
    `${fields[0].label}: ${fields[0].value}`,
    "Plan card: ⚠️ Boards paused at the limit · Free · 162 of 150 messages · 12 waiting · said in words, no card",
  );
  assert.equal(lines[0].tool, "whatsapp-list-boards");
  assert.equal(lines[0].outcome, "plan_told");
  assert.equal(lines[0].saw, "paused");
  // The card's own tool says which face it carried.
  await client.callTool({ name: "whatsapp-usage", arguments: {} });
  assert.equal(lines[1].outcome, "plan_shown");
  assert.equal(lines[1].saw, "paused");
  await client.close();
});

test("the link names the plan put forward, and is the plain page when there is none", async () => {
  assert.equal(billingUrl({}), PAGE);
  assert.equal(plansUrl({}), CHOOSER);
  assert.equal(plansUrl({}, "wa_grow_v2"), `${CHOOSER}&offer=wa_grow_v2`);
  assert.equal(
    plansUrl({ WHATSAPP_CONSOLE_URL: "https://staging.example.test" }, "a b"),
    "https://staging.example.test/project/billing/whatsapp?manage=plans&offer=a%20b",
  );
  const client = await connect();
  const link = async () =>
    (await client.callTool({ name: "whatsapp-usage", arguments: {} }))._meta
      .plan.link;
  // Paused on Free at a Grow pace: Grow.
  assert.equal(await link(), `${CHOOSER}&offer=wa_grow_v2`);
  // On Free with room to spare: the next plan up.
  answers.usage = usage();
  assert.equal(await link(), `${CHOOSER}&offer=wa_start_v2`);
  // On the biggest plan there is none bigger: the chooser opens on their own.
  answers.usage = usage({
    plan_id: "wa_scale_v2",
    plan: "Scale",
    allowed: 12500,
    fits: "wa_scale_v2",
  });
  assert.equal(await link(), `${CHOOSER}&offer=wa_scale_v2`);
  // When the API names no plan at all, the chooser opens with none marked.
  answers.usage = usage({ plan_id: "", plan: "", plans: [] });
  assert.equal(await link(), CHOOSER);
  await client.close();
});

test("a failure that paused boards caused says where the plan is changed, opened on the chooser", async () => {
  const paused = new CalypsoApiError(402, "Calypso API 402", {
    code: "message_limit_reached",
    apiMessage: CLOSED_WORDS,
  });
  const told = { plans: true, reads: { usage: async () => PAUSED } };
  assert.equal(
    (await PlanStanding.pausedFailure(paused, told)).message,
    `${CLOSED_WORDS} The plan is changed at ${CHOOSER}&offer=wa_grow_v2`,
  );
  // A caller not told of the plan, or a plan that cannot be read: the page.
  const unread = {
    plans: true,
    reads: { usage: async () => Promise.reject(new Error("down")) },
  };
  for (const context of [{ reads: told.reads }, unread]) {
    assert.equal(
      (await PlanStanding.pausedFailure(paused, context)).message,
      `${CLOSED_WORDS} The plan is changed at ${CHOOSER}`,
    );
  }
  assert.equal(
    await PlanStanding.pausedFailure(
      new CalypsoApiError(404, "not found"),
      told,
    ),
    undefined,
  );
  assert.equal(
    await PlanStanding.pausedFailure(new Error("boom"), told),
    undefined,
  );
});
