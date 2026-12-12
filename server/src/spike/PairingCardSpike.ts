import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import QRCode from "qrcode";
import { z } from "zod";

/**
 * SPIKE, to be removed: a pairing card inside ChatGPT and Claude (MCP Apps).
 *
 * A demo endpoint of its own, `/spike/pairing-card/mcp`, beside the real one.
 * It takes no credential and touches nothing real: no grant, no token, no
 * console, no runtime, no Slack. Its codes are made up and link nothing. It
 * exists to show on a real host that the card is drawn, that the result's
 * `_meta` reaches the card and not the model, that the card can call a tool
 * the model is never offered, and that a phone reads the QR code. See
 * `spike/pairing-card/README.md`.
 */
export const SPIKE_PATH = "/spike/pairing-card/mcp";

const CARD_URI = "ui://whatsapp/pairing-card-spike-v1.html";
const MIME = "text/html;profile=mcp-app";
/** Baileys' rhythm: the first code lives 60 s, the next five 20 s each. */
const FIRST_MS = 60_000;
const NEXT_MS = 20_000;
const MAX_CODES = 6;
/** Demo pairings kept in memory; the oldest goes first past this. */
const MAX_PAIRINGS = 500;
const MAX_BODY = 64 * 1024;

const UI_META = {
  ui: {
    csp: { connectDomains: [], resourceDomains: [] },
    domain: "https://whatsapp.calypso.so",
    prefersBorder: true,
  },
};

type Pairing = {
  id: string;
  startedAt: number;
  connected: boolean;
  salt: string;
};

type Standing =
  | { state: "connected" }
  | { state: "expired"; attempt: number }
  | { state: "pairing"; attempt: number; expiresAt: number; text: string };

const here = path.dirname(fileURLToPath(import.meta.url));

