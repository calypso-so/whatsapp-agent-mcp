import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import { consoleUrl } from "../WhatsAppConsole.js";

/**
 * The pairing card: the page a host draws beside `whatsapp-connect-line`
 * and beside `whatsapp-connection-status`.
 *
 * From the connection check it opens on a welcome for a line that was never
 * linked: what WhatsApp Agent does, why it is safe, and one button that
 * starts the pairing. For a line that was linked before it opens on a report
 * of that line: where it stands, when it last linked, and the same button.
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

/**
 * The fingerprints of the pages published before this one.
 *
 * A host keeps the tool list it was given, the card's address in it, until
 * it reads the server's list again, and it asks for the page by that address
 * each time it draws the card. So an address that was ever published keeps
 * answering, with the page of today. When the page changes, the fingerprint
 * it had goes on this list.
 */
const EARLIER_FINGERPRINTS = [
  "b70b1978f0ff",
  "89a9625640e8",
  "c91829103159",
  "cf82cfa15667",
  "bb343ebf2a1c",
];

const address = (fingerprint: string) =>
  `ui://whatsapp/pairing-${fingerprint}.html`;

export class PairingCard extends McpCard {
  readonly name = "WhatsApp pairing card";
  readonly description =
    "Shows the WhatsApp pairing code, renews it by itself and confirms when the phone is linked.";
  readonly uri: string;
  readonly domain: string;
  /** The card draws its own outline, so the host is asked to add none. */
  override readonly prefersBorder = false;

  constructor(
    private readonly page: string = PairingCard.builtPage(),
    env: NodeJS.ProcessEnv = process.env,
  ) {
    super();
    const fingerprint = createHash("sha256").update(page).digest("hex");
    this.uri = address(fingerprint.slice(0, 12));
    this.domain = consoleUrl(env);
  }

  /** This page under each address an earlier page was published under. */
  earlier(): readonly McpCard[] {
    return EARLIER_FINGERPRINTS.map(address)
      .filter((uri) => uri !== this.uri)
      .map((uri) => new EarlierAddress(this, uri));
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

/** Today's page, answering at an address a host may still hold. */
class EarlierAddress extends McpCard {
  readonly name: string;
  readonly description: string;
  readonly domain: string;

  constructor(
    private readonly card: PairingCard,
    readonly uri: string,
  ) {
    super();
    this.name = `${card.name}, at ${uri}`;
    this.description = card.description;
    this.domain = card.domain;
  }

  html(): string {
    return this.card.html();
  }

  /** As the card of today describes itself: the same limits and the same outline. */
  override meta() {
    return this.card.meta();
  }
}
