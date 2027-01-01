import {
  type McpCard,
  McpTool,
  type ToolAnswer,
  type ToolArgs,
  type ToolRound,
} from "@calypsohq/elephant-mcp-server/kit";
import { z } from "zod";
import { drawsTheReplyCard } from "../card/CardHosts.js";
import {
  DRAFT_TOOL,
  REPLY_CARD_KEY,
  type ReplyCardPayload,
} from "../card/ReplyCardPayload.js";
import { REPLY } from "../groups.js";
import {
  type ReplyChat,
  readReplyChat,
  withLastCustomer,
} from "../reply/ReplyChat.js";
import { checkReply } from "../reply/ReplyCheck.js";
import { deliverReply } from "../reply/ReplyDelivery.js";
import { REPLY_TEXT_MAX, replyText } from "../reply/ReplyText.js";
import {
  BESIDE_THE_REPLY_CARD,
  cannotReply,
  draftHandedOver,
  draftShown,
  REPLY_BOX,
  REPLY_DECLINED,
  replyNotSent,
  replyQuestion,
  replySent,
  replyUnconfirmed,
} from "../reply/ReplyWords.js";
import { boardsUrl } from "../WhatsAppConsole.js";
import { chat } from "./inputs.js";
import { PlanStanding } from "./PlanStanding.js";
import type { WhatsAppContext } from "./WhatsAppTool.js";

/** How far back the customer's last message is looked for. */
const LOOK_BACK_MESSAGES = 50;

const inputSchema = {
  chat,
  text: z
    .string()
    .min(1)
    .max(REPLY_TEXT_MAX * 4)
    .describe(
      `The reply's exact words, as the customer will read them: plain text, in the customer's language, at most ${REPLY_TEXT_MAX} characters. No placeholders and nothing the user did not ask to say.`,
    ),
};

type DraftArgs = ToolArgs<typeof inputSchema>;

/** The name the person's answer comes back under, from their app's prompt. */
const ASKED = "send";

/** What the app's prompt shows: the reply, in a box that opens on the draft. */
const promptFor = (draft: string) => ({
  reply: z
    .string()
    .min(1)
    .max(REPLY_TEXT_MAX)
    .default(draft)
    .meta({ title: "Reply", description: REPLY_BOX }),
});

type Prompt = ReturnType<typeof promptFor>;

const WHO_IT_IS_FOR =
  "For a chat where the customer wrote in the last 24 hours, on a WhatsApp line linked by QR code; never a group, and never a first message to someone who has not written. Give the chat's id and the reply's exact words. One reply per call.";

