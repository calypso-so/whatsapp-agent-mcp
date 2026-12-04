---
name: check-the-connection
description: Use when the user asks whether their WhatsApp number is connected, paused or disconnected, why new chats stopped arriving, or how to reconnect WhatsApp. Reads the line's state with whatsapp-connection-status and gives the link the user opens in a browser to scan the QR code.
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

## What each state means

- `connected`: the line is linked and working. There is nothing to do.
- `paused`: the line is linked, and new conversations are paused. The user resumes them at https://whatsapp.calypso.so/channels.
- `reconnecting`: the line is coming back by itself. There is nothing to do. Check again in a minute.
- `disconnected`: the line dropped and needs a new scan. Give the `pairing_link`.
- `connecting`: a QR code is waiting to be scanned. Give the `pairing_link`.
- `setup_pending`: a WhatsApp Business sign-up was started and not finished. The user finishes it at https://whatsapp.calypso.so/channels.
- `not_connected`: no line is connected yet. Give the `pairing_link` when there is one. Otherwise the user connects a line at https://whatsapp.calypso.so/channels.

## Give the link, never ask for a code

- The user opens `pairing_link` in a browser, signs in to Calypso if asked, and scans the QR code on that page with the phone that has the WhatsApp. The page says when the line is connected.
- Give the link exactly as returned. Do not build one and do not change it.
- Nothing is typed into the chat. Do not ask for a code, a password or a phone number, and do not ask the user to paste or describe the QR code. If the user offers one, tell them not to share it here and give them the link instead.
- When there is no `pairing_link`, do not send the user to a QR code. A workspace on the WhatsApp Business connection is sent to the console at https://whatsapp.calypso.so/channels instead.
- After the user says they scanned, call `whatsapp-connection-status` again and report the new state.

## Cite the state

Cite the state as returned and when it was last reported (`as_of`), for example "disconnected, as last reported at 09:12 UTC". Say `next_step` as written and quote the times as returned. Say the line is connected only when `connected` is true.

## What WhatsApp Agent does not do

- It does not pair, connect, reconnect, pause or resume a line. The user does that in a browser, on the page the link opens or at https://whatsapp.calypso.so/channels.
- It does not show a QR code, and it does not take a code, a password or a phone number.
- It does not test the phone live. The state is what the line last reported.
- It does not check billing or quality on a WhatsApp Business line. A linked one is reported as connected.
