import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { HttpConfig } from "@calypsohq/elephant-mcp-server/kit";
import { ReplyCard } from "../dist/card/ReplyCard.js";
import { GlamaClaim } from "../dist/GlamaClaim.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { ReplyRollout } from "../dist/reply/ReplyRollout.js";
import { composeWhatsAppServer, PRODUCT } from "../dist/server.js";

const PUBLIC = "https://whatsapp-mcp.calypso.so";
const METADATA_PATH = "/.well-known/oauth-protected-resource/whatsapp/mcp";
const INITIALIZE = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "http-test", version: "0" },
  },
};

const CHALLENGE_PATH = "/.well-known/openai-apps-challenge";
const CHALLENGE_TOKEN = "test-challenge-token";
const GLAMA_TOKEN = "glama_claim_test";
const GLAMA_PATH = `${WHATSAPP_AGENT.path}/.well-known/glama.json`;
const withClaim = { WHATSAPP_GLAMA_CLAIM: GLAMA_TOKEN };

let node;
let base;
const logged = [];
let realLog;

before(async () => {
  const config = HttpConfig.fromEnv(
    {
      WHATSAPP_TOKEN_ENC_KEY: randomBytes(32).toString("base64"),
      WHATSAPP_OPENAI_CHALLENGE_TOKEN: CHALLENGE_TOKEN,
    },
    PRODUCT,
  );
  realLog = console.log;
  console.log = (line) => logged.push(line);
  node = composeWhatsAppServer(
    config,
    { name: "whatsapp-agent-test", version: "0.0.0-test" },
    GlamaClaim.fromEnv(withClaim, PRODUCT, WHATSAPP_AGENT.path),
  ).createNodeServer();
  await new Promise((resolve) => node.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${node.address().port}`;
});

after(async () => {
  console.log = realLog;
  await new Promise((resolve) => node.close(resolve));
});

const post = (headers = {}) =>
  fetch(`${base}${WHATSAPP_AGENT.path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(INITIALIZE),
  });

test("the config reads this product's env names and its own address", () => {
  const config = HttpConfig.fromEnv(
    {
      WHATSAPP_REQUESTS_PER_MINUTE: "30",
      ELEPHANT_PUBLIC_BASE_URL: "https://mcp.calypso.so",
    },
    PRODUCT,
  );
  assert.equal(config.publicBaseUrl, PUBLIC);
  assert.equal(config.requestsPerMinute, 30);
  assert.equal(config.oauthEnabled, false);
  assert.equal(WHATSAPP_AGENT.resourceUrl(PUBLIC), `${PUBLIC}/whatsapp/mcp`);
});

test("it answers the health check", async () => {
  const response = await fetch(`${base}/healthz`);
  assert.equal(response.status, 200);
});

test("it proves the domain to the OpenAI portal with the token alone", async () => {
  const response = await fetch(`${base}${CHALLENGE_PATH}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/plain/);
  assert.equal(await response.text(), CHALLENGE_TOKEN);
});

test("with no token set there is nothing at the challenge address", async () => {
  const bare = composeWhatsAppServer(HttpConfig.fromEnv({}, PRODUCT), {
    name: "whatsapp-agent-test",
    version: "0.0.0-test",
  }).createNodeServer();
  await new Promise((resolve) => bare.listen(0, "127.0.0.1", resolve));
  try {
    const address = `http://127.0.0.1:${bare.address().port}`;
    const response = await fetch(`${address}${CHALLENGE_PATH}`);
    assert.equal(response.status, 404);
  } finally {
    await new Promise((resolve) => bare.close(resolve));
  }
});

test("it proves the endpoint to Glama with a public document under it", async () => {
  // No credentials, and still 200: Glama fetches it with nothing but the URL.
  const response = await fetch(`${base}${GLAMA_PATH}`, { redirect: "manual" });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^application\/json/);
  assert.deepEqual(await response.json(), {
    $schema: "https://glama.ai/mcp/schemas/connector.json",
    claim: GLAMA_TOKEN,
  });
  const slashed = await fetch(`${base}${GLAMA_PATH}/`);
  assert.equal(slashed.status, 200);
  await slashed.text();
});

test("the Glama document can be read and nothing else", async () => {
  const response = await fetch(`${base}${GLAMA_PATH}`, { method: "POST" });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET, HEAD");
  await response.text();
});

test("the claim is read from the environment, and an empty one is no claim", () => {
  const claim = GlamaClaim.fromEnv(withClaim, PRODUCT, WHATSAPP_AGENT.path);
  assert.equal(claim.path, GLAMA_PATH);
  for (const env of [{}, { WHATSAPP_GLAMA_CLAIM: "  " }]) {
    assert.equal(
      GlamaClaim.fromEnv(env, PRODUCT, WHATSAPP_AGENT.path),
      undefined,
    );
  }
});

test("with no claim set there is nothing at the Glama address", async () => {
  const bare = composeWhatsAppServer(HttpConfig.fromEnv({}, PRODUCT), {
    name: "whatsapp-agent-test",
    version: "0.0.0-test",
  }).createNodeServer();
  await new Promise((resolve) => bare.listen(0, "127.0.0.1", resolve));
  try {
    const address = `http://127.0.0.1:${bare.address().port}`;
    const response = await fetch(`${address}${GLAMA_PATH}`);
    assert.equal(response.status, 404);
    await response.text();
  } finally {
    await new Promise((resolve) => bare.close(resolve));
  }
});

test("a call with no credentials is told where to sign in", async () => {
  const response = await post();
  assert.equal(response.status, 401);
  assert.equal(
    response.headers.get("www-authenticate"),
    `Bearer resource_metadata="${PUBLIC}${METADATA_PATH}"`,
  );
  await response.text();
});

test("the resource describes itself for OAuth discovery", async () => {
  const response = await fetch(`${base}${METADATA_PATH}`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    resource: `${PUBLIC}/whatsapp/mcp`,
    authorization_servers: ["https://login.calypso.so"],
    scopes_supported: ["whatsapp:read", "whatsapp:connect"],
    bearer_methods_supported: ["header"],
    resource_name: "WhatsApp Agent by Calypso",
    resource_documentation: "https://www.calypso.so/whatsapp",
  });
});

