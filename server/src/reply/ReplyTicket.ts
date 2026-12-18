import { createHmac, timingSafeEqual } from "node:crypto";
import { REPLY_WINDOW_MS } from "./ReplyWindow.js";

/** The env name of the secret tickets are signed with. */
export const REPLY_TICKET_SECRET_ENV = "WHATSAPP_REPLY_TICKET_SECRET";

/** How long a draft may wait for its press. */
export const TICKET_LIFE_MS = 10 * 60 * 1000;

/** The shortest secret that is taken: 32 characters. */
const SECRET_MIN = 32;

/** What a ticket says a draft is for. */
export type ReplyDraft = {
  readonly team: string;
  /** The caller's safe label (`grant:<id>`): a ticket is for one connection. */
  readonly person: string;
  readonly chat: string;
  /** The customer message the draft answers, by its moment. */
  readonly lastCustomerAtMs: number;
};

export type TicketRefusal = "malformed" | "forged" | "expired";

export type OpenedTicket =
  | { readonly draft: ReplyDraft; readonly expiresAtMs: number }
  | { readonly refused: TicketRefusal };

/**
 * The ticket a draft travels with: a signed note of who it is for, which
 * chat, which customer message, and until when.
 *
 * It goes to the card in the part of a result the assistant is not shown,
 * and comes back with the press. The send needs it, so a call that did not
 * start from a draft the person was shown has nothing to send with. It is
 * never good past the moment the reply window closes. The server keeps
 * nothing between requests; the signature is what it trusts.
 */
export class ReplyTickets {
  constructor(private readonly secret: string) {
    if (secret.length < SECRET_MIN) {
      throw new Error(
        `${REPLY_TICKET_SECRET_ENV} must be at least ${SECRET_MIN} characters.`,
      );
    }
  }

  /** The signer the env configures, or none: without a secret nothing is sent. */
  static fromEnv(
    env: NodeJS.ProcessEnv = process.env,
  ): ReplyTickets | undefined {
    const secret = env[REPLY_TICKET_SECRET_ENV]?.trim();
    return secret ? new ReplyTickets(secret) : undefined;
  }

  issue(
    draft: ReplyDraft,
    nowMs: number,
  ): { readonly ticket: string; readonly expiresAtMs: number } {
    const expiresAtMs = Math.min(
      nowMs + TICKET_LIFE_MS,
      draft.lastCustomerAtMs + REPLY_WINDOW_MS,
    );
    const body = Buffer.from(
      JSON.stringify({
        v: 1,
        t: draft.team,
        p: draft.person,
        c: draft.chat,
        a: draft.lastCustomerAtMs,
        e: expiresAtMs,
      }),
    ).toString("base64url");
    return { ticket: `${body}.${this.sign(body)}`, expiresAtMs };
  }

  open(ticket: string, nowMs: number): OpenedTicket {
    const [body, signature, more] = String(ticket ?? "").split(".");
    if (!body || !signature || more !== undefined) {
      return { refused: "malformed" };
    }
    if (!ReplyTickets.same(signature, this.sign(body))) {
      return { refused: "forged" };
    }
    const claims = ReplyTickets.claims(body);
    if (!claims) return { refused: "malformed" };
    if (nowMs >= claims.expiresAtMs) return { refused: "expired" };
    return claims;
  }

  private sign(body: string): string {
    return createHmac("sha256", this.secret).update(body).digest("base64url");
  }

  private static same(given: string, expected: string): boolean {
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private static claims(
    body: string,
  ): { readonly draft: ReplyDraft; readonly expiresAtMs: number } | null {
    let found: Record<string, unknown>;
    try {
      found = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    } catch {
      return null;
    }
    const { v, t, p, c, a, e } = found ?? {};
    if (
      v !== 1 ||
      typeof t !== "string" ||
      typeof p !== "string" ||
      typeof c !== "string" ||
      typeof a !== "number" ||
      typeof e !== "number"
    ) {
      return null;
    }
    return {
      draft: { team: t, person: p, chat: c, lastCustomerAtMs: a },
      expiresAtMs: e,
    };
  }
}
