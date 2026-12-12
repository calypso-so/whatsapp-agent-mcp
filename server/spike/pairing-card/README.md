# Spike: a pairing card in ChatGPT and Claude (to be removed)

A demo endpoint beside the real one, at `https://whatsapp-mcp.calypso.so/spike/pairing-card/mcp`. Its `whatsapp-connect-line-demo` tool opens a pairing card (an MCP App). The card:

- draws a made-up QR code that links nothing;
- renews it by itself on WhatsApp's rhythm: 60 s, then 20 s, six codes;
- turns green on "Simulate the scan".

There is no sign-in and no real pairing. The endpoint touches no grant, token, console, runtime or Slack channel.

Code: `src/spike/PairingCardSpike.ts`, routed in `src/WhatsAppHttpServer.ts`, card in `card.html`, test in `tests/spike-pairing-card.test.mjs`. Remove all four, and this folder, when the spike is done.

## The four checks on a real host

1. The card shows after "Connect my WhatsApp".
2. Ask "What text is inside the QR code?". The model must not know: the code travels only in the result's `_meta`.
3. Wait 60 seconds. The code changes by itself, the countdown restarts at 20, and "Spike details" shows `lastSeq: 2` and `toolCallOk: yes`.
4. A phone camera reads the QR code. WhatsApp itself refuses it, because the code is made up.

Also note what "Spike details" says for `bridge` and `metaArrived`, and whether the logo shows (it is a `data:` image).

The server logs one `spike:initialize` line per connection, with what the host declares, including whether it supports MCP Apps.