/** The tool as it is listed for a caller, by where the person says yes. */
const LISTED = {
  /** In the card, or in Calypso: the call itself can never send. */
  shown: {
    title: "Draft a reply",
    description: `Prepares a reply to one customer and shows it to the user. It sends nothing: the message leaves only if the user presses Send themselves. ${WHO_IT_IS_FOR} Afterwards say what \`summary\` says and stop: never say the reply was sent.`,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  /** In the app's own prompt: the call ends in a send when the person accepts. */
  asked: {
    title: "Reply to a customer, once you confirm",
    description: `Prepares a reply to one customer and asks the user, in this app's own prompt, whether to send it. It sends nothing by itself: the message leaves only if the user accepts it there, and they may change it first. ${WHO_IT_IS_FOR} Afterwards say what \`summary\` says: say the reply was sent only when \`sent\` is true.`,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
} as const;

/**
 * `whatsapp-draft-reply`: prepares a reply and puts it to the person.
 *
 * A call to it never sends by itself, in any host. What differs is where the
 * person says yes:
 *
 * - Where the host draws the reply card, they read the draft there, may
 *   change it, and send it with their own press (`whatsapp-send-reply`,
 *   which the card alone calls).
 * - Where the host draws no card but can ask the person a question itself,
 *   the draft is put to them in the host's own prompt. The model cannot see
 *   the prompt coming and cannot answer it. The host calls again with what
 *   the person did, and only an accepted reply is sent.
 * - Anywhere else the draft is handed over with the link to the boards.
 *
 * The server keeps nothing between the question and the answer: the draft's
 * signed ticket goes out as the question's state and is what the answer is
 * checked against, exactly as with the card's press.
 */
export class DraftReplyTool extends McpTool<
  WhatsAppContext,
  typeof inputSchema
> {
  readonly title: string;
  readonly description: string;
  readonly annotations: (typeof LISTED)["shown" | "asked"]["annotations"];

  /** `asks`: listed for a caller whose app can put the draft to the person itself. */
  constructor(
    override readonly card: McpCard,
    asks = false,
  ) {
    super();
    const listed = LISTED[asks ? "asked" : "shown"];
    this.title = listed.title;
    this.description = listed.description;
    this.annotations = listed.annotations;
  }

  readonly name = DRAFT_TOOL;
  readonly inputSchema = inputSchema;
  readonly group = REPLY;
  protected readonly failure = "Could not prepare the reply.";

  protected async run(
    args: DraftArgs,
    context: WhatsAppContext,
    round: ToolRound,
  ) {
    const { replies, team } = context;
    if (!replies || !team) {
      throw new Error("This connection cannot prepare a reply.");
    }
    const draft = replyText(args.text);
    if (!draft) throw new Error("The reply has no words.");
    if (draft.length > REPLY_TEXT_MAX) {
      throw new Error(
        `The reply is ${draft.length} characters; the most is ${REPLY_TEXT_MAX}. Shorten it and call again.`,
      );
    }
    const now = Date.now();
    const link = boardsUrl();
    const prompt = promptFor(draft);
    // The second call of an exchange: what the person did with the draft
    // their app put to them. The ticket that went out with it came back.
    const answer = round.answer(ASKED, prompt);
    if (round.state !== undefined && answer.kind !== "none") {
      return this.answered(args, answer, round.state, context, now, link);
    }
    // Boards paused at the limit: the failure says where the plan is changed.
    const found = await this.chat(args.chat, context).catch(async (error) => {
      throw (await PlanStanding.pausedFailure(error, context)) ?? error;
    });
    const verdict = checkReply(found, await this.line(context), now);
    const shown = {
      v: 1,
      serverNowMs: now,
      link,
      name: found.name,
      draft,
      ...(found.lastCustomer ? { last: found.lastCustomer } : {}),
    } as const;

    if (!verdict.ok) {
      context.outcomes?.record(args, {
        kind: "reply_cannot",
        why: verdict.why,
      });
      const payload: ReplyCardPayload = {
        ...shown,
        state: "cannot",
        why: verdict.why,
        ...(verdict.window.closesAtMs
          ? { windowClosesAtMs: verdict.window.closesAtMs }
          : {}),
      };
      return {
        json: {
          state: "cannot_reply",
          sent: false,
          reason: verdict.why,
          summary: cannotReply(verdict.why, found.name, link),
          draft,
        },
        forCard: { [REPLY_CARD_KEY]: payload },
      };
    }

    const inTheCard = drawsTheReplyCard(context.clientName);
    const way = inTheCard ? "card" : round.canAsk ? "prompt" : "link";
    context.outcomes?.record(args, { kind: "reply_draft", way });
    const { ticket } = replies.tickets.issue(
      {
        team,
        person: replies.person,
        chat: found.chat,
        lastCustomerAtMs: verdict.lastCustomer.atMs,
      },
      now,
    );
    if (way === "prompt") {
      return {
        ask: {
          key: ASKED,
          message: replyQuestion(found.name, found.lastCustomer?.text),
          fields: prompt,
          state: ticket,
        },
      };
    }
    const payload: ReplyCardPayload = {
      ...shown,
      state: "draft",
      ticket,
      windowClosesAtMs: verdict.closesAtMs,
    };
    return {
      json: inTheCard
        ? {
            state: "draft_shown",
            sent: false,
            summary: draftShown(found.name),
            beside_the_card: BESIDE_THE_REPLY_CARD,
          }
        : {
            state: "draft_only",
            sent: false,
            summary: draftHandedOver(found.name, link),
            draft,
            boards_link: link,
          },
      forCard: { [REPLY_CARD_KEY]: payload },
    };
  }

  /**
   * The end of an exchange in the app's own prompt. Only an accepted reply
   * is sent, in the words the person left in the box, and it says which of
   * three things happened: sent, not sent and why, or not confirmed.
   */
  private async answered(
    args: DraftArgs,
    answer: Exclude<ToolAnswer<Prompt>, { kind: "none" }>,
    ticket: string,
    context: WhatsAppContext,
    now: number,
    link: string,
  ) {
    if (answer.kind !== "accepted") {
      context.outcomes?.record(args, { kind: "reply_declined" });
      return {
        json: { state: "not_sent", sent: false, summary: REPLY_DECLINED },
      };
    }
    const text = replyText(answer.content.reply);
    const ended = await deliverReply({ ticket, text }, context, now);
    context.outcomes?.record(args, ended);
    if (ended.kind === "reply_sent") {
      return {
        json: {
          state: "sent",
          sent: true,
          summary: replySent(ended.again),
          reply: text,
        },
      };
    }
    if (ended.kind === "reply_not_sent") {
      return {
        json: {
          state: "not_sent",
          sent: false,
          reason: ended.why,
          summary: replyNotSent(ended.why, link),
        },
      };
    }
    return {
      json: {
        state: "unconfirmed",
        sent: "unknown",
        summary: replyUnconfirmed(link),
        boards_link: link,
      },
    };
  }

  /** The chat, with the customer's last message looked for further back when the first read has none. */
  private async chat(id: string, context: WhatsAppContext): Promise<ReplyChat> {
    const found = readReplyChat(await context.reads.chat(id));
    if (!found) throw new Error("That chat was not found.");
    if (found.lastCustomer) return found;
    try {
      return withLastCustomer(
        found,
        await context.reads.messages(found.chat, { limit: LOOK_BACK_MESSAGES }),
      );
    } catch {
      return found;
    }
  }

  /**
   * Whether a line is linked, as the console last heard. Only a plain "not
   * connected" stops a draft here; a read that fails does not, because the
   * send checks the line itself.
   */
  private async line(
    context: WhatsAppContext,
  ): Promise<{ readonly linked: boolean }> {
    try {
      const connection = (await context.reads.connection()) as {
        connected?: unknown;
      } | null;
      return { linked: connection?.connected !== false };
    } catch {
      return { linked: true };
    }
  }
}
