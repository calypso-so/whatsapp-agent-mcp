# WhatsApp Agent for the ChatGPT plugin directory

This folder holds what the directory listing is made of: the name and descriptions, the skills ChatGPT reads, the review cases and the owl. It holds no code. The package is built and validated by Elephant's packaging tool (`calypso-so/elephant-mcp`, `plugins/`), run against this folder with `--root`.

| Package | Product name | Listing title | Subtitle | Endpoint |
|---|---|---|---|---|
| `whatsapp-agent` | WhatsApp Agent by Calypso | WhatsApp Agent: Team Inbox | WhatsApp Business CRM insights | `https://whatsapp-mcp.calypso.so/whatsapp/mcp` |

## Commands

They expect the Elephant repository checked out next to this one (`../elephant`). Set `ELEPHANT_PLUGINS` to its `plugins/` folder when it lives elsewhere. Run `npm ci` there once.

```bash
npm run build            # validate, then write out/whatsapp-agent/openai/ and out/whatsapp-agent-openai-<version>.zip
npm run validate         # validate only, writes nothing
npm run validate:online  # also fetches every URL in the manifest and the skills
```

A build fails on any error. The ZIP is reproducible: the same files always give the same bytes and SHA-256.

## Layout

```
slugs.json                              the binding names: package, product name, listing title, endpoint, scope, tools
profiles/whatsapp-agent/
  plugin.config.json                    listing copy, tools, review cases, forbidden wording
  skills/<name>/SKILL.md                what ChatGPT reads to decide when and how to use each tool
shared/assets -> ../../assets           the owl (icon.png 512, logo.png 1024), one copy for the repo
out/                                    build output, not committed
```

`plugin.config.json` and `slugs.json` must agree. A name changes in both or the build fails.
