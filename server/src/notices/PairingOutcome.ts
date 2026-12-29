import type { UsageField } from "@calypsohq/elephant-mcp-server/kit";
import type { PairingRefusal } from "../api/WhatsAppPairing.js";
import type { ReplyWhy } from "../card/ReplyCardPayload.js";
import { MAX_CODES } from "../pairing/PairingStep.js";
import { type PlanOutcome, planNews, planSaid } from "./PlanOutcome.js";

/**
 * What a connection tool found, for the operator channel.
 *
 * A refusal is a normal answer to the person, so the post's "ok" says nothing
 * about it. Each place `whatsapp-connect-line` can end records one of these,
 * and the post says it in a few fixed words. Only states, counts and reasons:
 * never the code, the pairing link or a phone number.
 */
export type CodeShown = "first" | "renewed" | "restarted" | "reused";

export type ToolOutcome =
  | { readonly kind: "already_connected" }
  | { readonly kind: "use_channels" }
  | { readonly kind: "no_token" }
  | { readonly kind: "connected"; readonly lineBefore?: string }
  | { readonly kind: "connecting"; readonly lineBefore?: string }
  | {
      readonly kind: "too_many";
      readonly attempt: number;
      readonly lineBefore?: string;
    }
  | {
      readonly kind: "code";
      readonly attempt: number;
      readonly seconds: number;
      readonly code: CodeShown;
      readonly lineBefore?: string;
    }
  | {
      readonly kind: "refused";
      readonly reason: PairingRefusal;
      /** The console's HTTP status; null when it did not answer at all. */
      readonly httpStatus: number | null;
      readonly lineBefore?: string;
    }
  | {
      /** The pairing card's own read (`whatsapp-pairing-watch`). */
      readonly kind: "watched";
      readonly state:
        | "pairing"
        | "connecting"
        | "connected"
        | "stopped"
        | "cannot_pair";
      /** What the card said it was showing before the read. */
      readonly was?: "nothing" | "pairing" | "connecting";
      /** With a code: which code of the pairing it is, and what it had left. */
      readonly attempt?: number;
      readonly leftMs?: number;
      /** What the card said of itself: time out of view, failed reads, the device. */
      readonly card?: {
        readonly hiddenMs?: number;
        readonly failed?: number;
        readonly screen?: number;
        readonly touch?: boolean;
        readonly platform?: string;
      };
    }
  | {
      readonly kind: "connection";
      readonly connected: boolean;
      readonly state: string;
      readonly canPairByQr: boolean;
    }
  /**
   * A draft was prepared: shown in the card, put to the person in their
   * app's own prompt, or handed over with a link.
   */
  | { readonly kind: "reply_draft"; readonly way: "card" | "prompt" | "link" }
  /** A draft was asked for a chat that cannot be answered from here. */
  | { readonly kind: "reply_cannot"; readonly why: ReplyWhy }
  /** The person, asked in their app's own prompt, chose not to send. */
  | { readonly kind: "reply_declined" }
  /** The person said yes, in the card or in their app's prompt, and how it ended. */
  | { readonly kind: "reply_sent"; readonly again: boolean }
  | { readonly kind: "reply_not_sent"; readonly why: ReplyWhy }
  | { readonly kind: "reply_unconfirmed" }
  /** The plan: a face carried to the card, a press on it, the card's own look. */
  | PlanOutcome;

/** The key a call's outcome travels under, beside the caller's own inputs. */
export const OUTCOME: unique symbol = Symbol("whatsapp.outcome");

/**
 * Keeps each call's outcome from the tool to the post, keyed by the call's
 * own input object, which the tool and the report both receive. Recording
 * never fails a call, and a call that recorded nothing is reported exactly
 * as it was before.
 */
export class ToolOutcomes {
  private readonly byCall = new WeakMap<object, ToolOutcome>();

  record(call: unknown, outcome: ToolOutcome): void {
    try {
      if (call && typeof call === "object") this.byCall.set(call, outcome);
    } catch {
      // A note for the operator channel must never break the tool.
    }
  }

  /** The call's inputs with its outcome attached, or the inputs untouched. */
  attach(call: unknown): unknown {
    try {
      if (!call || typeof call !== "object") return call;
      const outcome = this.byCall.get(call);
      return outcome ? { ...call, [OUTCOME]: outcome } : call;
    } catch {
      return call;
    }
  }
}

const REFUSALS: Record<PairingRefusal, string> = {
  full: "free lines full",
  unentitled: "no active plan",
  forbidden: "not allowed for this workspace",
  unauthorized: "sign-in predates pairing",
  unavailable: "pairing service error",
};

