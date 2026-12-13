// Builds the pairing card: one HTML file with its script, styles and logo
// inside, at dist/card/pairing.html. The card loads nothing from outside, so
// everything it needs has to be in this one file.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const server = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(server, "dist", "card", "pairing.html");

const bundle = await build({
  entryPoints: [path.join(server, "card", "main.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
  legalComments: "none",
  write: false,
  // The card's client (@modelcontextprotocol/ext-apps 1.x) is built with the
  // zod it has always shipped with, pinned in devDependencies. The server
  // moved to zod 4; bundled into the page it adds about 200 KB and changes
  // the page, and so its address, for nothing the card uses.
  alias: { zod: "zod-for-card" },
});
// Inside a <script>, the one sequence that must not appear as it is.
const script = bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const logo = `data:image/png;base64,${readFileSync(
  path.join(server, "..", "assets", "icon.png"),
).toString("base64")}`;

const page = readFileSync(path.join(server, "card", "pairing.html"), "utf8")
  .replace("__CARD_LOGO__", () => logo)
  .replace("__CARD_SCRIPT__", () => script);

mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, page);
console.log(
  `pairing card: ${(page.length / 1024).toFixed(0)} KB → ${path.relative(server, out)}`,
);
