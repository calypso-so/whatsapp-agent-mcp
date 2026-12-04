---
name: connect-your-whatsapp
description: Use when the user asks to connect, pair or reconnect their WhatsApp phone, or when whatsapp-connection-status says a QR scan is the fix. Shows the QR code in the chat with whatsapp-connect-line, says how long it is good for, and renews it until the phone is connected.
---

# Connect your WhatsApp from the chat

Use this when the user wants their WhatsApp phone paired to the workspace: "connect my WhatsApp", "pair my number", "my WhatsApp dropped, reconnect it", or when `whatsapp-connection-status` returns `can_pair_by_qr: true`.

## Show the code

Call `whatsapp-connect-line` with no arguments. It starts the pairing (or picks up the one already running) and returns:

- An image: the QR code to scan. Show it.
- `next_step`: the words to say. Say them as written. They tell the user to open WhatsApp → Linked devices → Link a device, how many seconds the code is good for, and where the bigger-screen page is.
- `qr_valid_for_seconds`: how long the code lasts. It is in the words already; do not convert it to minutes.
- `pairing_link`: the page that shows the same code. Give it as returned, never built or changed.
- `attempt`: which code this is in the pairing.

Show the image together with `next_step`. Never describe the code, and never ask the user to type, paste, read out or photograph a code, a password or a phone number. If the user offers one, tell them not to share it here.

## Repeat until connected

The code lasts about a minute. Call `whatsapp-connect-line` again when:

- the user says they scanned it: the answer is `connected` once the phone is linked, or `connecting` while it finishes (ask them to wait a few seconds, then call again);
- the user says the code faded, expired or did not work: a current or fresh code comes back with new seconds;
- the user asks for a new code.

Call it once per thing the user says: never twice in a row without a word from the user in between, and never on a timer. When `next_step` says the codes have been shown several times without a scan, stop showing codes and give the link: that page renews the code on its own.

## When there is no code

- `connected` with "already connected": there is nothing to scan. Offer the overview.
- The workspace uses the WhatsApp Business connection: `next_step` sends the user to the console. Do not look for a code.
- Free WhatsApp lines are full: say so, with the way forward in `next_step` (connect later, or on a paid plan).
- The workspace has no active plan: `next_step` says where to choose one.
- The connection was made before pairing from the chat existed: the tool is not offered. Give the `pairing_link` from `whatsapp-connection-status` and say that reconnecting WhatsApp Agent once will let the code show here.
- The pairing service did not answer: say so and offer the link; try again if the user asks.

## Cite the state

After a scan, say the line is connected only when the tool answered `connected`. Quote `qr_valid_for_seconds` and the times as returned.

## What WhatsApp Agent does not do

- It does not pause, resume, disconnect or move a line, and it does not change which number is paired. The user does that at https://whatsapp.calypso.so/channels.
- It does not take a code, a password or a phone number.
- It does not message anyone. Pairing a phone sends nothing to a customer.
