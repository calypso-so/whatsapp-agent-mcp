import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CONNECT_LINE, NO_CHATS } from "../dist/firstMinute.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

const API_BASE = "https://api.example.test/v1";
const KEY = "sk-0123456789abcdef0123";

/** What the Calypso API answers, by path; a test swaps in what it needs. */
let answers;
/** Every call the tools made to the Calypso API. */
let calls;
let realFetch;

beforeEach(() => {
  answers = {};
  calls = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(String(url));
    calls.push({
      path: pathname.replace("/v1", ""),
      query: Object.fromEntries(searchParams),
      method: init.method,
      authorization: init.headers.Authorization,
    });
    const answer = answers[pathname.replace("/v1", "")] ?? {
      status: 200,
      body: {},
    };
    return new Response(JSON.stringify(answer.body), {
      status: answer.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

async function connect(scopes, grant) {
  const server = createWhatsAppMcpServer({
    preset: WHATSAPP_AGENT,
    api: { apiKey: KEY, apiBaseUrl: API_BASE },
    packageInfo: { name: "whatsapp-agent-test", version: "0.0.0-test" },
    principal: "key:test",
    scopes,
    ...(grant ? { grant } : {}),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "tools-test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

const json = (result) => JSON.parse(result.content[0].text);

test("it offers eleven tools: ten that read, and the one that pairs a phone", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name),
    [
      "whatsapp-overview",
      "whatsapp-connection-status",
      "whatsapp-connect-line",
      "whatsapp-list-boards",
      "whatsapp-list-chats",
      "whatsapp-find-chat",
      "whatsapp-open-chat",
      "whatsapp-read-messages",
      "whatsapp-list-follow-ups",
      "whatsapp-agent-activity",
      "whatsapp-list-conversations",
    ],
  );
  for (const tool of tools) {
    if (tool.name === "whatsapp-connect-line") {
      assert.deepEqual(
        tool.annotations,
        {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        tool.name,
      );
    } else {
      assert.deepEqual(
        tool.annotations,
        { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        tool.name,
      );
    }
    assert.ok(tool.title && tool.description.length > 60, tool.name);
    assert.doesNotMatch(tool.name, /send|reply|move|assign|close|delete/);
  }
  await client.close();
});

test("a connection made before pairing from the chat is offered the ten reads and told to reconnect", async () => {
  const client = await connect(["whatsapp:read"]);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 10);
  assert.ok(!tools.some((tool) => tool.name === "whatsapp-connect-line"));
  assert.match(client.getInstructions(), /cannot show the QR code/);
  assert.match(client.getInstructions(), /reconnecting WhatsApp Agent once/);
  await client.close();

  const full = await connect(["whatsapp:read", "whatsapp:connect"]);
  assert.equal((await full.listTools()).tools.length, 11);
  assert.match(full.getInstructions(), /call whatsapp-connect-line/);
  await full.close();
});

test("it tells every caller that it never messages customers", async () => {
  const client = await connect(["whatsapp:read"]);
  const instructions = client.getInstructions();
  assert.match(instructions, /never messages your customers/);
  // The directory's review asks that a request to send or change calls nothing.
  assert.match(instructions, /do not call any tool, not even to find the chat/);
  assert.match(instructions, /it only reads/);
  assert.match(
    instructions,
    /Call whatsapp-connection-status when the user asks whether WhatsApp is connected, or when the boards come back empty or stale\./,
  );
  assert.doesNotMatch(instructions, /Elephant/);
  await client.close();
});

test("each tool asks the one route that answers it, as the caller", async () => {
  const client = await connect();
  answers["/whatsapp/connection"] = { body: { state: "connected" } };
  const cases = [
    ["whatsapp-overview", {}, "/whatsapp/overview", {}],
    ["whatsapp-connection-status", {}, "/whatsapp/connection", {}],
    ["whatsapp-list-boards", {}, "/whatsapp/boards", {}],
    [
      "whatsapp-list-chats",
      {
        board: "Sales",
        state: "unanswered",
        owner: "me",
        olderThanMinutes: 60,
        limit: 5,
      },
      "/whatsapp/chats",
      {
        board: "Sales",
        state: "unanswered",
        owner: "me",
        older_than_minutes: "60",
        limit: "5",
      },
    ],
    [
      "whatsapp-find-chat",
      { query: "marta" },
      "/whatsapp/chats/search",
      { query: "marta" },
    ],
    [
      "whatsapp-list-conversations",
      {
        since: "2026-11-27T00:00:00-03:00",
        status: "closed",
        owner: "Camilo",
        handledBy: "team",
        limit: 10,
      },
      "/whatsapp/conversations",
      {
        since: "2026-11-27T00:00:00-03:00",
        status: "closed",
        owner: "Camilo",
        handled_by: "team",
        limit: "10",
      },
    ],
    [
      "whatsapp-open-chat",
      { chat: "56911111111" },
      "/whatsapp/chats/56911111111",
      {},
    ],
    [
      "whatsapp-read-messages",
      { chat: "CL.1843012979703264", limit: 10 },
      "/whatsapp/chats/CL.1843012979703264/messages",
      { limit: "10" },
    ],
    [
      "whatsapp-list-follow-ups",
      { within: "today", board: "Support" },
      "/whatsapp/follow-ups",
      { within: "today", board: "Support" },
    ],
    [
      "whatsapp-agent-activity",
      { since: "2026-11-20T09:00:00-03:00" },
      "/whatsapp/activity",
      { since: "2026-11-20T09:00:00-03:00" },
    ],
  ];
  for (const [name, args, path, query] of cases) {
    calls.length = 0;
    const result = await client.callTool({ name, arguments: args });
    assert.notEqual(result.isError, true, `${name}: ${result.content[0].text}`);
    assert.equal(calls.length, 1, name);
    assert.deepEqual(
      calls[0],
      { path, query, method: "GET", authorization: `Bearer ${KEY}` },
      name,
    );
  }
  await client.close();
});

test("a chat id cannot reach another route", async () => {
  const client = await connect();
  await client.callTool({
    name: "whatsapp-open-chat",
    arguments: { chat: "../boards?x=1" },
  });
  assert.equal(calls[0].path, "/whatsapp/chats/..%2Fboards%3Fx%3D1");
  assert.deepEqual(calls[0].query, {});
  await client.close();
});

test("what the API answers is passed on as it arrived", async () => {
  const chats = {
    chats: [
      {
        chat: "56911111111",
        contact: "Marta Pérez",
        board: "Sales",
        owner: "Calypso Agent",
        waiting_minutes: 90,
      },
    ],
    total: 1,
    next_cursor: null,
  };
  answers["/whatsapp/chats"] = { body: chats };
  const client = await connect();
  const result = await client.callTool({
    name: "whatsapp-list-chats",
    arguments: {},
  });
  assert.deepEqual(json(result), chats);
  await client.close();
});

test("activity is asked for the whole team, never for one board", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const activity = tools.find(
    (tool) => tool.name === "whatsapp-agent-activity",
  );
  assert.deepEqual(Object.keys(activity.inputSchema.properties), ["since"]);
  await client.close();
});

test("an empty workspace is told its next step, not handed zeros", async () => {
  const client = await connect();
  const overview = (body) => {
    answers["/whatsapp/overview"] = { body };
    return client.callTool({ name: "whatsapp-overview", arguments: {} });
  };

  const noLine = json(await overview({ line: null, boards: [], inbox: 0 }));
  assert.equal(noLine.next_step, CONNECT_LINE);

  const noChats = json(
    await overview({
      line: "api",
      boards: [{ name: "Sales", open_chats: 0 }],
      inbox: 0,
      groups: 0,
    }),
  );
  assert.equal(noChats.next_step, NO_CHATS);

  const busy = json(
    await overview({
      line: "api",
      boards: [{ name: "Sales", open_chats: 3 }],
      inbox: 1,
    }),
  );
  assert.equal(busy.next_step, undefined);
  assert.equal(busy.inbox, 1);

  const unbound = json(
    await overview({
      line: null,
      boards: [{ name: "Sales", open_chats: 2 }],
      inbox: 0,
    }),
  );
  assert.equal(unbound.next_step, undefined);
  await client.close();
});

const PAIRING_LINK = "https://whatsapp.calypso.so/pair?team=team%2Fabc%201";
const CHANNELS = "https://whatsapp.calypso.so/channels";

/** What the API answers for one state; a case says only what differs. */
const connection = (state, facts = {}) => ({
  workspace_id: "team/abc 1",
  state,
  connected: false,
  line: "personal_qr",
  receiving_new_conversations: false,
  can_pair_by_qr: false,
  last_connected_at: "2026-12-02T18:04:11Z",
  last_disconnected_at: null,
  as_of: "2026-12-03T09:12:40Z",
  ...facts,
});

test("the connection is told as the API's facts, a link when a scan is the fix, and one next step", async () => {
  const client = await connect();
  const cases = [
    [
      connection("connected", {
        connected: true,
        receiving_new_conversations: true,
      }),
      {},
    ],
    [
      connection("paused", { connected: true }),
      {
        next_step: `The line is connected, and new conversations are paused. Resume them at ${CHANNELS}.`,
      },
    ],
    [
      connection("reconnecting"),
      {
        next_step:
          "The line is reconnecting by itself, as last reported on 3 December 2026 at 09:12 UTC. There is nothing to do: check again in a minute.",
      },
    ],
    [
      connection("disconnected", {
        can_pair_by_qr: true,
        last_disconnected_at: "2026-12-03T09:12:40Z",
      }),
      {
        pairing_link: PAIRING_LINK,
        next_step:
          "The line dropped on 3 December 2026 at 09:12 UTC. It stays disconnected until a code is scanned. Ask me to connect it and I will show the code to scan here, or open the link and scan it there with the phone that has this WhatsApp.",
      },
    ],
    [
      connection("connecting", { can_pair_by_qr: true }),
      {
        pairing_link: PAIRING_LINK,
        next_step:
          "A code is waiting to be scanned, as last reported on 3 December 2026 at 09:12 UTC. Ask me to connect WhatsApp and I will show it here, or open the link and scan it there with the phone that has this WhatsApp.",
      },
    ],
    [
      connection("setup_pending", {
        line: "business_app",
        last_connected_at: null,
        as_of: null,
      }),
      {
        next_step: `The WhatsApp Business sign-up was started and not finished. Finish it at ${CHANNELS}.`,
      },
    ],
    [
      connection("not_connected", {
        line: null,
        can_pair_by_qr: true,
        last_connected_at: null,
        as_of: null,
      }),
      {
        pairing_link: PAIRING_LINK,
        next_step:
          "No WhatsApp line is connected to this workspace yet, and none will be until a code is scanned. Ask me to connect it and I will show the code to scan here, or open the link and scan it there with the phone that has the WhatsApp to connect.",
      },
    ],
  ];
  assert.deepEqual(
    cases.map(([body]) => body.state),
    [
      "connected",
      "paused",
      "reconnecting",
      "disconnected",
      "connecting",
      "setup_pending",
      "not_connected",
    ],
  );
  for (const [body, added] of cases) {
    answers["/whatsapp/connection"] = { body };
    const result = await client.callTool({
      name: "whatsapp-connection-status",
      arguments: {},
    });
    const { workspace_id: _workspace, ...facts } = body;
    assert.deepEqual(json(result), { ...facts, ...added }, body.state);
    // The link is there exactly when a QR scan is the fix.
    assert.equal(
      "pairing_link" in json(result),
      body.can_pair_by_qr,
      body.state,
    );
    assert.equal("workspace_id" in json(result), false, body.state);
  }
  await client.close();
});

test("the pairing link names the assistant the grant was given to", async () => {
  answers["/whatsapp/connection"] = {
    body: connection("not_connected", {
      line: null,
      can_pair_by_qr: true,
      last_connected_at: null,
      as_of: null,
    }),
  };
  const client = await connect(undefined, {
    gid: "g1",
    clientName: "Claude Code (whatsapp-agent)",
  });
  const answer = json(
    await client.callTool({
      name: "whatsapp-connection-status",
      arguments: {},
    }),
  );
  assert.equal(answer.pairing_link, `${PAIRING_LINK}&from=Claude%20Code`);
  await client.close();
});

test("a workspace that cannot pair by QR is sent to the console, never to a code", async () => {
  answers["/whatsapp/connection"] = {
    body: connection("not_connected", {
      line: null,
      last_connected_at: null,
      as_of: null,
    }),
  };
  const client = await connect();
  const answer = json(
    await client.callTool({
      name: "whatsapp-connection-status",
      arguments: {},
    }),
  );
  assert.equal(answer.pairing_link, undefined);
  assert.equal(
    answer.next_step,
    `No WhatsApp line is connected to this workspace yet. Connect one at ${CHANNELS}.`,
  );
  assert.doesNotMatch(JSON.stringify(answer), /pair\?team/);
  await client.close();
});

test("the connection answer carries the named facts and nothing the API adds", async () => {
  answers["/whatsapp/connection"] = {
    body: {
      ...connection("disconnected", { can_pair_by_qr: true }),
      phone: "+56 9 1234 5678",
      qr: "2@abc",
      scope_id: "scope-1",
    },
  };
  const client = await connect();
  const result = await client.callTool({
    name: "whatsapp-connection-status",
    arguments: {},
  });
  assert.deepEqual(Object.keys(json(result)), [
    "state",
    "connected",
    "line",
    "receiving_new_conversations",
    "can_pair_by_qr",
    "last_connected_at",
    "last_disconnected_at",
    "as_of",
    "pairing_link",
    "next_step",
  ]);
  assert.doesNotMatch(result.content[0].text, /1234|2@abc|scope-1/);
  await client.close();
});

test("the connection check takes no input, so nothing can be typed into it", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const status = tools.find(
    (tool) => tool.name === "whatsapp-connection-status",
  );
  assert.equal(status.title, "WhatsApp connection");
  assert.deepEqual(Object.keys(status.inputSchema.properties ?? {}), []);
  assert.match(status.description, /It changes nothing/);
  assert.match(
    status.description,
    /never asks for and never accepts a code, a password or a phone number/,
  );
  await client.close();
});

test("a connection the API cannot tell is an error, not a guess", async () => {
  const client = await connect();
  const check = () =>
    client.callTool({ name: "whatsapp-connection-status", arguments: {} });

  // The default answer is an empty object: no state to report.
  const empty = await check();
  assert.equal(empty.isError, true);
  assert.match(
    empty.content[0].text,
    /^Error: Could not read the connection\./,
  );

  answers["/whatsapp/connection"] = {
    status: 403,
    body: { error: { code: "forbidden", message: "This key cannot read." } },
  };
  const refused = await check();
  assert.equal(refused.isError, true);
  assert.match(
    refused.content[0].text,
    /^Error: Could not read the connection\./,
  );
  assert.match(refused.content[0].text, /This key cannot read/);
  await client.close();
});

test("a refusal from the API reaches the model as a tool error it can read", async () => {
  answers["/whatsapp/chats"] = {
    status: 403,
    body: {
      error: {
        code: "not_a_whatsapp_team",
        message: "This key's team is not a Calypso WhatsApp workspace.",
      },
    },
  };
  const client = await connect();
  const result = await client.callTool({
    name: "whatsapp-list-chats",
    arguments: {},
  });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /^Error: Could not list the chats\./);
  assert.match(result.content[0].text, /not a Calypso WhatsApp workspace/);
  await client.close();
});

test("it refuses inputs the API would refuse, before calling it", async () => {
  const client = await connect();
  for (const [name, args] of [
    ["whatsapp-list-chats", { state: "archived" }],
    ["whatsapp-list-chats", { limit: 500 }],
    ["whatsapp-find-chat", { query: "a" }],
    ["whatsapp-read-messages", { chat: "x", limit: 31 }],
    ["whatsapp-list-follow-ups", { within: "soon" }],
  ]) {
    const result = await client
      .callTool({ name, arguments: args })
      .catch((error) => ({ isError: true, error }));
    assert.equal(result.isError, true, `${name} ${JSON.stringify(args)}`);
  }
  assert.equal(calls.length, 0);
  await client.close();
});

test("it publishes two starters", async () => {
  const client = await connect();
  const { prompts } = await client.listPrompts();
  assert.deepEqual(
    prompts.map((prompt) => prompt.name),
    ["whatsapp-morning-brief", "whatsapp-get-started"],
  );
  const brief = await client.getPrompt({ name: "whatsapp-morning-brief" });
  assert.match(brief.messages[0].content.text, /whatsapp-overview/);
  await client.close();
});
