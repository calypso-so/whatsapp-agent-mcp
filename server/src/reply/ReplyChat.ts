import {
  LAST_MESSAGE_CHARS,
  type LastMessage,
} from "../card/ReplyCardPayload.js";

/**
 * What a reply needs to know of a chat, read from the API's answers.
 *
 * The API decides what a chat is; this file only picks out the four things a
 * reply turns on: who it is, whether it is a group, whether a WhatsApp
 * Business line answers it, and the customer's last message. Anything it
 * cannot read is left out, never guessed.
 */
export type ReplyChat = {
  readonly chat: string;
  readonly name: string;
  readonly group: boolean;
  /** True when the chat is on a WhatsApp Business line. */
  readonly businessLine: boolean;
  readonly lastCustomer?: LastMessage;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** The newest message the customer wrote among these, if any. */
export function lastCustomerMessage(
  messages: unknown,
): LastMessage | undefined {
  if (!Array.isArray(messages)) return undefined;
  let newest: LastMessage | undefined;
  for (const one of messages) {
    const message = record(one);
    if (message?.sender !== "customer" || typeof message.at !== "string") {
      continue;
    }
    const atMs = Date.parse(message.at);
    if (!(atMs > 0) || (newest && atMs <= newest.atMs)) continue;
    const text = typeof message.text === "string" ? message.text : "";
    newest = { atMs, text: text.slice(0, LAST_MESSAGE_CHARS) };
  }
  return newest;
}

/** A chat as `/whatsapp/chats/{id}` answers it, or null when it is not one. */
export function readReplyChat(detail: unknown): ReplyChat | null {
  const found = record(detail);
  const chat = record(found?.chat);
  if (!chat || typeof chat.chat !== "string" || !chat.chat) return null;
  const lastCustomer = lastCustomerMessage(found?.recent_messages);
  return {
    chat: chat.chat,
    name: typeof chat.contact === "string" ? chat.contact : "",
    group: chat.group === true,
    // The API applies Meta's own window on its Business lines and nowhere else.
    businessLine: record(found?.reply_window)?.applies === true,
    ...(lastCustomer ? { lastCustomer } : {}),
  };
}

/** The same chat with the customer's last message found further back. */
export function withLastCustomer(
  chat: ReplyChat,
  olderMessages: unknown,
): ReplyChat {
  if (chat.lastCustomer) return chat;
  const lastCustomer = lastCustomerMessage(record(olderMessages)?.messages);
  return lastCustomer ? { ...chat, lastCustomer } : chat;
}