test("with replying on, the resource tells apps of the send scope, so they can ask for it", async () => {
  const replying = composeWhatsAppServer(
    HttpConfig.fromEnv(
      { WHATSAPP_TOKEN_ENC_KEY: randomBytes(32).toString("base64") },
      PRODUCT,
    ),
    { name: "whatsapp-agent-test", version: "0.0.0-test" },
    undefined,
    undefined,
    undefined,
    ReplyRollout.fromEnv(
      {
        WHATSAPP_REPLY: "on",
        WHATSAPP_REPLY_TICKET_SECRET: "a-secret-of-at-least-thirty-two-chars",
      },
      () => new ReplyCard("<html>reply</html>", {}),
    ),
  ).createNodeServer();
  await new Promise((resolve) => replying.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${replying.address().port}${METADATA_PATH}`,
    );
    const { scopes_supported } = await response.json();
    assert.deepEqual(scopes_supported, [
      "whatsapp:read",
      "whatsapp:connect",
      "whatsapp:send",
    ]);
  } finally {
    await new Promise((resolve) => replying.close(resolve));
  }
  // The preset every other part reads is not changed by it.
  assert.deepEqual(WHATSAPP_AGENT.scopes(), [
    "whatsapp:read",
    "whatsapp:connect",
  ]);
});

test("a Calypso project key is served", async () => {
  const response = await post({
    authorization: "Bearer sk-0123456789abcdef0123",
  });
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.match(body, /"name":"whatsapp-agent"/);
  assert.match(body, /never messages your customers/);
});

test("a token that is not one of ours is refused, with the reason logged", async () => {
  const response = await post({ authorization: "Bearer not-a-token" });
  assert.equal(response.status, 401);
  await response.text();
  assert.ok(
    logged.some((line) => String(line).includes("invalid_token")),
    "the request log says why it was refused",
  );
});

test("the endpoint is POST only, and other paths are not found", async () => {
  const get = await fetch(`${base}${WHATSAPP_AGENT.path}`);
  assert.equal(get.status, 405);
  const elsewhere = await fetch(`${base}/elephant/mcp`, { method: "POST" });
  assert.equal(elsewhere.status, 404);
});
