import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// A page's code finds its elements by id, and an id that is not in the page
// is found only when that part runs in a host. Read from the sources: every
// id the code names is in its page, and each is there once.

const source = (name) =>
  readFileSync(new URL(`../card/${name}`, import.meta.url), "utf8");
const idsIn = (page) =>
  [...page.matchAll(/\sid="([^"]+)"/g)].map((found) => found[1]);
/** el("id"), say("id", ...) and the lists of ids a view walks. */
function idsNamedBy(view) {
  const named = new Set();
  for (const found of view.matchAll(
    /\b(?:el(?:<[^>]+>)?|say)\(\s*"([^"`$]+)"/g,
  )) {
    named.add(found[1]);
  }
  for (const list of view.matchAll(/for \(const id of \[([^\]]+)\]\)/g)) {
    for (const found of list[1].matchAll(/"([^"]+)"/g)) named.add(found[1]);
  }
  return named;
}

const page = source("pairing.html");
const view = source("PairingView.ts");
const inPage = idsIn(page);

test("every element the pairing card's code asks for is in its page", () => {
  const named = idsNamedBy(view);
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

test("every element the right-now card's code asks for is in its page", () => {
  const named = idsNamedBy(source("NowView.ts"));
  assert.ok(named.size > 15, `only ${named.size} ids were read from the code`);
  const there = idsIn(source("now.html"));
  assert.deepEqual(
    [...named].filter((id) => !there.includes(id)),
    [],
  );
});

test("every element the reply card's code asks for is in its page", () => {
  const named = idsNamedBy(source("ReplyView.ts"));
  assert.ok(named.size > 20, `only ${named.size} ids were read from the code`);
  const there = idsIn(source("reply.html"));
  assert.deepEqual(
    [...named].filter((id) => !there.includes(id)),
    [],
  );
});

test("no id is in a page twice", () => {
  for (const ids of [
    inPage,
    idsIn(source("now.html")),
    idsIn(source("reply.html")),
  ]) {
    assert.deepEqual(
      ids.filter((id, at) => ids.indexOf(id) !== at),
      [],
    );
  }
});
