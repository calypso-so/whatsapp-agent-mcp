import type { LastMessage, ReplyWhy } from "../card/ReplyCardPayload.js";
import type { ReplyChat } from "./ReplyChat.js";
import { type ReplyWindow, replyWindow } from "./ReplyWindow.js";

export type ReplyVerdict =
  | {
      readonly ok: true;
      readonly lastCustomer: LastMessage;
      readonly closesAtMs: number;
    }
  | {
      readonly ok: false;
      readonly why: ReplyWhy;
      readonly window: ReplyWindow;
    };

/**
 * Whether a chat can be answered from here, and if not, the one reason.
 *
 * The order is the order a person would want to hear it in: what the chat
 * is before what time it is. Pure: a chat, the line and a moment in, one
 * verdict out. The send is checked again downstream; this is what the draft
 * is told.
 */
export function checkReply(
  chat: ReplyChat,
  line: { readonly linked: boolean },
  nowMs: number,
): ReplyVerdict {
  const window = replyWindow(chat.lastCustomer?.atMs, nowMs);
  const no = (why: ReplyWhy): ReplyVerdict => ({ ok: false, why, window });
  if (chat.group) return no("group");
  if (chat.businessLine) return no("business_line");
  if (!chat.lastCustomer || !window.closesAtMs) return no("never_wrote");
  if (!window.open) return no("window_closed");
  if (!line.linked) return no("not_linked");
  return {
    ok: true,
    lastCustomer: chat.lastCustomer,
    closesAtMs: window.closesAtMs,
  };
}
