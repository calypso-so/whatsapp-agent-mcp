#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpConfig } from "@calypsohq/elephant-mcp-server/kit";
import dotenv from "dotenv";
import { GlamaClaim } from "./GlamaClaim.js";
import { WHATSAPP_AGENT } from "./preset.js";
import { composeWhatsAppServer, PRODUCT } from "./server.js";
import { consoleUrl } from "./WhatsAppConsole.js";
import type { PackageInfo } from "./WhatsAppMcpServer.js";

async function loadPackageInfo(): Promise<PackageInfo> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const raw = await readFile(path.join(here, "..", "package.json"), "utf8");
  const { name, version } = JSON.parse(raw) as PackageInfo;
  return { name, version };
}

async function main(): Promise<void> {
  dotenv.config();
  const packageInfo = await loadPackageInfo();
  const config = HttpConfig.fromEnv(process.env, PRODUCT);
  const glamaClaim = GlamaClaim.fromEnv(
    process.env,
    PRODUCT,
    WHATSAPP_AGENT.path,
  );
  // A console address that is not https stops the server here, not a user's call.
  consoleUrl(process.env);
  composeWhatsAppServer(config, packageInfo, glamaClaim)
    .createNodeServer()
    .listen(config.port, () => {
      console.log(
        `WhatsApp Agent MCP ${packageInfo.version} listening on :${config.port} as ${config.publicBaseUrl}; OAuth ${config.oauthEnabled ? "on" : "off"}`,
      );
    });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
