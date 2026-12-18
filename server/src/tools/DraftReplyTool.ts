import {
  type McpCard,
  McpTool,
  type ToolArgs,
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
import { REPLY_TEXT_MAX, replyText } from "../reply/ReplyText.js";
import {
  BESIDE_THE_REPLY_CARD,
  cannotReply,
  draftHandedOver,
  draftShown,
} from "../reply/ReplyWords.js";
import { boardsUrl } from "../WhatsAppConsole.js";
import { chat } from "./inputs.js";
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

/**
 * `whatsapp-draft-reply`: prepares a reply and shows it to the person.
 *
 * It sends nothing and changes nothing. Where the host draws the reply card,
 * the person reads the draft there, may change it, and sends it with their
 * own press (`whatsapp-send-reply`, which the card alone calls). Anywhere
 * else the draft is handed over with the link to the boards. In no host can
 * a call to this tool, or any other the model is offered, send a message.
 */
export class DraftReplyTool extends McpTool<
  WhatsAppContext,
  typeof inputSchema
> {
  constructor(override readonly card: McpCard) {
    super();
  }

  readonly name = DRAFT_TOOL;
  readonly title = "Draft a reply";
  readonly description =
    `Prepares a reply to one customer and shows it to the user. It sends nothing: the message leaves only if the user presses Send themselves. For a chat where the customer wrote in the last 24 hours, on a WhatsApp line linked by QR code; never a group, and never a first message to someone who has not written. Give the chat's id and the reply's exact words. One reply per call. Afterwards say what \`summary\` says and stop: never say the reply was sent.`;
  readonly inputSchema = inputSchema;
  readonly group = REPLY;
  readonly annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  protected readonly failure = "Could not prepare the reply.";

  protected async run(args: DraftArgs, context: WhatsAppContext) {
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
    const found = await this.chat(args.chat, context);
    const now = Date.now();
    const link = boardsUrl();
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
    context.outcomes?.record(args, {
      kind: "reply_draft",
      way: inTheCard ? "card" : "link",
    });
    const { ticket } = replies.tickets.issue(
      {
        team,
        person: replies.person,
        chat: found.chat,
        lastCustomerAtMs: verdict.lastCustomer.atMs,
      },
      now,
    );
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
