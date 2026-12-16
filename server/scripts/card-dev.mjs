// A local stand-in for a host and for the pairing runtime, to see the
// pairing card work without ChatGPT and without a phone.
//
//   npm run build && npm run card:dev     then open http://localhost:8767
//
// It serves a page that plays the host's part (card/dev/host.html) and the
// real MCP server built from dist/, with the card on. Only the two things
// outside this repository are made up: the Calypso API's view of the line,
// and the runtime, which here issues made-up codes on WhatsApp's rhythm.
// Nothing leaves this machine, and nothing here is part of the published
// server.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  RateLimiter,
  StatelessMcpEndpoint,
} from "@calypsohq/elephant-mcp-server/kit";
import { NowCardRollout } from "../dist/card/NowCardRollout.js";
import { PairingCardRollout } from "../dist/card/PairingCardRollout.js";
import { WHATSAPP_AGENT } from "../dist/preset.js";
import { createWhatsAppMcpServer } from "../dist/WhatsAppMcpServer.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8767);
// The stand-in host draws the welcome, so it is told to use the card's button.
process.env.WHATSAPP_SETUP_CARD_HOSTS = "ChatGPT";
process.env.WHATSAPP_NOW_CARD_HOSTS = "ChatGPT";
const TEAM = "dev-team";
const MINUTE_MS = 60_000;

/**
 * What the made-up API remembers of the line: "never" linked, linked
 * "before" and not now, or dropped and coming "back" by itself.
 */
let history = "never";

/** Who the made-up API says is waiting: "some", "many", "none" or "unlinked". */
let waiting = "some";
const WAITING = [
  ["Maria Gonzalez", 42, "nobody", "Hola, sigue disponible el turno de las 5?"],
  ["Carlos Ruiz", 17, "Ana", "I paid yesterday but still no confirmation"],
  ["Lucia Perez", 6, "Calypso Agent", "Can I change my booking to Friday?"],
  ["John Smith", 3, "nobody", "Do you open on Sundays?"],
  ["Paula Diaz", 2, "Ana", "Gracias!"],
];

/** The made-up runtime: one line, codes of 60 s then 20 s, six in all. */
const runtime = {
  /** How many times faster than WhatsApp the codes turn over. */
  speed: 1,
  startedAt: 0,
  connected: false,
  connectedAt: 0,
  run: 0,
  start() {
    this.startedAt = Date.now();
    this.connected = false;
    this.run += 1;
  },
  reset() {
    this.startedAt = 0;
    this.connected = false;
  },
  status() {
    if (this.connected) return { status: "connected", connected: true };
    if (!this.startedAt) return { status: "idle", connected: false };
    const first = 60_000 / this.speed;
    const later = 20_000 / this.speed;
    const elapsed = Date.now() - this.startedAt;
    if (elapsed >= first + 5 * later) {
      return {
        status: "pairing",
        connected: false,
        last_error: "QR refs attempts ended",
      };
    }
    const seq = elapsed < first ? 1 : 2 + Math.floor((elapsed - first) / later);
    const issued = this.startedAt + (seq === 1 ? 0 : first + (seq - 2) * later);
    return {
      status: "pairing",
      connected: false,
      qr: `2@DEV-${this.run}-${seq},MADE-UP-NOT-A-REAL-CODE,${TEAM}`,
      qr_updated_at_unix: issued,
      metadata: {
        pairingStartedAtUnix: this.startedAt,
        pairingQrExpiresAtUnix: issued + 60_000,
        pairingCodeExpiresAtUnix: issued + (seq === 1 ? first : later),
        pairingCodeSeq: seq,
      },
    };
  },
};

