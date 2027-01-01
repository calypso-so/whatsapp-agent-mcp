import { isNews, type ToolOutcome } from "./PairingOutcome.js";
import { maskPhones } from "./WhatsAppUsageSummary.js";

/** What the line needs to know about one finished tool call. */
export type ToolCallFacts = {
  readonly tool: string;
  /** The grant's team id. Absent for a project key. */
  readonly team?: string;
  /** The name the caller's OAuth client registered with. Absent for a project key. */
  readonly client?: string;
  readonly durationMs: number;
  /** How the call itself went, as the registrar read it from the result. */
  readonly outcome: "ok" | "error";
};

/** The line as it is written: these fields and no others. */
type Line = {
  evt: "tool";
  tool: string;
  team: string | null;
  client: string | null;
  ms: number;
  outcome: string;
  attempt?: number;
  seconds?: number;
  reason?: string;
  http?: number;
  saw?: string;
  was?: string;
  left_ms?: number;
  hidden_ms?: number;
  failed?: number;
  screen?: number;
  touch?: boolean;
  platform?: string;
};

/**
 * One machine-readable line on stdout for every tool call, so the server's
 * own logs say which tool ran and how a pairing call ended.
 *
 * `outcome` is one short word. A connection tool says what it found
 * (`code_shown`, `connected`, `connecting`, `already_connected`, `refused`,
 * `too_many`, `use_channels`, `no_token`, `not_connected`); the pairing
 * card's read says the ending it saw (`card_connected`, `card_stopped`) or,
 * for every read between, `card_read` with what it found (`saw`), what the
 * card had on screen (`was`) and, with a code, which one and what it had
 * left, and either with what the card said of itself (time out of view,
 * failed reads, the device); a reply says whether a draft was shown
 * (`reply_draft_card`, `reply_draft_prompt`, `reply_draft_link`,
 * `reply_cannot` with the reason), whether the person turned it down
 * (`reply_declined`) and how a yes ended (`reply_sent`, `reply_sent_again`, `reply_not_sent`
 * with the reason, `reply_unconfirmed`), never its words or its ticket;
 * an answer that carried the plan says which face (`plan_shown` with `saw`:
 * `meter`, `low`, `paused` or `fit`), or `plan_told` when a tool that draws
 * no plan card said paused boards in words;
 * every other tool says `ok` or `error`. A call that failed says
 * `error`, whatever it had found before it failed.
 *
 * The same rule as the operator post (`PairingOutcome.ts`): only states,
 * counts and reasons. Never the code, the pairing link, a token, an email, a
 * person's name or a phone number. Each field is named here one by one, so a
 * field an outcome gains later is not written unread.
 */
export class ToolCallLine {
  constructor(
    private readonly write: (line: string) => void = (line) =>
      console.log(line),
  ) {}

  /** Writes the line. It never throws: a log line must not fail the tool call. */
  record(call: ToolCallFacts, found: ToolOutcome | null): void {
    try {
      const line: Line = {
        evt: "tool",
        tool: call.tool,
        team: call.team || null,
        client: clientName(call.client),
        ms: Math.round(call.durationMs),
        ...(call.outcome === "error" || !found
          ? { outcome: call.outcome }
          : said(found)),
      };
      this.write(JSON.stringify(line));
    } catch {
      // Nothing to do: the tool has its result, and the line is only a note.
    }
  }
}

function said(found: ToolOutcome): Pick<Line, "outcome"> & Partial<Line> {
  switch (found.kind) {
    case "code":
      return {
        outcome: "code_shown",
        attempt: found.attempt,
        seconds: found.seconds,
      };
    case "too_many":
      return { outcome: "too_many", attempt: found.attempt };
    case "refused":
      return {
        outcome: "refused",
        reason: found.reason,
        // No status when the console did not answer at all.
        ...(found.httpStatus === null ? {} : { http: found.httpStatus }),
      };
    case "connection":
      return { outcome: found.connected ? "connected" : "not_connected" };
    case "watched":
      return {
        // An ending keeps its own word, so endings are counted by it alone.
        ...(isNews(found)
          ? { outcome: `card_${found.state}` }
          : { outcome: "card_read", saw: found.state }),
        ...(found.was ? { was: found.was } : {}),
        ...(found.attempt === undefined ? {} : { attempt: found.attempt }),
        ...(found.leftMs === undefined ? {} : { left_ms: found.leftMs }),
        ...about(found.card),
      };
    case "reply_cannot":
    case "reply_not_sent":
      return { outcome: found.kind, reason: found.why };
    case "reply_draft":
      return { outcome: `reply_draft_${found.way}` };
    case "reply_sent":
      return { outcome: found.again ? "reply_sent_again" : "reply_sent" };
    case "plan_shown":
      // Which face, so paused boards can be counted from the log alone.
      return {
        outcome: found.told ? "plan_told" : "plan_shown",
        saw: found.view,
      };
    default:
      return { outcome: found.kind };
  }
}

/** The card's report of itself. Each value was checked as a number, a yes or no, or one of three words. */
function about(
  card: Extract<ToolOutcome, { kind: "watched" }>["card"],
): Partial<Line> {
  if (!card) return {};
  return {
    ...(card.hiddenMs === undefined ? {} : { hidden_ms: card.hiddenMs }),
    ...(card.failed ? { failed: card.failed } : {}),
    ...(card.screen === undefined ? {} : { screen: card.screen }),
    ...(card.touch === undefined ? {} : { touch: card.touch }),
    ...(card.platform === undefined ? {} : { platform: card.platform }),
  };
}

/**
 * The client's name is the one field a caller wrote, when the client
 * registered. It is kept short, and anything shaped like an email or a phone
 * number is masked.
 */
function clientName(value: string | undefined): string | null {
  if (typeof value !== "string") return null;
  const name = maskPhones(value.replace(/\S+@\S+/g, "•••"))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return name || null;
}
