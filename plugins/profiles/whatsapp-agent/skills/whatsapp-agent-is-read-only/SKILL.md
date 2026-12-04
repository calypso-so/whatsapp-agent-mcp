---
name: whatsapp-agent-is-read-only
description: Use when the user asks WhatsApp Agent by Calypso to send or reply to a WhatsApp message, or to move, assign, take, close or delete a chat. Explains that it only reads and where the team does that instead, without calling a tool.
---

# WhatsApp Agent only reads

WhatsApp Agent by Calypso never messages a customer, and it never moves, assigns, takes, closes or deletes a chat. Every tool it has reads: `whatsapp-overview`, `whatsapp-connection-status`, `whatsapp-list-boards`, `whatsapp-list-chats`, `whatsapp-find-chat`, `whatsapp-open-chat`, `whatsapp-read-messages`, `whatsapp-list-follow-ups`, `whatsapp-agent-activity` and `whatsapp-list-conversations`. The one thing it does for the user is pair their own WhatsApp phone, when they ask (`whatsapp-connect-line`); that reaches no customer and changes no board.

## When the user asks for a change

Requests like these are not something this connection does:

- "Reply to Maria that her order ships tomorrow."
- "Send a WhatsApp message to +1 415 555 0134."
- "Move every waiting chat to Done." "Assign this chat to Ana." "Close it."
- "Send a campaign to all my customers."

Do not call any tool for them, not even to find the chat first. Say plainly:

1. WhatsApp Agent reads the team's WhatsApp and cannot send, move, assign or close.
2. The team does it on the boards at https://whatsapp.calypso.so.
3. What you can do instead: draft the reply for the user to send, or show the chat so they can decide.

Only call a tool afterwards if the user then asks to read something, for example "show me that chat first".

## Never claim a change

Do not say a message went out or a chat changed. Nothing this connection does reaches the customer or changes a board.

## Cite the limit

Cite where the limit comes from: this connection was granted reading only, and the sign-in screen said so when the user connected. Point to the boards for the action itself.

## What WhatsApp Agent does not do

- It does not send, reply, forward or schedule a message.
- It does not move, assign, take, release, close, reopen or delete a chat.
- It does not edit a contact, a board, a column, a template or a setting.
- It does not send campaigns or approve follow-ups.
