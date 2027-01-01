import {
  type CalypsoApiConfig,
  CardRegistrar,
  type GrantFacts,
  GrantScopes,
  McpServer,
  ToolLogger,
  type ToolPreset,
  ToolRegistrar,
  type UsageNotices,
} from "@calypsohq/elephant-mcp-server/kit";
import { WhatsAppPairing } from "./api/WhatsAppPairing.js";
import { WhatsAppReads } from "./api/WhatsAppReads.js";
import { WhatsAppSend } from "./api/WhatsAppSend.js";
import { drawsTheReplyCard } from "./card/CardHosts.js";
import type { NowCardRollout } from "./card/NowCardRollout.js";
import type { PairingCardRollout } from "./card/PairingCardRollout.js";
import { USAGE_TOOL } from "./card/PlanCardPayload.js";
import { CONNECT } from "./groups.js";
import { isNews, outcomeOf, ToolOutcomes } from "./notices/PairingOutcome.js";
import type { ToolCallLine } from "./notices/ToolCallLine.js";
import { instructionsWithReplies, type WhatsAppAgentTool } from "./preset.js";
import { registerPrompts } from "./prompts.js";
import type { ReplyRollout } from "./reply/ReplyRollout.js";
import type { WhatsAppContext } from "./tools/WhatsAppTool.js";

export type PackageInfo = { readonly name: string; readonly version: string };

export type WhatsAppMcpServerOptions = {
  readonly preset: ToolPreset<WhatsAppAgentTool>;
  /** The caller's Calypso API key and the API base URL. */
  readonly api: CalypsoApiConfig;
  readonly packageInfo: PackageInfo;
  /** Safe-to-log label for the caller, e.g. `grant:<id>`. */
  readonly principal: string;
  /** The OAuth scopes the caller's grant carries; absent for a raw API key. */
  readonly scopes?: readonly string[];
  /** The grant's non-secret facts, for the operator notices. */
  readonly grant?: GrantFacts;
  /** Told after each tool call. Absent (tests), nobody is told. */
  readonly notices?: UsageNotices;
  /** Writes one log line per tool call. Absent (tests), nothing is written. */
  readonly toolLine?: ToolCallLine;
  /**
   * The door to the pairing, for a caller signed in with a Calypso account:
   * the console's origin, the grant's workspace and the person's own token.
   * Absent for a project key.
   */
  readonly pairing?: {
    readonly consoleOrigin: string;
    readonly teamId: string;
    readonly accessToken: string;
  };
  /** Who gets the pairing card. Absent, nobody does. */
  readonly pairingCard?: PairingCardRollout;
  /** Who gets the "right now" card beside the overview. */
  readonly nowCard?: NowCardRollout;
  /** Who can reply to a customer. Absent, nobody can. */
  readonly reply?: ReplyRollout;
  /**
   * Whether the caller's app said, on this request, that it can put a
   * question to the person. Absent, it cannot.
   */
  readonly asks?: boolean;
};

/**
 * Builds the MCP server for one caller.
 *
 * Built per request and thrown away after it: the tools close over this
 * caller's API key only, so nothing one caller reads can reach another.
 */
export function createWhatsAppMcpServer(
  options: WhatsAppMcpServerOptions,
): McpServer {
  const { preset, packageInfo } = options;
  const grant = GrantScopes.of(options.scopes);
  // A reply needs a person: their own token is what the send is made with.
  const person = Boolean(options.pairing);
  const tickets = options.reply?.offeredTo(grant, person)
    ? options.reply.tickets
    : undefined;
  // Where the reply card is drawn the person says yes there, whatever else
  // the app can do; its own prompt is for an app that draws none.
  const asks =
    Boolean(options.asks) && !drawsTheReplyCard(options.grant?.clientName);
  const instructions = preset.instructionsFor(grant);
  const server = new McpServer(
    {
      name: preset.serverName,
      title: preset.displayName,
      version: packageInfo.version,
    },
    {
      capabilities: { logging: {} },
      instructions: tickets
        ? instructionsWithReplies(instructions, asks)
        : instructions,
    },
  );
  const outcomes = new ToolOutcomes();
  const team = options.pairing?.teamId ?? options.grant?.team;
  const offered = preset.toolsFor(grant);
  const withPairing = options.pairingCard?.toolsFor(team, offered) ?? offered;
  const withNow = options.nowCard?.toolsFor(withPairing) ?? withPairing;
  const tools =
    options.reply?.toolsFor(withNow, grant, person, asks) ?? withNow;
  const context: WhatsAppContext = {
    outcomes,
    log: new ToolLogger(server, options.principal),
    reads: new WhatsAppReads(options.api),
    ...(options.pairing
      ? { pairing: new WhatsAppPairing(options.pairing) }
      : {}),
    ...(options.pairing && grant.allows(CONNECT) ? { canConnect: true } : {}),
    ...(options.grant?.clientName
      ? { clientName: options.grant.clientName }
      : {}),
    ...(team ? { team } : {}),
    // Told of the plan where the plan tools are offered, and only there.
    ...(tools.some((tool) => tool.name === USAGE_TOOL) ? { plans: true } : {}),
    ...(tickets && options.pairing
      ? {
          replies: {
            send: new WhatsAppSend(options.pairing),
            tickets,
            person: options.principal,
          },
        }
      : {}),
  };
  const { notices, toolLine } = options;
  for (const tool of tools) {
    // Every call is reported once it has its result, with who made it.
    ToolRegistrar.register(
      server,
      tool,
      context,
      (notices || toolLine) &&
        ((report) => {
          // What a connection tool found travels beside the caller's inputs.
          const args = outcomes.attach(report.args);
          // The log line first: it is written with or without a Slack
          // channel, and for every call, the pairing card's reads included.
          toolLine?.record(
            {
              tool: report.tool,
              team: options.grant?.team,
              client: options.grant?.clientName,
              durationMs: report.durationMs,
              outcome: report.outcome,
            },
            outcomeOf(args),
          );
          // The pairing card reads the line every few seconds. A read that
          // found nothing new is not posted; an ending is, and a failed one.
          if (report.outcome === "ok" && !isNews(outcomeOf(args))) return;
          notices?.toolCalled({
            ...report,
            args,
            principal: options.principal,
            scopes: options.scopes ?? [],
            grant: options.grant,
          });
        }),
    );
  }
  for (const card of [
    ...(options.pairingCard?.earlierCards(tools) ?? []),
    ...(options.nowCard?.earlierCards(tools) ?? []),
    ...(options.reply?.earlierCards(tools) ?? []),
  ]) {
    CardRegistrar.ensure(server, card);
  }
  registerPrompts(server);
  return server;
}
