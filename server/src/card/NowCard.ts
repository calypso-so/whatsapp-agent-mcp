import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import { consoleUrl } from "../WhatsAppConsole.js";

/**
 * The "right now" card: the page a host draws beside `whatsapp-overview`.
 *
 * It shows how many customers are waiting on the team and the few who have
 * waited longest, each with a wait that keeps counting, or that nobody is
 * waiting. The same page holds the plan faces (`PlanView`): the period's
 * messages, boards paused at the limit, which plan fits and boards open
 * again. All it shows came from this server, with the result it was drawn
 * for or with its one look of its own, so its list of origins stays empty.
 *
 * The page is built into `dist/card/now.html` (`scripts/build-card.mjs`).
 * Its address carries a fingerprint of the page, so a host that kept an
 * older page under an older address never mixes it with a newer server.
 */

/**
 * The fingerprints of the pages published before this one: an address that
 * was ever published keeps answering, with the page of today. When the page
 * changes, the fingerprint it had goes on this list (see `PairingCard`).
 */
const EARLIER_FINGERPRINTS: readonly string[] = [
  "5a0471618ba3",
  "8e66f25fa16e",
];

const address = (fingerprint: string) =>
  `ui://whatsapp/now-${fingerprint}.html`;

export class NowCard extends McpCard {
  readonly name = "WhatsApp right now card";
  readonly description =
    "Shows how many customers are waiting for a reply on WhatsApp and the ones who have waited longest, and how the workspace's messages for the period stand.";
  readonly uri: string;
  readonly domain: string;
  /** The card draws its own outline, so the host is asked to add none. */
  override readonly prefersBorder = false;

  constructor(
    private readonly page: string = NowCard.builtPage(),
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
      .map((uri) => new EarlierNowAddress(this, uri));
  }

  html(): string {
    return this.page;
  }

  /** The page as the build left it, beside this file. */
  static builtPage(): string {
    const here = path.dirname(fileURLToPath(import.meta.url));
    return readFileSync(path.join(here, "now.html"), "utf8");
  }
}

/** Today's page, answering at an address a host may still hold. */
class EarlierNowAddress extends McpCard {
  readonly name: string;
  readonly description: string;
  readonly domain: string;

  constructor(
    private readonly card: NowCard,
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

  override meta() {
    return this.card.meta();
  }
}
