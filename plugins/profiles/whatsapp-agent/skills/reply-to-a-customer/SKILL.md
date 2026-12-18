---
name: reply-to-a-customer
description: Use when the user asks to reply to, answer or write back to a customer on WhatsApp, or to tell a customer something. Drafts the reply with whatsapp-draft-reply and shows it in a card; the reply is sent only when the user presses Send themselves.
---

# Reply to a customer

WhatsApp Agent by Calypso never sends a message by itself. It prepares the reply and shows it to the user. The user reads it, changes it if they like, and presses Send. That press is the only thing that sends.

Use this for "reply to Maria that her order ships tomorrow", "tell the customer who has waited longest we are on it", "answer this chat".

## Before you draft

1. Find the chat. If you do not have its id yet, use `whatsapp-find-chat` for a customer by name, or `whatsapp-list-chats` with `state: "unanswered"` for whoever is waiting.
2. Read what the customer said when the reply depends on it: `whatsapp-open-chat`, or `whatsapp-read-messages` for more.
3. Write the reply in the customer's language, in the team's voice, and say only what the user asked you to say. No placeholders, no invented prices, dates or promises.

## Draft it

Call `whatsapp-draft-reply` with the chat's id (`chat`) and the reply's exact words (`text`, at most 1,000 characters). One reply per call.

- When the answer's `state` is `draft_shown`, a card is on screen with the customer's last message, the draft and a Send button. Say `summary` once, as written, and stop. Do not repeat the draft, and do not call the tool again for the same reply.
- When `state` is `draft_only`, this app has no Send button. Give the user the draft as written and the link in `boards_link`, and say they send it from there.
- When `state` is `cannot_reply`, say `summary`: it gives the reason and where the user can still reply.

Some apps draw no card but ask the user themselves, in their own prompt, whether to send the draft. There the same call waits for the user's answer and says how it ended:

- `sent`, with `sent: true`: the user accepted and the reply left. Say so, with the words in `reply`, which are the reply as the user left it. Do not send it again.
- `not_sent`: nothing left. Say `summary`: the user chose not to send it, or it gives the reason.
- `unconfirmed`: it may or may not have left. Say `summary` and do not call the tool again for this reply.

If the user wants the wording changed before sending, they can change it in the card. Call the tool again only when they ask you for a different reply.

## Never say it was sent

You are not the one who sends, and you are not told when the user presses Send. Say that a draft is on screen and that nothing has been sent. If the user says they pressed Send, take their word; to check, read the chat with `whatsapp-read-messages`. The one time you say a reply was sent is when the answer itself says `sent: true`: that is the user's own yes, given in their app's prompt.

## Cite the chat

Name the customer you are replying to and the message you are answering, with its time, so the user can see the reply fits. Quote the customer's words as returned when the reply turns on them.

## When a reply cannot be sent from here

`whatsapp-draft-reply` answers `cannot_reply` with one of these reasons. Say what `summary` says:

- More than 24 hours have passed since the customer's last message. The user replies in Calypso.
- The customer has not written in the chat. A first message is written in Calypso.
- The chat is a group.
- The chat is on a WhatsApp Business line, which does not send from here yet.
- No WhatsApp is linked. See the `check-the-connection` skill.

## When the tool is not among yours

A connection made before replying existed does not have `whatsapp-draft-reply`. Do not look for another way to send. Say that reconnecting WhatsApp Agent once adds it, and that until then the user replies on the boards at https://whatsapp.calypso.so. You can still write the reply for them to paste there.

## What WhatsApp Agent does not do

- It does not send by itself, to one customer or to many.
- It does not write first to a number that has not written.
- It does not send files, images, voice notes or templates.
- It does not send to a group.
