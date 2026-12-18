# WhatsApp Agent MCP server: your WhatsApp team inbox for Claude, ChatGPT and Cursor

Ask your AI which WhatsApp customers are waiting and for how long, who owns each chat, what every teammate handled and what the Calypso Agent answered by itself. It reads your team's [Calypso WhatsApp](https://www.calypso.so/whatsapp) boards. It never sends, replies, moves, assigns or closes.

Most people do not need this package. Connect your client to the hosted endpoint, sign in with Calypso and press Allow:

```text
https://whatsapp-mcp.calypso.so/whatsapp/mcp
```

See the [full readme](https://github.com/calypso-so/whatsapp-agent-mcp#readme) for what to ask, the tools and how each client connects.

## Run it yourself

The same server, on your machine. Node 20 or later.

```bash
npx -y @calypsohq/whatsapp-agent-mcp-server
```

It listens on `http://localhost:8080/whatsapp/mcp` over Streamable HTTP. Sign-in with Calypso happens on the hosted endpoint only; a local server takes a Calypso API key that can read WhatsApp boards, sent as a bearer token.

| Env | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | listen port |
| `CALYPSO_API_BASE_URL` | `https://api.calypso.so/v1` | Calypso API |
| `WHATSAPP_REQUESTS_PER_MINUTE` | `120` | per-caller request budget |

## Endpoints

| Path | Purpose |
|---|---|
| `POST /whatsapp/mcp` | WhatsApp Agent: ten read-only tools, one that pairs a phone, one that drafts a reply, and two prompts |
| `GET /healthz` | `{ ok, version }` |

`GET` and `DELETE` on the MCP path answer 405: there are no sessions. Every `POST` builds a fresh server for its caller.

## Tools

`whatsapp-overview`, `whatsapp-connection-status`, `whatsapp-connect-line`, `whatsapp-list-boards`, `whatsapp-list-chats`, `whatsapp-find-chat`, `whatsapp-open-chat`, `whatsapp-read-messages`, `whatsapp-list-follow-ups`, `whatsapp-agent-activity` and `whatsapp-list-conversations`. Two scopes: `whatsapp:read` for the ten tools that read (all marked read-only), `whatsapp:connect` for the one that pairs the person's own phone. That one calls the console's pairing proxy with the person's own access token, so the console's checks (membership, plan, room for a free line) apply unchanged; the QR code is returned as an image and as `qr_code`, the text the image encodes, for an assistant that draws the code when it cannot show the image. Neither is ever logged.

### The pairing card

A host that supports MCP Apps (ChatGPT, Claude) can draw a card beside the answer of the connection check and of the connect tool. From the connection check it opens on a welcome: what WhatsApp Agent does, why it is safe to connect, and one Connect WhatsApp button. The card then shows the code, counts it down, puts the next one in its place by itself and turns green when the phone is linked, so the assistant does not have to be asked for each new code. It reads the line through one more tool, `whatsapp-pairing-watch`, which is for the card alone (hosts never offer it to the model) and only reads: it starts, renews and changes nothing. The card loads nothing from outside and calls nothing but this server's own tools, through the host.

A caller offered the card still gets the full answer, so a host that draws no card loses nothing. The card is being rolled out workspace by workspace; a workspace without it is offered exactly the tools above.

To see the card work without a host and without a phone, on made-up codes:

```bash
npm run build
npm run card:dev   # then open http://localhost:8767
```

### The reply card

`whatsapp-draft-reply` prepares a reply to one customer and sends nothing. A host that draws cards shows the draft beside the customer's last message, in a box the person can change, with Send and Cancel. The press calls `whatsapp-send-reply`, a tool for the card alone that the model is never offered, and the reply goes out through the console's proxy with the person's own access token, as the pairing does. It needs the `whatsapp:send` scope, which a person switches on when they connect.

A reply leaves at most once: the card locks on the first press, the reply's id is worked out from the chat, the customer message it answers and its words, and the draft's signed ticket is for one connection, one chat and ten minutes. A chat can be answered for 24 hours after the customer's last message.

A host that draws no card but can ask the person a question itself (elicitation, on the 2026-07-28 protocol) puts the draft to them in its own prompt: the question, the customer's last message, and the reply in a box they can change. The model cannot see the prompt coming and cannot answer it. The host calls the tool again with what the person did, and only an accepted reply is sent, under the same rules and the same ticket as the card's press. Such a caller is listed `whatsapp-draft-reply` as a tool that can send (`readOnlyHint: false`); every other caller is listed it as read-only, which for them it is. A host that can do neither gets the draft and a link to the boards, and cannot send.

## Logs

The server writes JSON lines to stdout: one for each HTTP request, and one for each tool call.

```json
{"evt":"tool","tool":"whatsapp-connect-line","team":"team-1","client":"ChatGPT","ms":412,"outcome":"code_shown","attempt":1,"seconds":50}
```

| Field | What it says |
|---|---|
| `tool` | The tool that ran |
| `team`, `client` | The workspace's id and the name the AI client registered with. Both are `null` for a call made with an API key |
| `ms` | How long the call took |
| `outcome` | `ok` or `error`. The two connection tools say what they found instead: `code_shown`, `connected`, `connecting`, `already_connected`, `refused`, `too_many`, `use_channels`, `no_token` or `not_connected`. The pairing card reads the line every few seconds: an ending it saw is `card_connected` or `card_stopped`, and every read between is `card_read` |
| `attempt`, `seconds` | With a code: which code of this pairing it is, and the seconds it is good for |
| `saw`, `was`, `left_ms` | With a read by the pairing card: what it found (`pairing`, `connecting`, `connected`, `stopped` or `cannot_pair`), what the card had on screen before, and, with a code, the milliseconds that code had left. `attempt` says which code it is |
| `hidden_ms`, `failed`, `screen`, `touch`, `platform` | What the pairing card says of itself with a read: the milliseconds it was out of view since its last read, the reads that failed in a row before this one (left out when none), the shorter side of the device's screen in CSS pixels, whether the device is used by touch, and where the host says it runs (`web`, `desktop` or `mobile`, when it says) |
| `reason`, `http` | With a refusal: why (`full`, `unentitled`, `forbidden`, `unauthorized` or `unavailable`) and the console's HTTP status |

The line never carries the QR code, the pairing link or a token, and never an email, a person's name or a phone number. Nothing the caller typed and nothing from an answer is written to it.

## Commands

```bash
npm ci
npm test          # build + node --test
npm run lint
npm run smoke     # starts the HTTP server locally and probes health, the sign-in challenge and 405s
npm run card:dev  # the pairing card on made-up codes, at http://localhost:8767
npm start         # node dist/index.js
```

## License

[MIT](LICENSE).
