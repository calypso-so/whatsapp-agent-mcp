import assert from "node:assert/strict";
import { test } from "node:test";
import jsQR from "jsqr";
import { qrDesign, qrSvg } from "../dist/pairing/QrImage.js";

// The card's code is drawn with soft-cornered modules, rounded corner markers
// and a centre cleared for the WhatsApp mark. A code that looks right and does not scan
// pairs nobody, so the drawn shape is read back here with a QR reader.

/** A text of the length and alphabet WhatsApp sends: a ref and three keys. */
function pairingText(seed) {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let state = seed;
  const part = (length) => {
    let out = "";
    for (let i = 0; i < length; i += 1) {
      state = (state * 1103515245 + 12345) % 2147483648;
      out += alphabet[state % alphabet.length];
    }
    return out;
  };
  return `2@${part(92)},${part(43)}=,${part(43)}=,${part(43)}=`;
}

const inRounded = (x, y, left, top, side, radius) => {
  if (x < left || y < top || x > left + side || y > top + side) return false;
  const cx = Math.min(Math.max(x, left + radius), left + side - radius);
  const cy = Math.min(Math.max(y, top + radius), top + side - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
};

/** The design as pixels, drawn the way `qrSvg` draws it. */
function raster(design, pixelsPerModule) {
  const margin = 2;
  const { size, tile } = design;
  const side = (size + margin * 2) * pixelsPerModule;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  const eyes = [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ];
  const ink = (x, y) => {
    // In modules, from the code's own corner.
    const mx = x / pixelsPerModule - margin;
    const my = y / pixelsPerModule - margin;
    for (const [top, left] of eyes) {
      if (mx >= left && mx < left + 7 && my >= top && my < top + 7) {
        const ring =
          inRounded(mx, my, left, top, 7, 2.4) &&
          !inRounded(mx, my, left + 1, top + 1, 5, 1.4);
        return ring || inRounded(mx, my, left + 2, top + 2, 3, 1);
      }
    }
    // The green tile reads as light to a camera; so does the white mark.
    if (
      mx >= tile.at &&
      mx < tile.at + tile.size &&
      my >= tile.at &&
      my < tile.at + tile.size
    ) {
      return false;
    }
    const column = Math.floor(mx);
    const row = Math.floor(my);
    if (row < 0 || column < 0 || row >= size || column >= size) return false;
    if (!design.dark(row, column)) return false;
    return inRounded(mx, my, column + 0.03, row + 0.03, 0.94, 0.25);
  };
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      if (!ink(x + 0.5, y + 0.5)) continue;
      const at = (y * side + x) * 4;
      pixels[at] = pixels[at + 1] = pixels[at + 2] = 11;
    }
  }
  return { pixels, side };
}

test("the drawn code reads back as the text it was made from, at card size and smaller", () => {
  for (const seed of [1, 5, 7, 13, 42, 777, 2026, 99991]) {
    const text = pairingText(seed);
    const design = qrDesign(text);
    // From a sharp screen down to a small one.
    for (const pixelsPerModule of [6, 5, 4, 3, 2]) {
      const { pixels, side } = raster(design, pixelsPerModule);
      const read = jsQR(pixels, side, side);
      assert.equal(
        read?.data,
        text,
        `seed ${seed}, ${pixelsPerModule} px a module, ${design.size} modules`,
      );
    }
  }
});

test("the centre is cleared for the tile, and only the centre", () => {
  const design = qrDesign(pairingText(3));
  const { size, tile } = design;
  assert.equal(size % 2, 1);
  assert.equal(tile.size % 2, 1);
  // The tile sits in the middle, on whole modules, with a module of air.
  assert.equal(tile.at * 2 + tile.size, size);
  for (let at = tile.at - 1; at < tile.at + tile.size + 1; at += 1) {
    assert.equal(design.dark(at, tile.at - 1), false);
    assert.equal(design.dark(tile.at - 1, at), false);
  }
  // No more than a few modules in a hundred are given up.
  const cleared = (tile.size + 2) ** 2 / size ** 2;
  assert.ok(cleared < 0.06, `${(cleared * 100).toFixed(1)}% cleared`);
});

test("the drawing is one svg that carries the modules, three markers and the mark, and never the text", async () => {
  const text = pairingText(11);
  const svg = await qrSvg(text);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox=/);
  assert.equal(svg.match(/rx="1\.9"/g).length, 3);
  assert.match(svg, /fill="#25d366"/);
  assert.equal(svg.includes(text), false);
  assert.equal(svg.includes("<script"), false);
  // A code of this length stays a small picture.
  assert.ok(svg.length < 60_000, `${svg.length} characters`);
});
