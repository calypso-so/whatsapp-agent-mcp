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
 * workspace, and a reply needs a person to say yes.
 *
 * The draft tool is listed in one of two ways, by where that yes is said: a
 * caller whose app puts the draft to the person itself is told the call can
 * end in a send, and every other caller that it never does.
 */
export class ReplyRollout {
  private readonly drafts:
    | { readonly shown: DraftReplyTool; readonly asked: DraftReplyTool }
    | undefined;
  private readonly send: SendReplyTool | undefined;
  private readonly earlier: readonly McpCard[];

  private constructor(
    /** Signs and checks the drafts. Absent when replying is off. */
    readonly tickets: ReplyTickets | undefined,
    card: McpCard | undefined,
  ) {
    this.drafts = card && {
      shown: new DraftReplyTool(card),
      asked: new DraftReplyTool(card, true),
    };
    this.send = card && new SendReplyTool(card);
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

  /** Whether replying is switched on at all, for anyone. */
  get on(): boolean {
    return Boolean(this.send);
  }

  /** Whether this caller may reply: the switch, the scope and a person. */
  offeredTo(grant: GrantScopes, person: boolean): boolean {
    return Boolean(this.send) && person && grant.allows(REPLY);
  }

  /**
   * The tools this caller is offered, given the ones they were offered
   * before. `asks`: their app puts the draft to the person in its own prompt.
   */
  toolsFor(
    offered: readonly WhatsAppAgentTool[],
    grant: GrantScopes,
    person: boolean,
    asks = false,
  ): readonly WhatsAppAgentTool[] {
    const { drafts, send } = this;
    if (!drafts || !send || !this.offeredTo(grant, person)) return offered;
    return [...offered, asks ? drafts.asked : drafts.shown, send];
  }

  /** The card under the addresses it had before, for a caller who is offered it. */
  earlierCards(tools: readonly WhatsAppAgentTool[]): readonly McpCard[] {
    return this.send && tools.includes(this.send) ? this.earlier : [];
  }
}