const CODES: Record<CodeShown, string> = {
  first: "first",
  renewed: "renewed",
  restarted: "new pairing",
  reused: "same code again",
};

/**
 * Whether a call is worth posting to the operator channel.
 *
 * The pairing card reads the line every few seconds, and nearly every read
 * finds what the last one found. Only an ending is news, and only once: the
 * phone linked, or the codes ran out, while the card had a pairing on
 * screen. A card opened again later finds the same ending with nothing on
 * screen, and that is not news. The plan faces' look is held to the same
 * rule (`planNews`). Every other tool's call always is.
 *
 * The server's own log takes every read all the same (`ToolCallLine`): the
 * gaps between a card's reads are how a card that stopped reading is found.
 */
export function isNews(outcome: ToolOutcome | null): boolean {
  if (outcome?.kind === "plan_watched") return planNews(outcome);
  if (outcome?.kind !== "watched") return true;
  const wasPairing = outcome.was === "pairing" || outcome.was === "connecting";
  return (
    wasPairing && (outcome.state === "connected" || outcome.state === "stopped")
  );
}

/** A state name as the runtime or the console wrote it, kept to a short plain token. */
export function stateName(value: unknown, fallback: string): string {
  const name =
    typeof value === "string"
      ? value
          .toLowerCase()
          .replace(/[^a-z0-9_ -]/g, "")
          .trim()
          .slice(0, 40)
      : "";
  return name || fallback;
}

const DRAFTS: Readonly<
  Record<Extract<ToolOutcome, { kind: "reply_draft" }>["way"], string>
> = {
  card: "Draft shown in the card · nothing sent",
  prompt: "Draft put to the person in their app · nothing sent",
  link: "Draft handed over with a link · nothing sent",
};

function said(outcome: ToolOutcome): string {
  switch (outcome.kind) {
    case "already_connected":
      return "Already connected";
    case "use_channels":
      return "No code · WhatsApp Business connection";
    case "no_token":
      return "No code · signed in with a project key";
    case "connected":
      return "Connected";
    case "connecting":
      return "Phone is connecting";
    case "too_many":
      return `⚠️ Stopped · ${MAX_CODES} codes shown, none scanned`;
    case "code":
      return `Code shown · attempt ${outcome.attempt} of ${MAX_CODES} · ${outcome.seconds} s left · ${CODES[outcome.code]}`;
    case "refused": {
      if (outcome.httpStatus === null)
        return "⚠️ Refused · pairing service did not answer";
      return `⚠️ Refused · ${REFUSALS[outcome.reason]} (HTTP ${outcome.httpStatus})`;
    }
    case "watched":
      if (outcome.state === "connected") return "Connected · seen by the card";
      if (outcome.state === "stopped")
        return "⚠️ Codes ran out, none scanned · seen by the card";
      return `Card read · ${outcome.state}`;
    case "connection": {
      if (outcome.connected) return "Connected";
      const fix = outcome.canPairByQr ? "scan needed" : "managed in Channels";
      return `Not connected · ${outcome.state} · ${fix}`;
    }
    case "reply_draft":
      return DRAFTS[outcome.way];
    case "reply_declined":
      return "Not sent · the person chose not to";
    case "reply_cannot":
      return `No draft · ${outcome.why}`;
    case "reply_sent":
      return outcome.again
        ? "Reply already sent · answered from the record"
        : "Reply sent on the person's own yes";
    case "reply_not_sent":
      return `⚠️ Reply not sent · ${outcome.why}`;
    case "reply_unconfirmed":
      return "⚠️ Reply not confirmed · it may or may not have left";
    case "plan_shown":
    case "plan_pressed":
    case "plan_watched":
      return planSaid(outcome);
  }
}

function label(outcome: ToolOutcome): string {
  if (outcome.kind === "connection") return "Connection";
  if (outcome.kind.startsWith("plan_")) return "Plan card";
  return outcome.kind.startsWith("reply_") ? "Reply" : "Pairing";
}

/** The post's fields for an outcome: what happened, then the line's state before the tool acted. */
export function outcomeFields(outcome: ToolOutcome): UsageField[] {
  const fields: UsageField[] = [
    {
      label: label(outcome),
      value: said(outcome),
    },
  ];
  if ("lineBefore" in outcome && outcome.lineBefore) {
    fields.push({ label: "Line before", value: outcome.lineBefore });
  }
  return fields;
}

/** The outcome a report carries, if its tool recorded one. */
export function outcomeOf(args: unknown): ToolOutcome | null {
  if (!args || typeof args !== "object") return null;
  const outcome = (args as { [OUTCOME]?: ToolOutcome })[OUTCOME];
  return outcome && typeof outcome === "object" ? outcome : null;
}
