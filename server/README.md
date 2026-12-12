# WhatsApp Agent MCP server: your WhatsApp team inbox for Claude, ChatGPT and Cursor

Ask your AI which WhatsApp customers are waiting and for how long, who owns each chat, what every teammate handled and what the Calypso Agent answered by itself. It reads your team's [Calypso WhatsApp](https://www.calypso.so/whatsapp) boards. It never sends, replies, moves, assigns or closes.

Most people do not need this package. Connect your client to the hosted endpoint, sign in with Calypso and press Allow:

```text
https://whatsapp-mcp.calypso.so/whatsapp/mcp
```

See the [full readme](https://github.com/calypso-so/whatsapp-agent-mcp#readme) for what to ask, the eleven tools and how each client connects.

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
| `POST /whatsapp/mcp` | WhatsApp Agent: ten read-only tools, one that pairs a phone, and two prompts |
| `GET /healthz` | `{ ok, version }` |

`GET` and `DELETE` on the MCP path answer 405: there are no sessions. Every `POST` builds a fresh server for its caller.

## Tools

`whatsapp-overview`, `whatsapp-connection-status`, `whatsapp-connect-line`, `whatsapp-list-boards`, `whatsapp-list-chats`, `whatsapp-find-chat`, `whatsapp-open-chat`, `whatsapp-read-messages`, `whatsapp-list-follow-ups`, `whatsapp-agent-activity` and `whatsapp-list-conversations`. Two scopes: `whatsapp:read` for the ten tools that read (all marked read-only), `whatsapp:connect` for the one that pairs the person's own phone. That one calls the console's pairing proxy with the person's own access token, so the console's checks (membership, plan, room for a free line) apply unchanged; the QR code is returned as an image and as `qr_code`, the text the image encodes, for an assistant that draws the code when it cannot show the image. Neither is ever logged.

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
| `outcome` | `ok` or `error`. The two connection tools say what they found instead: `code_shown`, `connected`, `connecting`, `already_connected`, `refused`, `too_many`, `use_channels`, `no_token` or `not_connected` |
| `attempt`, `seconds` | With a code: which code of this pairing it is, and the seconds it is good for |
| `reason`, `http` | With a refusal: why (`full`, `unentitled`, `forbidden`, `unauthorized` or `unavailable`) and the console's HTTP status |

The line never carries the QR code, the pairing link or a token, and never an email, a person's name or a phone number. Nothing the caller typed and nothing from an answer is written to it.

## Commands

```bash
npm ci
npm test          # build + node --test
npm run lint
npm run smoke     # starts the HTTP server locally and probes health, the sign-in challenge and 405s
npm start         # node dist/index.js
```

## License

[MIT](LICENSE).
