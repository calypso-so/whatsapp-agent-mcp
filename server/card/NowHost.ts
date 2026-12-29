import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import {
  type PlanPress,
  type PlanShowing,
  USAGE_WATCH_TOOL,
} from "../src/card/PlanCardPayload.js";

/** How long one call to the server may take before the card counts it as failed. */
const CALL_TIMEOUT_MS = 30_000;

/**
 * The "right now" card's way to the host. The only file of that card that
 * knows the host's protocol (MCP Apps), and it leaves the protocol itself to
 * the official client. The card asks little: the result it was drawn for, a
 * link to open, a message to send, the theme and the language. It calls one
 * tool, which only reads: the plan faces' look at whether paused boards
 * have opened again.
 */
export class NowHost {
  private readonly app = new App(
    { name: "WhatsApp right now card", version: "1" },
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

  /**
   * How the plan stands now, for the plan faces. What the card was showing,
   * and a button the person pressed, go with the read: the server's notes
   * for its operators, and nothing the answer depends on.
   */
  watchUsage(report: {
    was?: PlanShowing;
    pressed?: PlanPress;
  }): Promise<unknown> {
    return this.app.callServerTool(
      { name: USAGE_WATCH_TOOL, arguments: report },
      { timeout: CALL_TIMEOUT_MS },
    );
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
