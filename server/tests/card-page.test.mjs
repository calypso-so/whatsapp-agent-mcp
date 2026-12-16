import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The page's code finds its elements by id, and an id that is not in the
// page is found only when that part runs in a host. Read from the sources:
// every id the code names is in the page, and each is there once.

const page = readFileSync(
  new URL("../card/pairing.html", import.meta.url),
  "utf8",
);
const view = readFileSync(
  new URL("../card/PairingView.ts", import.meta.url),
  "utf8",
);

const inPage = [...page.matchAll(/\sid="([^"]+)"/g)].map((found) => found[1]);

test("every element the card's code asks for is in the page", () => {
  const named = new Set();
  // el("id"), say("id", ...), the lists of ids, and the sections by view.
  for (const found of view.matchAll(
    /\b(?:el(?:<[^>]+>)?|say)\(\s*"([^"`$]+)"/g,
  )) {
    named.add(found[1]);
  }
  for (const list of view.matchAll(/for \(const id of \[([^\]]+)\]\)/g)) {
    for (const found of list[1].matchAll(/"([^"]+)"/g)) named.add(found[1]);
  }
  const sections = view.match(/const SECTIONS = \[([^\]]+)\]/);
  assert.ok(sections, "the list of sections was not found");
  for (const found of sections[1].matchAll(/"([^"]+)"/g)) named.add(found[1]);
  for (const at of [0, 1, 2]) {
    for (const id of [
      `trust${at}`,
      `trust${at}Text`,
      `value${at}`,
      `value${at}Text`,
    ]) {
      named.add(id);
    }
  }
  for (const id of ["fact0", "fact1"]) named.add(id);

  assert.ok(named.size > 40, `only ${named.size} ids were read from the code`);
  const missing = [...named].filter((id) => !inPage.includes(id));
  assert.deepEqual(missing, []);
});

test("no id is in the page twice", () => {
  const twice = inPage.filter((id, at) => inPage.indexOf(id) !== at);
  assert.deepEqual(twice, []);
});
