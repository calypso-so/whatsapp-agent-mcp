import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import { type DeviceSigns, onAPhone } from "../src/card/CardDevice.js";
import type {
  CardHost,
  CardReport,
  Showing,
} from "../src/card/PairingCardController.js";
import { CONNECT_TOOL, WATCH_TOOL } from "../src/card/PairingCardPayload.js";
import { ReportedRead } from "../src/card/ReportedRead.js";

/** How long one call to the server may take before the card counts it as failed. */
const CALL_TIMEOUT_MS = 30_000;
/** The most time out of view a read reports: a day. */
const MOST_HIDDEN_MS = 86_400_000;
/** The places a host may say it runs. */
const PLATFORMS = new Set(["web", "desktop", "mobile"]);

/**
 * The card's way to the host, and through it to this server's tools.
 *
 * The only file that knows the host's protocol (MCP Apps), and it leaves the
 * protocol itself to the official client. Everything the card asks of a host
 * is here: the result it was drawn for, two tool calls, a link to open, a
 * message to send, the theme and the language.
 */
export class HostLink implements CardHost {
  private readonly app = new App(
    { name: "WhatsApp pairing card", version: "1" },
    {},
    // The card's height follows its content; the client reports it.
    { autoResize: true },
  );

  /** Where the host says it runs, when it says. */
  private platform: string | undefined;
  private readonly reads = new ReportedRead((args) =>
    this.app.callServerTool(
      { name: WATCH_TOOL, arguments: args },
      { timeout: CALL_TIMEOUT_MS },
    ),
  );

  /** The result the host hands the card: now, or one it kept. */
  onDelivered: (result: unknown) => void = () => {};
  /** The host's language changed, or was learned. */
  onLocale: (locale: string | undefined) => void = () => {};
  /** The host is taking the card away. */
  onTeardown: () => void = () => {};

  async open(): Promise<void> {
    // Set before connecting: a host may deliver the result at once.
    this.app.ontoolresult = (result) => this.onDelivered(result);
    this.app.onhostcontextchanged = (context) => this.look(context);
    this.app.onteardown = () => {
      this.onTeardown();
      return {};
    };
    await this.app.connect();
    this.look(this.app.getHostContext());
  }

  watch(was: Showing, report: CardReport): Promise<unknown> {
    const { screen, touch, platform } = this.device();
    return this.reads.read(was, {
      hidden_ms: Math.min(Math.round(report.hiddenMs), MOST_HIDDEN_MS),
      failed: report.failed,
      screen,
      touch,
      ...(PLATFORMS.has(platform ?? "") ? { platform } : {}),
    });
  }

  /** The card is on the phone that would have to scan it. */
  onAPhone(): boolean {
    return onAPhone(this.device());
  }

  private device(): DeviceSigns {
    return {
      // The shorter side of the device's screen tells a phone from a computer.
      screen: Math.round(Math.min(window.screen.width, window.screen.height)),
      touch: window.matchMedia("(pointer: coarse)").matches,
      platform: this.platform,
    };
  }

  connect(): Promise<unknown> {
    return this.app.callServerTool(
      { name: CONNECT_TOOL, arguments: {} },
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
    const { theme, styles, locale, platform } = context as {
      theme?: "light" | "dark";
      styles?: { variables?: Record<string, string> };
      locale?: string;
      platform?: string;
    };
    if (platform) this.platform = platform;
    if (theme) applyDocumentTheme(theme);
    if (styles?.variables) {
      applyHostStyleVariables(
        styles.variables as Parameters<typeof applyHostStyleVariables>[0],
      );
    }
    if (locale) this.onLocale(locale);
  }
}
