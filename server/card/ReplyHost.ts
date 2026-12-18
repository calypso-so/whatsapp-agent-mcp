import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import type { ReplyCardHost } from "../src/card/ReplyCardController.js";
import { SEND_TOOL } from "../src/card/ReplyCardPayload.js";

/**
 * How long the send may take before the card stops waiting. Longer than the
 * server waits for the console, so a slow send is answered by the server
 * ("not confirmed") and not cut off here.
 */
const SEND_TIMEOUT_MS = 28_000;

/**
 * What the conversation is told once the reply has left. It is for the
 * assistant, not the person: without it the assistant may offer to send
 * what has already gone.
 */
const TOLD_SENT =
  "The user pressed Send in the WhatsApp reply card and the reply was sent. Do not draft or send it again.";

/**
 * The reply card's way to the host, and through it to the one tool the card
 * calls. The only file of that card that knows the host's protocol (MCP
 * Apps), and it leaves the protocol itself to the official client.
 */
export class ReplyHost implements ReplyCardHost {
  private readonly app = new App(
    { name: "WhatsApp reply card", version: "1" },
    {},
    // The card's height follows its content; the client reports it.
    { autoResize: true },
  );

  /** The result the host hands the card: now, or one it kept. */
  onDelivered: (result: unknown) => void = () => {};
  /** The host's language changed, or was learned. */
  onLocale: (locale: string | undefined) => void = () => {};

  async open(): Promise<void> {
    // Set before connecting: a host may deliver the result at once.
    this.app.ontoolresult = (result) => this.onDelivered(result);
    this.app.onhostcontextchanged = (context) => this.look(context);
    await this.app.connect();
    this.look(this.app.getHostContext());
  }

  send(ticket: string, text: string): Promise<unknown> {
    return this.app.callServerTool(
      { name: SEND_TOOL, arguments: { ticket, text } },
      { timeout: SEND_TIMEOUT_MS },
    );
  }

  tell(): void {
    // A host that takes no word from a card is simply not told.
    this.app
      .updateModelContext({ content: [{ type: "text", text: TOLD_SENT }] })
      .catch(() => {});
  }

  /** True when the host opened the link; false when it would not or could not. */
  async openLink(url: string): Promise<boolean> {
    try {
      const { isError } = await this.app.openLink({ url });
      return !isError;
    } catch {
      return false;
    }
  }

  /** Sent as the person's own next message, and only on their press. */
  async say(text: string): Promise<void> {
    try {
      await this.app.sendMessage({
        role: "user",
        content: [{ type: "text", text }],
      });
    } catch {
      // A host that takes no messages from a card leaves the button without effect.
    }
  }

  private look(
    context: ReturnType<App["getHostContext"]> | Record<string, unknown>,
  ): void {
    if (!context) return;
    const { theme, styles, locale } = context as {
      theme?: "light" | "dark";
      styles?: { variables?: Record<string, string> };
      locale?: string;
    };
    if (theme) applyDocumentTheme(theme);
    if (styles?.variables) {
      applyHostStyleVariables(
        styles.variables as Parameters<typeof applyHostStyleVariables>[0],
      );
    }
    if (locale) this.onLocale(locale);
  }
}
