/**
 * What the reply card is handed, and nothing else it may rely on.
 *
 * The one contract between the server and that card. The draft tool writes
 * `ReplyCardPayload` into its result's `_meta` under `REPLY_CARD_KEY`; the
 * send tool, which the card alone calls, answers with `ReplySendPayload`
 * under `REPLY_SENT_KEY`. A host hands both to the card and keeps them from
 * the model. This file is compiled into the server and the page, so the two
 * cannot drift.
 */

/** The tool the assistant calls: it shows a draft and sends nothing. */
export const DRAFT_TOOL = "whatsapp-draft-reply";
/** The tool the card calls on the person's press. */
export const SEND_TOOL = "whatsapp-send-reply";

export const REPLY_CARD_KEY = "reply";
export const REPLY_SENT_KEY = "reply_sent";

/** The most of the customer's last message the card is handed. */
export const LAST_MESSAGE_CHARS = 600;

/** Why a reply cannot be sent from here, or was not. */
export const REPLY_WHYS = [
  /** More than 24 hours since the customer's last message. */
  "window_closed",
  /** The customer has not written in this chat. */
  "never_wrote",
  "group",
  /** The chat is answered on a WhatsApp Business line. */
  "business_line",
  /** No WhatsApp line is linked, or it needs linking again. */
  "not_linked",
  /** The workspace's hourly or daily limit of replies from here. */
  "limit",
  "plan",
  /** Not sent, and worth another press. */
  "busy",
  /** The draft waited too long for its press. */
  "expired",
  /** Refused for a reason with no words of its own. Nothing was sent. */
  "refused",
] as const;
export type ReplyWhy = (typeof REPLY_WHYS)[number];

export type LastMessage = {
  readonly text: string;
  readonly atMs: number;
};

export type ReplyCardPayload = {
  readonly v: 1;
  /** The server's clock when this was written: the card sets its own by it. */
  readonly serverNowMs: number;
  /** `draft` can be sent with `ticket`; `cannot` says why not in `why`. */
  readonly state: "draft" | "cannot";
  readonly why?: ReplyWhy;
  /** The boards, in the console. */
  readonly link: string;
  /** The customer's name, as the boards show it. */
  readonly name: string;
  readonly last?: LastMessage;
  /** The reply as the assistant wrote it. The person may change it. */
  readonly draft: string;
  /** Sent back with the press. Absent when the reply cannot be sent. */
  readonly ticket?: string;
  /** When the 24 hours end, or ended. */
  readonly windowClosesAtMs?: number;
};

export type ReplySendPayload = {
  readonly v: 1;
  readonly serverNowMs: number;
  /** `unconfirmed`: it may or may not have left. Never sent again by itself. */
  readonly outcome: "sent" | "not_sent" | "unconfirmed";
  readonly why?: ReplyWhy;
  /** When it left, for a send confirmed by this press. */
  readonly sentAtMs?: number;
  /** True when an earlier press had already sent it: the record answered. */
  readonly again?: boolean;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function part(result: unknown, key: string): Record<string, unknown> | null {
  return record(record(record(result)?._meta)?.[key]);
}

function why(value: unknown): ReplyWhy | undefined {
  return REPLY_WHYS.find((known) => known === value);
}

function moment(value: unknown): number | undefined {
  return typeof value === "number" && value > 0 ? value : undefined;
}

/**
 * The draft inside a tool result, or null when the result carries none that
 * can be trusted: a host that kept `_meta` back, an older server, a shape
 * this card does not know.
 */
export function readReplyCardPayload(result: unknown): ReplyCardPayload | null {
  const found = part(result, REPLY_CARD_KEY);
  if (found?.v !== 1 || typeof found.serverNowMs !== "number") return null;
  if (found.state !== "draft" && found.state !== "cannot") return null;
  if (typeof found.link !== "string" || !found.link.startsWith("https://")) {
    return null;
  }
  if (typeof found.name !== "string" || typeof found.draft !== "string") {
    return null;
  }
  const ticket = typeof found.ticket === "string" ? found.ticket : undefined;
  // A draft with nothing to send it with is not one.
  if (found.state === "draft" && !ticket) return null;
  const last = record(found.last);
  const lastAtMs = moment(last?.atMs);
  const reason = why(found.why);
  const closesAtMs = moment(found.windowClosesAtMs);
  return {
    v: 1,
    serverNowMs: found.serverNowMs,
    state: found.state,
    link: found.link,
    name: found.name,
    draft: found.draft,
    ...(reason ? { why: reason } : {}),
    ...(typeof last?.text === "string" && lastAtMs
      ? {
          last: {
            text: last.text.slice(0, LAST_MESSAGE_CHARS),
            atMs: lastAtMs,
          },
        }
      : {}),
    ...(found.state === "draft" && ticket ? { ticket } : {}),
    ...(closesAtMs ? { windowClosesAtMs: closesAtMs } : {}),
  };
}

/** What the send answered, or null when the answer cannot be trusted. */
export function readReplySendPayload(result: unknown): ReplySendPayload | null {
  const found = part(result, REPLY_SENT_KEY);
  if (found?.v !== 1 || typeof found.serverNowMs !== "number") return null;
  const { outcome } = found;
  if (
    outcome !== "sent" &&
    outcome !== "not_sent" &&
    outcome !== "unconfirmed"
  ) {
    return null;
  }
  const reason = why(found.why);
  const sentAtMs = moment(found.sentAtMs);
  return {
    v: 1,
    serverNowMs: found.serverNowMs,
    outcome,
    ...(reason ? { why: reason } : {}),
    ...(sentAtMs ? { sentAtMs } : {}),
    ...(found.again === true ? { again: true } : {}),
  };
}