// The server's two outside calls, answered here.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const { pathname, searchParams } = new URL(String(url));
  if (pathname.endsWith("/whatsapp/connection")) {
    const now = Date.now();
    const at = (ms) => new Date(ms).toISOString();
    return Response.json({
      workspace_id: TEAM,
      state: runtime.connected
        ? "connected"
        : history === "back"
          ? "reconnecting"
          : "not_connected",
      connected: runtime.connected,
      receiving_new_conversations: runtime.connected,
      can_pair_by_qr: !runtime.connected && history !== "back",
      ...(runtime.connected
        ? { last_connected_at: at(runtime.connectedAt) }
        : history === "never"
          ? {}
          : {
              last_connected_at: at(now - 372 * MINUTE_MS),
              last_disconnected_at: at(
                now - (history === "back" ? 1 : 12) * MINUTE_MS,
              ),
            }),
      as_of: at(now),
    });
  }
  if (pathname.endsWith("/whatsapp/overview")) {
    const linked = waiting !== "unlinked";
    const count = { some: 3, many: 12, none: 0, unlinked: 0 }[waiting];
    return Response.json({
      boards: linked
        ? [
            {
              board: "sales",
              name: "Sales",
              open_chats: 11,
              unanswered: count,
              unread: count ? 5 : 0,
              taken: 4,
              agent_on: true,
            },
            {
              board: "support",
              name: "Support",
              open_chats: 6,
              unanswered: 0,
              unread: 0,
              taken: 2,
              agent_on: true,
            },
          ]
        : [],
      inbox: 0,
      groups: 0,
      longest_wait_minutes: count ? 42 : null,
      line: linked ? "personal_qr" : null,
      lines: linked ? ["personal_qr"] : [],
      open_now: linked ? true : null,
    });
  }
  if (pathname.endsWith("/whatsapp/chats")) {
    const total = { some: 3, many: 12, none: 0, unlinked: 0 }[waiting];
    const limit = Number(searchParams.get("limit")) || 25;
    return Response.json({
      chats: WAITING.slice(0, Math.min(total, limit)).map(
        ([contact, minutes, owner, last], at) => ({
          chat: `dev-${at}`,
          contact,
          phone: null,
          board: "Sales",
          column: "New",
          owner,
          waiting_minutes: minutes,
          unread: 1,
          last_message: last,
          last_activity: null,
          group: false,
        }),
      ),
      total,
      next_cursor: null,
    });
  }
  if (pathname.includes("/api/channel-runtime/")) {
    if (init?.method === "POST") {
      const given = runtime.status();
      const fresh = searchParams.get("forceNew") === "true";
      if (fresh || given.status === "idle" || given.last_error) runtime.start();
    }
    return Response.json(runtime.status());
  }
  return realFetch(url, init);
};

const rollout = PairingCardRollout.fromEnv({
  WHATSAPP_PAIRING_CARD_TEAMS: TEAM,
});
const nowCard = NowCardRollout.fromEnv({ WHATSAPP_NOW_CARD: "on" });

/**
 * The real endpoint, as production serves it, for one made-up caller: the
 * kit's transport and budget, and this repository's server behind them.
 */
class DevEndpoint extends StatelessMcpEndpoint {
  async serverFor() {
    return createWhatsAppMcpServer({
      preset: WHATSAPP_AGENT,
      api: {
        apiKey: "sk-dev-0123456789abcdef",
        apiBaseUrl: "https://api.dev.invalid/v1",
      },
      packageInfo: { name: "whatsapp-agent-dev", version: "dev" },
      principal: "grant:dev",
      scopes: ["whatsapp:read", "whatsapp:connect"],
      // Named as the host whose words are being tried: one seen drawing the card.
      grant: { id: "dev", team: TEAM, clientName: "ChatGPT" },
      pairing: {
        consoleOrigin: "https://console.dev.invalid",
        teamId: TEAM,
        accessToken: "dev-token",
      },
      pairingCard: rollout,
      nowCard,
      toolLine: {
        record: (call, found) =>
          console.log(
            "tool",
            call.tool,
            found?.kind ?? "",
            found?.state ?? found?.code ?? "",
          ),
      },
    });
  }
}

const endpoint = new DevEndpoint({
  preset: WHATSAPP_AGENT,
  // Everyone who reaches this machine's port is the one made-up caller.
  authenticator: {
    authenticate: async () => ({
      principal: "grant:dev",
      scopes: ["whatsapp:read", "whatsapp:connect"],
    }),
  },
  limiter: new RateLimiter(100_000),
});

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

createServer(async (req, res) => {
  try {
    const { pathname, searchParams } = new URL(
      req.url ?? "/",
      "http://localhost",
    );
    if (req.method === "GET" && pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(readFileSync(path.join(here, "..", "card", "dev", "host.html")));
      return;
    }
    if (req.method === "POST" && pathname === "/mcp") {
      await endpoint.handle(req, res, await readJson(req));
      return;
    }
    if (req.method === "POST" && pathname === "/dev/scan") {
      runtime.connected = true;
      runtime.connectedAt = Date.now();
    } else if (req.method === "POST" && pathname === "/dev/reset")
      runtime.reset();
    else if (req.method === "POST" && pathname === "/dev/waiting") {
      const is = searchParams.get("is");
      waiting = ["many", "none", "unlinked"].includes(is) ? is : "some";
    } else if (req.method === "POST" && pathname === "/dev/line") {
      const was = searchParams.get("was");
      history = ["before", "back"].includes(was) ? was : "never";
      runtime.reset();
    } else if (req.method === "POST" && pathname === "/dev/speed") {
      runtime.speed = Math.max(1, Number(searchParams.get("x")) || 1);
    } else {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ speed: runtime.speed, ...runtime.status() }));
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(PORT, () => {
  console.log(`Pairing card stand-in host on http://localhost:${PORT}`);
});
