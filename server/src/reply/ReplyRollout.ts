import type { GrantScopes, McpCard } from "@calypsohq/elephant-mcp-server/kit";
import { ReplyCard } from "../card/ReplyCard.js";
import { REPLY } from "../groups.js";
import type { WhatsAppAgentTool } from "../preset.js";
import { DraftReplyTool } from "../tools/DraftReplyTool.js";
import { SendReplyTool } from "../tools/SendReplyTool.js";
import { REPLY_TICKET_SECRET_ENV, ReplyTickets } from "./ReplyTicket.js";

/** The env name that turns replying on. */
export const REPLY_ENV = "WHATSAPP_REPLY";

/**
 * Who can reply to a customer from the chat.
 *
 * Unset, nobody: every tool list and every word is the one of the release
 * before. `on` offers the two reply tools to a person whose connection
 * carries the send scope. A project key never gets them: a key speaks for a
 * workspace, and a reply needs a person to press Send.
 */
export class ReplyRollout {
  private readonly tools: readonly WhatsAppAgentTool[];
  private readonly earlier: readonly McpCard[];

  private constructor(
    /** Signs and checks the drafts. Absent when replying is off. */
    readonly tickets: ReplyTickets | undefined,
    card: McpCard | undefined,
  ) {
    this.tools = card
      ? [new DraftReplyTool(card), new SendReplyTool(card)]
      : [];
    this.earlier = card instanceof ReplyCard ? card.earlier() : [];
  }

  static off(): ReplyRollout {
    return new ReplyRollout(undefined, undefined);
  }

  /**
   * Built once, at start, so a server that is told to reply without its
   * secret or its card page stops there and not on a person's press.
   */
  static fromEnv(
    env: NodeJS.ProcessEnv = process.env,
    card: () => McpCard = () => new ReplyCard(undefined, env),
  ): ReplyRollout {
    if ((env[REPLY_ENV] ?? "").trim().toLowerCase() !== "on") {
      return ReplyRollout.off();
    }
    const tickets = ReplyTickets.fromEnv(env);
    if (!tickets) {
      throw new Error(
        `${REPLY_ENV} is on, so ${REPLY_TICKET_SECRET_ENV} must be set.`,
      );
    }
    return new ReplyRollout(tickets, card());
  }

  /** Whether this caller may reply: the switch, the scope and a person. */
  offeredTo(grant: GrantScopes, person: boolean): boolean {
    return this.tools.length > 0 && person && grant.allows(REPLY);
  }

  /** The tools this caller is offered, given the ones they were offered before. */
  toolsFor(
    offered: readonly WhatsAppAgentTool[],
    grant: GrantScopes,
    person: boolean,
  ): readonly WhatsAppAgentTool[] {
    return this.offeredTo(grant, person)
      ? [...offered, ...this.tools]
      : offered;
  }

  /** The card under the addresses it had before, for a caller who is offered it. */
  earlierCards(tools: readonly WhatsAppAgentTool[]): readonly McpCard[] {
    return this.tools.some((tool) => tools.includes(tool)) ? this.earlier : [];
  }
}
