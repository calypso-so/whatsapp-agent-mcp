# WhatsApp Agent MCP server: your WhatsApp team inbox for Claude, ChatGPT and Cursor

Ask your AI which WhatsApp customers are waiting and for how long, who owns each chat, what every teammate handled and what the Calypso Agent answered by itself. It reads your team's [Calypso WhatsApp](https://www.calypso.so/whatsapp) boards. It never sends, replies, moves, assigns or closes.

Most people do not need this package. Connect your client to the hosted endpoint, sign in with Calypso and press Allow:

```text
https://whatsapp-mcp.calypso.so/whatsapp/mcp
```

See the [full readme](https://github.com/calypso-so/whatsapp-agent-mcp#readme) for what to ask, the ten tools and how each client connects.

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
| `POST /whatsapp/mcp` | WhatsApp Agent: ten read-only tools and two prompts |
| `GET /healthz` | `{ ok, version }` |

`GET` and `DELETE` on the MCP path answer 405: there are no sessions. Every `POST` builds a fresh server for its caller.

## Tools

`whatsapp-overview`, `whatsapp-connection-status`, `whatsapp-list-boards`, `whatsapp-list-chats`, `whatsapp-find-chat`, `whatsapp-open-chat`, `whatsapp-read-messages`, `whatsapp-list-follow-ups`, `whatsapp-agent-activity` and `whatsapp-list-conversations`. One scope, `whatsapp:read`. Every tool is marked read-only.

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
