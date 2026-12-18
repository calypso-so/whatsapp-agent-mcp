import { ToolGroup } from "@calypsohq/elephant-mcp-server/kit";

/** OAuth scope a connection must carry: boards, chats, messages, follow-ups. */
export const WHATSAPP_READ_SCOPE = "whatsapp:read";

/** OAuth scope that lets the chat pair the person's own WhatsApp phone. */
export const WHATSAPP_CONNECT_SCOPE = "whatsapp:connect";

/** OAuth scope that lets the person send a reply they pressed Send on. */
export const WHATSAPP_SEND_SCOPE = "whatsapp:send";

/**
 * Reading is nearly all there is. Every tool but one belongs to this group,
 * so every connection is offered them, and none of them changes anything.
 */
export const READ = ToolGroup.define({
  id: "read",
  scope: WHATSAPP_READ_SCOPE,
  can: "read boards, chats, their messages, follow-ups and agent activity",
  cannot: "",
});

/**
 * The one thing WhatsApp Agent does for the person besides reading: pair
 * their own WhatsApp phone to the workspace, by showing the QR code here.
 * A connection made before this scope existed is not offered the tool, and
 * is told to reconnect once to get it.
 */
export const CONNECT = ToolGroup.define({
  id: "connect",
  scope: WHATSAPP_CONNECT_SCOPE,
  can: "pair the user's own WhatsApp phone to the workspace by showing the QR code",
  cannot: "show the QR code that pairs a WhatsApp phone",
});

/**
 * Replying to a customer. The assistant drafts; the message leaves only on
 * the person's own press, in the reply card. A connection made before this
 * scope existed is not offered the tools, and is told to reconnect once.
 */
export const REPLY = ToolGroup.define({
  id: "reply",
  scope: WHATSAPP_SEND_SCOPE,
  can: "draft a reply to a customer, which the user sends with their own press",
  cannot: "prepare a reply to a customer",
});
