import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { HttpConfig } from "@calypsohq/elephant-mcp-server/kit";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { PRODUCT } from "../dist/server.js";

// server.json is what the MCP Registry lists. The registry refuses a server
// whose npm package does not carry the same name (`mcpName`) at the same
// version, so the two files are held together here, not found out at publish.

const read = (path) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const pkg = read("../package.json");
const server = read("../server.json");
const local = server.packages[0];

test("server.json and package.json name the same server and version", () => {
  assert.equal(server.name, "io.github.calypso-so/whatsapp-agent-mcp-server");
  assert.equal(pkg.mcpName, server.name);
  assert.equal(server.version, pkg.version);
  assert.equal(local.registryType, "npm");
  assert.equal(local.identifier, pkg.name);
  assert.equal(local.version, pkg.version);
});

test("server.json stays inside the registry's limits", () => {
  assert.ok(
    server.description.length <= 100,
    "description is 100 characters at most",
  );
  assert.ok(server.title.length <= 100, "title is 100 characters at most");
  assert.match(server.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
});

test("server.json points at the hosted endpoint and this repository", () => {
  assert.deepEqual(server.remotes, [
    {
      type: "streamable-http",
      url: WHATSAPP_AGENT.resourceUrl(`${PRODUCT.publicBaseUrl}/`),
    },
  ]);
  assert.equal(
    server.repository.url,
    "https://github.com/calypso-so/whatsapp-agent-mcp",
  );
  assert.equal(server.repository.subfolder, "server");
});

test("server.json describes the local server as it really runs", () => {
  // The package is the same HTTP server on the caller's machine, not a stdio one.
  assert.equal(local.transport.type, "streamable-http");
  assert.equal(
    local.transport.url,
    `http://localhost:{PORT}${WHATSAPP_AGENT.path}`,
  );

  const variables = local.environmentVariables;
  assert.deepEqual(
    variables.map((variable) => variable.name),
    ["PORT", "CALYPSO_API_BASE_URL", `${PRODUCT.prefix}_REQUESTS_PER_MINUTE`],
  );
  // Nothing is required to start it, and the port it documents is the port it takes.
  for (const variable of variables) assert.equal(variable.isRequired, false);
  const defaults = HttpConfig.fromEnv({}, PRODUCT);
  assert.equal(variables[0].default, String(defaults.port));
  assert.equal(variables[2].default, String(defaults.requestsPerMinute));
});

test("server.json says a local server is called with a Calypso API key", () => {
  const [authorization] = local.transport.headers;
  assert.equal(authorization.name, "Authorization");
  assert.equal(authorization.value, "Bearer {calypso_api_key}");
  assert.equal(authorization.isRequired, true);
  assert.equal(authorization.isSecret, true);
  assert.equal(authorization.variables.calypso_api_key.isSecret, true);
});
