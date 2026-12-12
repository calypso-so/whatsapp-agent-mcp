// SPIKE, to be removed with src/spike/: the pairing card demo stays on its own
// path, needs no credential, and never puts the code where the model reads.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { HttpConfig } from "@calypsohq/elephant-mcp-server/kit";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { composeWhatsAppServer, PRODUCT } from "../dist/server.js";
import { SPIKE_PATH } from "../dist/spike/PairingCardSpike.js";

let node;
let base;
let realLog;

before(async () => {
  const config = HttpConfig.fromEnv(
    { WHATSAPP_TOKEN_ENC_KEY: randomBytes(32).toString("base64") },
    PRODUCT,
  );
  realLog = console.log;
  console.log = () => {};
  node = composeWhatsAppServer(config, {
    name: "whatsapp-agent-test",
    version: "0.0.0-test",
  }).createNodeServer();
  await new Promise((resolve) => node.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${node.address().port}`;
});

after(async () => {
  console.log = realLog;
  await new Promise((resolve) => node.close(resolve));
});

let id = 1;
async function rpc(path, method, params) {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }),
  });
  const text = await res.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5))
    .pop();
  return { status: res.status, body: data ? JSON.parse(data) : text };
}

test("the demo answers on its own path with no credential, and the real endpoint still asks for one", async () => {
  const demo = await rpc(SPIKE_PATH, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "spike-test", version: "0" },
  });
  assert.equal(demo.status, 200);
  assert.equal(demo.body.result.serverInfo.name, "whatsapp-pairing-card-spike");
  const real = await rpc(WHATSAPP_AGENT.path, "tools/list", {});
  assert.equal(real.status, 401);
});

test("the demo offers its card and one card-only tool", async () => {
  const { body } = await rpc(SPIKE_PATH, "tools/list", {});
  const tools = Object.fromEntries(body.result.tools.map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(tools).sort(), [
    "whatsapp-connect-line-demo",
    "whatsapp-pairing-refresh",
  ]);
  const uri = tools["whatsapp-connect-line-demo"]._meta.ui.resourceUri;
  assert.deepEqual(tools["whatsapp-pairing-refresh"]._meta.ui.visibility, [
    "app",
  ]);
  const card = await rpc(SPIKE_PATH, "resources/read", { uri });
  const contents = card.body.result.contents[0];
  assert.equal(contents.mimeType, "text/html;profile=mcp-app");
  assert.deepEqual(contents._meta.ui.csp, {
    connectDomains: [],
    resourceDomains: [],
  });
  assert.match(contents.text, /ui\/initialize/);
  assert.ok(!contents.text.includes("{{LOGO}}"));
});

test("the code goes only to the card: the model's part never holds it", async () => {
  const { body } = await rpc(SPIKE_PATH, "tools/call", {
    name: "whatsapp-connect-line-demo",
    arguments: {},
  });
  const result = body.result;
  assert.equal(result.structuredContent.state, "pairing");
  assert.match(result._meta.pairing.svg, /^<svg/);
  assert.equal(result._meta.pairing.seq, 1);
  const visible = JSON.stringify({
    content: result.content,
    structuredContent: result.structuredContent,
  });
  assert.ok(!visible.includes("SPIKE-"));
  assert.ok(!visible.includes("<svg"));

  const scanned = await rpc(SPIKE_PATH, "tools/call", {
    name: "whatsapp-pairing-refresh",
    arguments: { pairing_id: result._meta.pairing.id, simulate_scan: true },
  });
  assert.equal(scanned.body.result.structuredContent.state, "connected");
});
