import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import { consoleUrl } from "../WhatsAppConsole.js";

/**
 * The pairing card: the page a host draws beside `whatsapp-connect-line`.
 *
 * It shows the code, counts it down, swaps the next one in by itself and
 * turns green when the phone is linked. It reaches nothing by itself: every
 * read goes through the host to this server's own tools, so its list of
 * origins stays empty.
 *
 * The page is built into `dist/card/pairing.html` (`scripts/build-card.mjs`).
 * Its address carries a fingerprint of the page, so a host that kept an
 * older page under an older address never mixes it with a newer server.
 */
export class PairingCard extends McpCard {
  readonly name = "WhatsApp pairing card";
  readonly description =
    "Shows the WhatsApp pairing code, renews it by itself and confirms when the phone is linked.";
  readonly uri: string;
  readonly domain: string;

  constructor(
    private readonly page: string = PairingCard.builtPage(),
    env: NodeJS.ProcessEnv = process.env,
  ) {
    super();
    const fingerprint = createHash("sha256").update(page).digest("hex");
    this.uri = `ui://whatsapp/pairing-${fingerprint.slice(0, 12)}.html`;
    this.domain = consoleUrl(env);
  }

  html(): string {
    return this.page;
  }

  /** The page as the build left it, beside this file. */
  static builtPage(): string {
    const here = path.dirname(fileURLToPath(import.meta.url));
    return readFileSync(path.join(here, "pairing.html"), "utf8");
  }
}
