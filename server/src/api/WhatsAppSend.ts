import type { ReplyWhy } from "../card/ReplyCardPayload.js";

/**
 * A person's reply, through the console's own door.
 *
 * The same door the pairing uses (`WhatsAppPairing`): the Calypso app fronts
 * the channel runtime and checks, on every call, that the caller is signed
 * in, belongs to the workspace and that the workspace may send. This server
 * knocks with the person's own access token, so it inherits those checks. For
 * a token the door asks one thing more: the `whatsapp:send` scope, and it
 * passes on the chat, the words and the key, and nothing else.
 *
 * The answer is one of three, never a guess:
 * - `sent`: the runtime confirmed it, now or on an earlier attempt of the
 *   same key;
 * - `not_sent`: refused before anything left, with the reason;
 * - `unconfirmed`: it may or may not have left. Nothing is retried here: a
 *   blind retry is how a customer gets the same message twice.
 */
export type SendOutcome =
  | { readonly kind: "sent"; readonly duplicate: boolean }
  | { readonly kind: "not_sent"; readonly why: ReplyWhy }
  | { readonly kind: "unconfirmed" };

export type WhatsAppSendOptions = {
  /** The origin that fronts the runtime and issued the token. */
  readonly consoleOrigin: string;
  /** The workspace the grant names. */
  readonly teamId: string;
  /** The person's access token, forwarded as the bearer. Never logged. */
  readonly accessToken: string;
  readonly fetch?: typeof fetch;
};

/** Shorter than the card waits, so the card hears "unconfirmed" from here. */
const TIMEOUT_MS = 22_000;

/** The words of a refusal that sent nothing: the runtime's, then the door's own for a token. */
const REFUSALS: Readonly<Record<string, ReplyWhy>> = {
  personal_qr_reconnect_required: "not_linked",
  wrong_lane: "business_line",
  send_reservation_unavailable: "busy",
  no_capacity: "busy",
  reply_window_closed: "window_closed",
  reply_limit_reached: "limit",
  reply_check_unavailable: "busy",
  reply_invalid: "refused",
};

export class WhatsAppSend {
  private readonly fetch: typeof fetch;

  constructor(private readonly options: WhatsAppSendOptions) {
    this.fetch = options.fetch ?? globalThis.fetch;
  }

  async reply(message: {
    readonly chat: string;
    readonly text: string;
    readonly key: string;
  }): Promise<SendOutcome> {
    const { consoleOrigin, teamId, accessToken } = this.options;
    const url = `${consoleOrigin.replace(/\/+$/, "")}/api/channel-runtime/v1/channels/whatsapp_qr/sessions/${encodeURIComponent(teamId)}/messages/send`;
    let response: Response;
    try {
      response = await this.fetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          conversation_id: message.chat,
          text: message.text,
          idempotency_key: message.key,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // No answer: the request may have arrived and been acted on.
      return { kind: "unconfirmed" };
    }
    const body = await WhatsAppSend.json(response);
    if (response.ok) {
      // Only a literal true confirms. A key that is held without a finished
      // send is the earlier attempt's open question, not an answer.
      return body.sent === true
        ? { kind: "sent", duplicate: body.duplicate === true }
        : { kind: "unconfirmed" };
    }
    const why = WhatsAppSend.refusal(response.status, body);
    return why ? { kind: "not_sent", why } : { kind: "unconfirmed" };
  }

  /**
   * The reason a refused send left nothing, or none when the status does not
   * prove it: a gateway error can follow a message that already went out.
   */
  private static refusal(
    status: number,
    body: Record<string, unknown>,
  ): ReplyWhy | undefined {
    const code = WhatsAppSend.refusalCode(body);
    if (code && REFUSALS[code]) return REFUSALS[code];
    if (status === 429) return "limit";
    if (status === 402) return "plan";
    // Refused at the door, before the runtime was asked.
    if (status === 400 || status === 401 || status === 403 || status === 404) {
      return "refused";
    }
    if (status === 409) return "refused";
    return undefined;
  }

  /**
   * The refusal's own word, wherever the answer carries it: the runtime
   * says `error.code`, the door says `data.error`.
   */
  private static refusalCode(
    body: Record<string, unknown>,
  ): string | undefined {
    const record = (value: unknown) =>
      value && typeof value === "object"
        ? (value as Record<string, unknown>)
        : {};
    const code = record(body.error).code ?? record(body.data).error;
    return typeof code === "string" ? code : undefined;
  }

  private static async json(
    response: Response,
  ): Promise<Record<string, unknown>> {
    try {
      const body = await response.json();
      return body && typeof body === "object" && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
}
