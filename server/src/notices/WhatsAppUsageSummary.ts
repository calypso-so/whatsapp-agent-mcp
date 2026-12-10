import type {
  ToolSummarizer,
  UsageField,
} from "@calypsohq/elephant-mcp-server/kit";
import { outcomeFields, outcomeOf } from "./PairingOutcome.js";

/**
 * How the operator channel reads a WhatsApp Agent tool call: the caller's
 * own inputs, in a fixed order, under plain labels. Nothing from a result,
 * with one exception: a connection tool says what it found (a code shown, a
 * refusal and why, connected), in fixed words, first.
 *
 * `cursor` is left out (an opaque page token says nothing).
 */
const LABELS: ReadonlyArray<readonly [key: string, label: string]> = [
  ["query", "Search"],
  ["chat", "Chat"],
  ["board", "Board"],
  ["column", "Column"],
  ["state", "State"],
  ["status", "Status"],
  ["owner", "Owner"],
  ["handledBy", "Handled by"],
  ["since", "Since"],
  ["until", "Until"],
  ["within", "Within"],
  ["olderThanMinutes", "Older than (min)"],
  ["before", "Before"],
  ["limit", "Limit"],
];

/**
 * The two inputs that can carry a customer's phone number: what the caller
 * searched for, and a chat's id. Dates and counts are never masked.
 */
const MAY_HOLD_A_PHONE: ReadonlySet<string> = new Set(["query", "chat"]);

/**
 * A run of seven or more digits (with the separators people type) is shown
 * as its last two digits only: enough to tell two calls apart, too little to
 * be a customer's number in a Slack channel.
 */
export function maskPhones(value: string): string {
  return value.replace(/\+?\d[\d\s().-]{5,}\d/g, (run) => {
    const digits = run.replace(/\D/g, "");
    return digits.length >= 7 ? `•••${digits.slice(-2)}` : run;
  });
}

export const summarizeWhatsAppArgs: ToolSummarizer = (tool, args) => {
  if (!tool.startsWith("whatsapp-")) return null;
  const input =
    args && typeof args === "object" && !Array.isArray(args)
      ? (args as Record<string, unknown>)
      : {};
  const outcome = outcomeOf(args);
  const fields: UsageField[] = outcome ? outcomeFields(outcome) : [];
  for (const [key, label] of LABELS) {
    const value = input[key];
    if (typeof value !== "string" && typeof value !== "number") continue;
    const shown = String(value).trim();
    if (!shown) continue;
    fields.push({
      label,
      value: MAY_HOLD_A_PHONE.has(key) ? maskPhones(shown) : shown,
    });
  }
  return { headline: fields[0]?.value ?? "", fields };
};