/** The card, read once; the logo is a `data:` image so the card loads nothing. */
function loadCard(): string {
  const card = readFileSync(
    path.join(here, "..", "..", "spike", "pairing-card", "card.html"),
    "utf8",
  );
  let logo = "";
  try {
    const png = readFileSync(
      path.join(here, "..", "..", "..", "assets", "icon.png"),
    );
    logo = `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    logo = "";
  }
  return card.replace("{{LOGO}}", logo);
}

function log(evt: string, fields: Record<string, unknown> = {}): void {
  console.log(
    JSON.stringify({
      evt: `spike:${evt}`,
      at: new Date().toISOString(),
      ...fields,
    }),
  );
}

export class PairingCardSpike {
  private readonly pairings = new Map<string, Pairing>();
  private card: string | null = null;

  /** Answers the spike's own path; every other request is not its business. */
  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      if (req.method !== "POST") {
        res.writeHead(405, { Allow: "POST" });
        res.end();
        return;
      }
      const body = await PairingCardSpike.readJson(req);
      if (body === undefined) {
        res.writeHead(400);
        res.end();
        return;
      }
      PairingCardSpike.logRequest(body, req);
      const server = this.buildServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (error) {
      log("error", {
        message: error instanceof Error ? error.message : String(error),
      });
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  }

  private cardHtml(): string {
    this.card ??= loadCard();
    return this.card;
  }

  private start(): Pairing {
    if (this.pairings.size >= MAX_PAIRINGS) {
      const oldest = this.pairings.keys().next().value;
      if (oldest) this.pairings.delete(oldest);
    }
    const pairing: Pairing = {
      id: randomBytes(6).toString("hex"),
      startedAt: Date.now(),
      connected: false,
      salt: randomBytes(4).toString("hex"),
    };
    this.pairings.set(pairing.id, pairing);
    return pairing;
  }

  /** Where a demo pairing stands, from its own clock, as the runtime would say. */
  static standing(pairing: Pairing, now = Date.now()): Standing {
    if (pairing.connected) return { state: "connected" };
    const elapsed = now - pairing.startedAt;
    if (elapsed >= FIRST_MS + (MAX_CODES - 1) * NEXT_MS) {
      return { state: "expired", attempt: MAX_CODES };
    }
    const attempt =
      elapsed < FIRST_MS ? 1 : 2 + Math.floor((elapsed - FIRST_MS) / NEXT_MS);
    const expiresAt = pairing.startedAt + FIRST_MS + (attempt - 1) * NEXT_MS;
    // Shaped like a WhatsApp pairing string, but it links nothing.
    const text = `2@SPIKE-${pairing.salt}-${attempt},DEMO-ONLY-NOT-A-REAL-CODE,${pairing.id}`;
    return { state: "pairing", attempt, expiresAt, text };
  }

  private async answer(pairing: Pairing) {
    const stand = PairingCardSpike.standing(pairing);
    const seconds =
      stand.state === "pairing"
        ? Math.max(0, Math.floor((stand.expiresAt - Date.now()) / 1000) - 5)
        : 0;
    const words = {
      pairing:
        "The card above shows the code and renews it by itself until the phone is linked. Ask the user to scan it: WhatsApp → Linked devices → Link a device. If the card does not show, give them the link.",
      connected: "The WhatsApp line is connected.",
      expired: "The codes ran out unscanned. The card offers to start again.",
    }[stand.state];
    // What the model reads. Never the code.
    const shown = {
      state: stand.state,
      pairing_id: pairing.id,
      ...(stand.state === "pairing"
        ? { attempt: stand.attempt, qr_valid_for_seconds: seconds }
        : {}),
      pairing_link: "https://whatsapp.calypso.so/channels",
      next_step: words,
      demo: "Spike demo: the code is made up and links nothing.",
    };
    // Only the card receives `_meta` (OpenAI reference, "Tool results").
    const meta: Record<string, unknown> = {
      id: pairing.id,
      state: stand.state,
    };
    if (stand.state === "pairing") {
      meta.svg = await QRCode.toString(stand.text, {
        type: "svg",
        margin: 2,
        errorCorrectionLevel: "M",
      });
      meta.seq = stand.attempt;
      meta.expiresInMs = Math.max(0, stand.expiresAt - Date.now());
    }
    return {
      content: [{ type: "text" as const, text: JSON.stringify(shown) }],
      structuredContent: shown,
      _meta: { pairing: meta },
    };
  }

  private buildServer(): McpServer {
    const server = new McpServer(
      { name: "whatsapp-pairing-card-spike", version: "0.0.1" },
      {
        capabilities: { logging: {} },
        instructions:
          "Spike demo of a pairing card. When the user asks to connect or pair WhatsApp, call whatsapp-connect-line-demo once. The card renews the code and confirms the link by itself: do not call it again unless the user asks for a new pairing. Never describe or transcribe the QR code.",
      },
    );

    server.registerResource(
      "WhatsApp pairing card (spike)",
      CARD_URI,
      {
        mimeType: MIME,
        description:
          "Shows the WhatsApp pairing code, renews it and confirms the link.",
        _meta: UI_META,
      },
      async () => {
        log("resource_read", { uri: CARD_URI });
        return {
          contents: [
            {
              uri: CARD_URI,
              mimeType: MIME,
              text: this.cardHtml(),
              _meta: UI_META,
            },
          ],
        };
      },
    );

    server.registerTool(
      "whatsapp-connect-line-demo",
      {
        title: "Connect WhatsApp (demo)",
        description:
          "Spike demo. Starts a made-up WhatsApp pairing and shows the pairing card, which draws the QR code, renews it by itself and confirms when the phone is linked. Use it when the user asks to connect or pair WhatsApp. Call it once; never describe the code.",
        inputSchema: {},
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
        _meta: {
          ui: { resourceUri: CARD_URI },
          "openai/outputTemplate": CARD_URI,
        },
      },
      async () => {
        const pairing = this.start();
        log("tool", {
          name: "whatsapp-connect-line-demo",
          pairing: pairing.id,
        });
        return this.answer(pairing);
      },
    );

    server.registerTool(
      "whatsapp-pairing-refresh",
      {
        title: "Refresh the pairing card",
        description:
          "Called by the pairing card only: the pairing's state and its current code.",
        inputSchema: {
          pairing_id: z.string().max(32),
          restart: z.boolean().optional(),
          simulate_scan: z.boolean().optional(),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        _meta: { ui: { visibility: ["app"] }, "openai/widgetAccessible": true },
      },
      async ({ pairing_id, restart, simulate_scan }) => {
        let pairing = this.pairings.get(pairing_id);
        if (!pairing || restart) pairing = this.start();
        if (simulate_scan) pairing.connected = true;
        log("tool", {
          name: "whatsapp-pairing-refresh",
          pairing: pairing.id,
          restart: Boolean(restart),
          scan: Boolean(simulate_scan),
          state: PairingCardSpike.standing(pairing).state,
        });
        return this.answer(pairing);
      },
    );

    return server;
  }

  private static async readJson(req: IncomingMessage): Promise<unknown> {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY) return undefined;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  /** What a host declares when it connects: which hosts say they draw cards. */
  private static logRequest(body: unknown, req: IncomingMessage): void {
    for (const msg of Array.isArray(body) ? body : [body]) {
      if (!msg || typeof msg !== "object") continue;
      const m = msg as {
        method?: string;
        params?: Record<string, unknown> & {
          name?: string;
          uri?: string;
          clientInfo?: unknown;
          capabilities?: unknown;
          protocolVersion?: unknown;
        };
      };
      if (m.method === "initialize") {
        log("initialize", {
          client: m.params?.clientInfo,
          protocol: m.params?.protocolVersion,
          capabilities: m.params?.capabilities,
          ua: String(req.headers["user-agent"] ?? "").slice(0, 80),
        });
      } else if (m.method && m.method !== "notifications/initialized") {
        log("rpc", {
          method: m.method,
          tool: m.params?.name,
          uri: m.params?.uri,
        });
      }
    }
  }
}
