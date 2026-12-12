import type { IncomingMessage, ServerResponse } from "node:http";
import {
  HttpServer,
  type HttpServerOptions,
} from "@calypsohq/elephant-mcp-server/kit";
import type { GlamaClaim } from "./GlamaClaim.js";
import { PairingCardSpike, SPIKE_PATH } from "./spike/PairingCardSpike.js";

export type WhatsAppHttpServerOptions = HttpServerOptions & {
  /** Published under the endpoint when set; otherwise that address answers 404 like any other. */
  readonly glamaClaim?: GlamaClaim;
};

/**
 * The kit's HTTP server, plus the one public document that is ours to serve.
 *
 * The claim is answered before anything else looks at the request, so it never
 * meets the sign-in check that guards the endpoint it sits under.
 */
export class WhatsAppHttpServer extends HttpServer {
  private readonly glamaClaim?: GlamaClaim;
  private readonly logLine?: (line: Record<string, unknown>) => void;
  /** SPIKE, to be removed: the pairing card demo on its own path. */
  private readonly spike = new PairingCardSpike();

  constructor(options: WhatsAppHttpServerOptions) {
    super(options);
    this.glamaClaim = options.glamaClaim;
    this.logLine = options.log;
  }

  override async route(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const claim = this.glamaClaim;
    const path = pathOf(req);
    // SPIKE, to be removed: a demo of its own, before and apart from sign-in.
    if (path === SPIKE_PATH) return this.spike.handle(req, res);
    if (!claim || path !== claim.path) return super.route(req, res);
    const started = Date.now();
    claim.answer(req.method, res);
    this.logLine?.({
      method: req.method,
      path,
      status: res.statusCode,
      ms: Date.now() - started,
      ua: req.headers["user-agent"],
    });
  }
}

/** The request's path the way the kit reads it: no query, no trailing slash. */
function pathOf(req: IncomingMessage): string {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  return pathname.replace(/\/+$/, "") || "/";
}
