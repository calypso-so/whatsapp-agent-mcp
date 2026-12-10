/**
 * The pairing, through the console's own door.
 *
 * The channel runtime that holds a WhatsApp line takes no credential of its
 * own; the Calypso app fronts it (`/api/channel-runtime/**`) and checks, on
 * every call, that the caller is signed in, belongs to the workspace, that
 * the workspace has a plan, and that a free workspace still has room for a
 * line. This server knocks on that same door, on the host that issued the
 * person's access token (the authorization server, which also serves the
 * proxy), with that token, so it inherits every one of those checks instead
 * of copying them. The issuer verifies its own token there: audience, scope
 * `whatsapp:connect`, a live grant, the workspace, and that the path is a
 * pairing path and nothing else.
 */

export type PairingRefusal =
  | "full"
  | "unentitled"
  | "forbidden"
  | "unauthorized"
  | "unavailable";

/** The console refused or could not answer; `kind` says which, in words the tool owns. */
export class PairingRefused extends Error {
  constructor(
    readonly kind: PairingRefusal,
    detail: string,
    /** The console's HTTP status; null when it did not answer at all. */
    readonly httpStatus: number | null = null,
  ) {
    super(detail);
    this.name = "PairingRefused";
  }
}

/** What the runtime says of a line, as its status route returns it. Read, never trusted blindly. */
export type LineStatus = Record<string, unknown>;

export type WhatsAppPairingOptions = {
  /** The origin that fronts the runtime and issued the token: `https://login.calypso.so`. */
  readonly consoleOrigin: string;
  /** The workspace the grant names. */
  readonly teamId: string;
  /** The person's access token, forwarded as the bearer. Never logged. */
  readonly accessToken: string;
  readonly fetch?: typeof fetch;
};

const TIMEOUT_MS = 25_000;

export class WhatsAppPairing {
  private readonly fetch: typeof fetch;

  constructor(private readonly options: WhatsAppPairingOptions) {
    this.fetch = options.fetch ?? globalThis.fetch;
  }

  /** The line's live status: whether it is pairing, the current code, when it expires. */
  status(): Promise<LineStatus> {
    return this.call("GET", "");
  }

  /**
   * Start a pairing, or get the current code of one already running. With
   * `fresh`, replace the socket: only for a line the runtime has given up on.
   */
  pair(fresh = false): Promise<LineStatus> {
    return this.call("POST", fresh ? "/pair?forceNew=true" : "/pair");
  }

  private async call(
    method: "GET" | "POST",
    suffix: string,
  ): Promise<LineStatus> {
    const base = `${this.options.consoleOrigin.replace(/\/+$/, "")}/api/channel-runtime/v1/channels/whatsapp_qr/sessions/${encodeURIComponent(this.options.teamId)}`;
    let response: Response;
    try {
      response = await this.fetch(`${base}${suffix}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.options.accessToken}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new PairingRefused(
        "unavailable",
        `The console did not answer (${error instanceof Error ? error.name : "error"}).`,
      );
    }
    const body = await WhatsAppPairing.json(response);
    if (response.ok) return body;
    throw WhatsAppPairing.refusal(response.status, body);
  }

  private static async json(response: Response): Promise<LineStatus> {
    try {
      const parsed: unknown = await response.json();
      return parsed && typeof parsed === "object" ? (parsed as LineStatus) : {};
    } catch {
      return {};
    }
  }

  /** The console's refusals, by status and the error name it puts in `data.error`. */
  private static refusal(status: number, body: LineStatus): PairingRefused {
    const data = body.data as Record<string, unknown> | undefined;
    const code = typeof data?.error === "string" ? data.error : "";
    const detail =
      typeof body.statusMessage === "string"
        ? body.statusMessage
        : `HTTP ${status}`;
    if (status === 409 && code === "free_line_capacity_full") {
      return new PairingRefused("full", detail, status);
    }
    if (status === 402) return new PairingRefused("unentitled", detail, status);
    if (status === 403) return new PairingRefused("forbidden", detail, status);
    if (status === 401)
      return new PairingRefused("unauthorized", detail, status);
    return new PairingRefused("unavailable", detail, status);
  }
}
