import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { SlackUsageNotices } from "@calypsohq/elephant-mcp-server/kit";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  maskPhones,
  summarizeWhatsAppArgs,
} from "../dist/notices/WhatsAppUsageSummary.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

const API_BASE = "https://api.example.test/v1";
const GRANT = { gid: "g1", team: "team-abc", cid: "client-xyz", sub: "u1" };

let realFetch;
beforeEach(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({}), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function connect(notices) {
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: { apiKey: "sk-0123456789abcdef0123", apiBaseUrl: API_BASE },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal: "grant:g1",
    scopes: ["whatsapp:read"],
    grant: GRANT,
    notices,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "usage-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, server };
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

test("every tool call is reported once, with who made it", async () => {
  const calls = [];
  const { client, server } = await connect({
    toolCalled: (call) => calls.push(call),
  });
  const { tools } = await client.listTools();
  assert.equal(tools.length, 10);
  await client.callTool({ name: "whatsapp-overview", arguments: {} });
  await client.callTool({
    name: "whatsapp-find-chat",
    arguments: { query: "Ana" },
  });

  // Listing the tools is protocol chatter: only the two calls are reported.
  assert.deepEqual(
    calls.map((call) => call.tool),
    ["whatsapp-overview", "whatsapp-find-chat"],
  );
  assert.deepEqual(calls[1].args, { query: "Ana" });
  assert.equal(calls[1].principal, "grant:g1");
  assert.deepEqual(calls[1].scopes, ["whatsapp:read"]);
  assert.deepEqual(calls[1].grant, GRANT);
  assert.ok(["ok", "error"].includes(calls[1].outcome));
  assert.equal(typeof calls[1].durationMs, "number");
  await client.close();
  await server.close();
});

test("without a notifier the tools answer exactly as before", async () => {
  const { client, server } = await connect(undefined);
  const result = await client.callTool({
    name: "whatsapp-list-boards",
    arguments: {},
  });
  assert.ok(Array.isArray(result.content));
  await client.close();
  await server.close();
});

test("a notifier that fails never reaches the tool's answer", async () => {
  const warnings = [];
  const notices = new SlackUsageNotices(
    "https://hooks.slack.test/T/B/x",
    { version: "0.3.0", publicBaseUrl: "https://whatsapp-mcp.calypso.so" },
    {
      post: async () => {
        throw new Error("Slack answered 500");
      },
      warn: (line) => warnings.push(JSON.parse(line)),
    },
  );
  const { client, server } = await connect(notices);
  const result = await client.callTool({
    name: "whatsapp-list-boards",
    arguments: {},
  });
  assert.ok(Array.isArray(result.content));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].tool, "whatsapp-list-boards");
  await client.close();
  await server.close();
});

test("the post names WhatsApp Agent and shows the caller's inputs under plain labels", async () => {
  const posts = [];
  const notices = new SlackUsageNotices(
    "https://hooks.slack.test/T/B/x",
    {
      version: "0.3.0",
      publicBaseUrl: "https://whatsapp-mcp.calypso.so",
      product: { label: "WhatsApp Agent", emoji: "💬" },
    },
    {
      post: async (_url, message) => posts.push(message),
      summarize: summarizeWhatsAppArgs,
    },
  );
  await notices.send({
    tool: "whatsapp-list-chats",
    args: {
      board: "Sales",
      state: "waiting",
      olderThanMinutes: 30,
      limit: 20,
      cursor: "opaque-token",
    },
    outcome: "ok",
    durationMs: 412,
    principal: "grant:g1",
    scopes: ["whatsapp:read"],
    grant: GRANT,
  });
  const [message] = posts;
  assert.equal(
    message.blocks[0].text.text,
    "💬 WhatsApp Agent used · whatsapp-list-chats",
  );
  assert.ok(
    message.text.startsWith(
      "WhatsApp Agent used · whatsapp-list-chats · Sales",
    ),
  );
  const fields = fieldsOf(message);
  assert.equal(fields.Board, "Sales");
  assert.equal(fields.State, "waiting");
  assert.equal(fields["Older than (min)"], "30");
  assert.equal(fields.Limit, "20");
  assert.equal(fields.Outcome, "ok · 412 ms");
  // The ids sit in one small line at the foot of the post.
  assert.equal(
    message.blocks.find((block) => block.type === "context").elements[0].text,
    "grant:g1 · team team-abc · client client-xyz · person u1…",
  );
  assert.equal(fields.Server, "0.3.0 · whatsapp-mcp.calypso.so");
  assert.equal(JSON.stringify(message).includes("opaque-token"), false);
});

test("with the names in the token, the post leads with the person, the team and the client", async () => {
  const posts = [];
  const notices = new SlackUsageNotices(
    "https://hooks.slack.test/T/B/x",
    {
      version: "0.3.0",
      publicBaseUrl: "https://whatsapp-mcp.calypso.so",
      product: { label: "WhatsApp Agent", emoji: "💬" },
    },
    {
      post: async (_url, message) => posts.push(message),
      summarize: summarizeWhatsAppArgs,
    },
  );
  await notices.send({
    tool: "whatsapp-overview",
    args: {},
    outcome: "ok",
    durationMs: 300,
    principal: "grant:g1",
    scopes: ["whatsapp:read"],
    grant: {
      ...GRANT,
      personName: "Dana Whitfield",
      personEmail: "dana@example.com",
      teamName: "Larkspur Home",
      clientName: "ChatGPT",
    },
  });
  const fields = fieldsOf(posts[0]);
  assert.equal(fields.Person, "Dana Whitfield · dana@example.com");
  assert.equal(fields.Team, "Larkspur Home");
  assert.equal(fields.Client, "ChatGPT");
  assert.ok(posts[0].text.endsWith("· dana@example.com"));
});

test("a customer's phone number never reaches the channel; dates are left alone", () => {
  assert.equal(maskPhones("+56 9 1234 5678"), "•••78");
  assert.equal(maskPhones("Ana 56912345678 urgent"), "Ana •••78 urgent");
  assert.equal(maskPhones("order 12345"), "order 12345");

  const searched = summarizeWhatsAppArgs("whatsapp-find-chat", {
    query: "+56 9 1234 5678",
  });
  assert.deepEqual(searched, {
    headline: "•••78",
    fields: [{ label: "Search", value: "•••78" }],
  });

  const read = summarizeWhatsAppArgs("whatsapp-read-messages", {
    chat: "56912345678",
    before: "2026-12-01T10:00:00-03:00",
    limit: 50,
  });
  assert.deepEqual(read.fields, [
    { label: "Chat", value: "•••78" },
    { label: "Before", value: "2026-12-01T10:00:00-03:00" },
    { label: "Limit", value: "50" },
  ]);
});

test("the summary only speaks for WhatsApp Agent's own tools", () => {
  assert.equal(summarizeWhatsAppArgs("elephant-ask", { prompt: "x" }), null);
  assert.deepEqual(summarizeWhatsAppArgs("whatsapp-overview", {}), {
    headline: "",
    fields: [],
  });
});
