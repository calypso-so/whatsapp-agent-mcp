---
name: check-the-connection
description: Use when the user asks whether their WhatsApp number is connected, paused or disconnected, why new chats stopped arriving, or how to reconnect WhatsApp. Reads the line's state with whatsapp-connection-status and, when a scan is the fix, shows the QR code in the chat with whatsapp-connect-line.
---

# Check the WhatsApp connection

Use this for the state of the team's WhatsApp line: "is my WhatsApp connected", "why are no new chats coming in", "how do I reconnect my number". Use it too when `whatsapp-overview` comes back empty or looks stale.

## Check it

Call `whatsapp-connection-status` with no arguments. It reads and changes nothing. It returns:

- `state`: one of the seven states below.
- `connected`: true when the line is linked.
- `line`: the kind of line. `personal_qr` is a phone paired by QR code. `business_app` and `api` are WhatsApp Business lines. Null means none.
- `receiving_new_conversations`: whether new conversations are coming in.
- `last_connected_at`, `last_disconnected_at`: when the line last connected and last dropped.
- `as_of`: when the state was last reported. It is what the line last said, not a live probe.
- `can_pair_by_qr` and `pairing_link`: the link is present only when a QR scan is the fix.
- `next_step`: what to tell the user. It is absent when the line is connected.
- `to_connect`: for you, not for the user: how a line is connected from here. It is present only when a QR scan is the fix.

## What each state means

- `connected`: the line is linked and working. There is nothing to do.
- `paused`: the line is linked, and new conversations are paused. The user resumes them at https://whatsapp.calypso.so/channels.
- `reconnecting`: the line is coming back by itself. There is nothing to do. Check again in a minute.
- `disconnected`: the line dropped and needs a new scan. Offer to show the code here with `whatsapp-connect-line`, or give the `pairing_link`.
- `connecting`: a QR code is waiting to be scanned. Show it here with `whatsapp-connect-line`, or give the `pairing_link`.
- `setup_pending`: a WhatsApp Business sign-up was started and not finished. The user finishes it at https://whatsapp.calypso.so/channels.
- `not_connected`: no line is connected yet. When `can_pair_by_qr` is true, offer to show the code here with `whatsapp-connect-line`. Otherwise the user connects a line at https://whatsapp.calypso.so/channels.

## Show the code here, or give the link; never ask for a code

- When the status answer's `to_connect` says a card is shown with it, the card's own Connect WhatsApp button starts the pairing, shows the code and confirms the link. Say `next_step` once, as written, and do not call `whatsapp-connect-line` unless the user asks in words to see the code.
- When `can_pair_by_qr` is true and `whatsapp-connect-line` is available, call it when the user wants to connect. It returns the code as an image, `qr_valid_for_seconds` and `next_step`: show the image and say `next_step` as written. The `pairing_link` is the same code on a bigger screen; give it exactly as returned, never built or changed.
- Where a pairing card is shown with the answer, the card draws the code, counts it down, renews it and confirms the link by itself. Say `next_step` once. Do not show the image or draw `qr_code` as well, and do not call `whatsapp-connect-line` again unless the user asks for it. When the card says the phone is connected, go on with what the user wanted.
- The answer also carries `qr_code`, the text the image encodes. When the image is not shown to the user, draw `qr_code` as a QR code once and show that. `qr_code` is only for drawing: never write it out as text and never send it anywhere else. It stops working at `qr_expires_at`.
- When `whatsapp-connect-line` is not available (a connection made before it existed), give the `pairing_link`: the user opens it in a browser, signs in to Calypso if asked, and scans the QR code there. Say that reconnecting WhatsApp Agent once will let the code show here.
- Nothing is typed into the chat. Do not ask for a code, a password or a phone number, and do not ask the user to paste or describe the QR code. If the user offers one, tell them not to share it here and give them the link instead.
- When there is no `pairing_link`, do not send the user to a QR code. A workspace on the WhatsApp Business connection is sent to the console at https://whatsapp.calypso.so/channels instead.
- Where no card is shown: when the user says they scanned, or the code faded, call `whatsapp-connect-line` again: it answers `connected` once the phone is linked, or shows a current or fresh code. Call it once per thing the user says, never on a timer. When its `next_step` says to use the link, give the link and stop showing codes.

## Cite the state

Cite the state as returned and when it was last reported (`as_of`), for example "disconnected, as last reported at 09:12 UTC". Say `next_step` as written and quote the times as returned. Say the line is connected only when `connected` is true.

## What WhatsApp Agent does not do

- It does not pause, resume or disconnect a line. The user does that at https://whatsapp.calypso.so/channels.
- It does not take a code, a password or a phone number. The code is shown, never typed.
- It does not test the phone live. The state is what the line last reported.
- It does not check billing or quality on a WhatsApp Business line. A linked one is reported as connected.
