import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpCard } from "@calypsohq/elephant-mcp-server/kit";
import { consoleUrl } from "../WhatsAppConsole.js";

/**
 * The reply card: the page a host draws beside `whatsapp-draft-reply`.
 *
 * It shows the customer's last message and the draft, which the person may
 * change, and it is where they press Send. That press is the only thing
 * that sends: the card calls `whatsapp-send-reply`, a tool the model is
 * never offered. The card reaches nothing by itself, so its list of origins
 * stays empty.
 *
 * The page is built into `dist/card/reply.html` (`scripts/build-card.mjs`).
 * Its address carries a fingerprint of the page, as the other cards' do.
 */

/**
 * The fingerprints of the pages published before this one: an address that
 * was ever published keeps answering, with the page of today. When the page
 * changes, the fingerprint it had goes on this list (see `PairingCard`).
 */
const EARLIER_FINGERPRINTS: readonly string[] = [];

const address = (fingerprint: string) =>
  `ui://whatsapp/reply-${fingerprint}.html`;

export class ReplyCard extends McpCard {
  readonly name = "WhatsApp reply card";
  readonly description =
    "Shows a draft reply to a customer beside their last message. The reply is sent only when the person presses Send.";
  readonly uri: string;
  readonly domain: string;
  /** The card draws its own outline, so the host is asked to add none. */
  override readonly prefersBorder = false;

  constructor(
    private readonly page: string = ReplyCard.builtPage(),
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
      .map((uri) => new EarlierReplyAddress(this, uri));
  }

  html(): string {
    return this.page;
  }

  /** The page as the build left it, beside this file. */
  static builtPage(): string {
    const here = path.dirname(fileURLToPath(import.meta.url));
    return readFileSync(path.join(here, "reply.html"), "utf8");
  }
}

/** Today's page, answering at an address a host may still hold. */
class EarlierReplyAddress extends McpCard {
  readonly name: string;
  readonly description: string;
  readonly domain: string;

  constructor(
    private readonly card: ReplyCard,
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
