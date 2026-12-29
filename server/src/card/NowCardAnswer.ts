import {
  MOST_CHATS,
  type NowCardPayload,
  PREVIEW_CHARS,
  type WaitingChat,
} from "./NowCardPayload.js";
import type { UsageMeter } from "./PlanCardPayload.js";

/**
 * The "right now" card's part of the overview, made from what the API
 * answered: the overview's own numbers, and the customers who have waited
 * longest. Pure: the two answers and a clock in, the payload and the one
 * line to say out.
 */

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function sum(boards: unknown, field: string): number {
  return (Array.isArray(boards) ? boards : []).reduce(
    (total: number, board) => total + count(record(board)[field]),
    0,
  );
}

/** One line of a message: its start, with the breaks taken out. */
function oneLine(message: string): string {
  const line = message.replace(/\s+/g, " ").trim();
  return line.length > PREVIEW_CHARS
    ? `${line.slice(0, PREVIEW_CHARS - 1)}…`
    : line;
}

function waitingChat(value: unknown, nowMs: number): WaitingChat | null {
  const chat = record(value);
  const name = text(chat.contact);
  const minutes = chat.waiting_minutes;
  // Only a customer who is waiting has minutes; a group is not a customer.
  if (!name || typeof minutes !== "number" || !(minutes >= 0)) return null;
  if (chat.group === true) return null;
  return {
    name,
    preview: oneLine(text(chat.last_message)),
    owner: text(chat.owner) || "nobody",
    waitingSinceMs: nowMs - Math.floor(minutes) * 60_000,
  };
}

/**
 * `waitingList` is the API's answer for the chats waiting on the team,
 * longest wait first, or undefined when it was not asked or did not answer:
 * the card then shows the numbers alone. `usage` is the period's messages,
 * where the card is to show them.
 */
export function nowCardPayload(
  overview: unknown,
  waitingList: unknown,
  nowMs: number,
  link: string,
  usage?: UsageMeter,
): NowCardPayload {
  const { boards, inbox, groups, line } = record(overview);
  const list = record(waitingList);
  const chats = (Array.isArray(list.chats) ? list.chats : [])
    .map((chat) => waitingChat(chat, nowMs))
    .filter((chat): chat is WaitingChat => chat !== null)
    .sort((a, b) => a.waitingSinceMs - b.waitingSinceMs)
    .slice(0, MOST_CHATS);
  // The list counts every chat waiting, the Inbox's too; the boards' own
  // numbers stand in when there is no list.
  const waiting =
    typeof list.total === "number"
      ? Math.max(count(list.total), chats.length)
      : sum(boards, "unanswered");
  const open = sum(boards, "open_chats") + count(inbox);
  return {
    v: 1,
    serverNowMs: nowMs,
    link,
    // Chats on screen mean a line is live, whatever the team's record says:
    // the same rule the overview's own first-minute hint follows.
    connected: Boolean(line) || open + count(groups) > 0,
    waiting,
    open,
    unread: sum(boards, "unread"),
    chats,
    ...(usage ? { usage } : {}),
  };
}

/** Whether the overview shows anyone who may be waiting: only then is the list worth asking for. */
export function anyoneWaiting(overview: unknown): boolean {
  const { boards, inbox } = record(overview);
  return sum(boards, "unanswered") + count(inbox) > 0;
}

/** "42 minutes", "1 hour", "2 hours 5 minutes"; "less than a minute" under one. */
export function waited(minutes: number): string {
  const whole = Math.max(0, Math.floor(minutes));
  if (whole < 1) return "less than a minute";
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  const said = (many: number, one: string) =>
    `${many} ${one}${many === 1 ? "" : "s"}`;
  if (!hours) return said(rest, "minute");
  return rest
    ? `${said(hours, "hour")} ${said(rest, "minute")}`
    : said(hours, "hour");
}

/**
 * The one line to say under the card: where things stand, and nothing the
 * card shows row by row.
 */
export function nowSummary(payload: NowCardPayload): string {
  const { waiting, open, chats, serverNowMs } = payload;
  if (!payload.connected) {
    return "No WhatsApp line is connected yet. Tap Check the connection in the card to link one.";
  }
  if (!waiting) {
    return open
      ? "Nobody is waiting. Every open chat has a reply."
      : "Nobody is waiting, and there are no open chats.";
  }
  const longest = chats[0]
    ? waited((serverNowMs - chats[0].waitingSinceMs) / 60_000)
    : undefined;
  if (waiting === 1) {
    return longest
      ? `1 customer is waiting, for ${longest}.`
      : "1 customer is waiting.";
  }
  return longest
    ? `${waiting} customers are waiting. The longest has waited ${longest}.`
    : `${waiting} customers are waiting.`;
}
