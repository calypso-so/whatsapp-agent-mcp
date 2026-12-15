import QRCode from "qrcode";

/**
 * The pairing code as a picture: the text WhatsApp expects, drawn as a plain
 * black-on-white PNG a phone camera reads at arm's length from a laptop
 * screen. Nothing is written about it anywhere: the text is the secret that
 * pairs a phone, so it lives in the result and nowhere else. The result
 * carries it twice: as this picture, and as `qr_code` for an agent whose
 * host does not show pictures and draws the code itself.
 */
export const QR_IMAGE_WIDTH_PX = 320;

export async function qrImage(text: string): Promise<Buffer> {
  return QRCode.toBuffer(text, {
    type: "png",
    width: QR_IMAGE_WIDTH_PX,
    margin: 4,
    errorCorrectionLevel: "M",
    color: { dark: "#000000", light: "#ffffff" },
  });
}

/** How far past the code's edge the white runs, in modules. */
const MARGIN = 2;
/** The side of a corner marker, in modules: the same in every QR code. */
const EYE = 7;
/** The share of the code's width the centre tile takes, before rounding to whole modules. */
const TILE_SHARE = 0.17;
/**
 * A module is drawn as a square with softened corners that nearly fills its
 * cell. Round dots look lighter and read worse: a QR reader lost them at
 * some sizes where it read these every time (`tests/qr-design.test.mjs`).
 */
const MODULE_SIDE = 0.94;
const MODULE_CORNER = 0.25;
const INK = "#0b0b0b";
const WHATSAPP_GREEN = "#25d366";

/**
 * The pairing card's code, apart from how it is drawn: which modules are
 * dark once the centre is cleared, and where the centre tile sits.
 *
 * The centre is cleared for a tile, so the code is made with error
 * correction to spare and the cleared patch is kept to a few modules in a
 * hundred. `tests/qr-design.test.mjs` reads the drawn code back.
 */
export type QrDesign = {
  /** Modules along one side. */
  readonly size: number;
  dark(row: number, column: number): boolean;
  /** The centre tile: its first module along either side, and its side. */
  readonly tile: { readonly at: number; readonly size: number };
};

export function qrDesign(text: string): QrDesign {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const { size, data } = modules;
  // A code's side is odd, so an odd tile sits on whole modules.
  let tile = Math.round(size * TILE_SHARE);
  if (tile % 2 === 0) tile += 1;
  // One module of air around the tile.
  const cleared = tile + 2;
  const from = (size - cleared) / 2;
  const to = from + cleared;
  const inCentre = (at: number) => at >= from && at < to;
  return {
    size,
    dark: (row, column) =>
      !(inCentre(row) && inCentre(column)) && data[row * size + column] === 1,
    tile: { at: (size - tile) / 2, size: tile },
  };
}

/** The corners that carry a marker: top left, top right, bottom left. */
function eyes(size: number): ReadonlyArray<readonly [number, number]> {
  return [
    [0, 0],
    [0, size - EYE],
    [size - EYE, 0],
  ];
}

/**
 * The same code as one `<svg>` document, for the pairing card: sharp at any
 * size, and drawn here so the card needs no drawing code of its own.
 *
 * Drawn as the card shows it: soft-cornered modules, rounded corner markers,
 * and the WhatsApp mark on a green tile in a centre cleared for it. Black on white
 * whatever the theme, as a phone camera wants it.
 */
export async function qrSvg(text: string): Promise<string> {
  const design = qrDesign(text);
  const { size, tile } = design;
  const side = size + MARGIN * 2;
  const corners = eyes(size);
  const inEye = (row: number, column: number) =>
    corners.some(
      ([top, left]) =>
        row >= top && row < top + EYE && column >= left && column < left + EYE,
    );
  // Each module is a small square whose outline is stroked with round
  // joins: the stroke rounds the corners and brings it to its full side.
  const core = MODULE_SIDE - MODULE_CORNER * 2;
  const inset = MARGIN + (1 - core) / 2;
  const edge = Number(core.toFixed(2));
  let dots = "";
  for (let row = 0; row < size; row += 1) {
    // After the first module of a row, each is placed by its distance from
    // the one before: a closed square leaves the pen where it started.
    let last = -1;
    for (let column = 0; column < size; column += 1) {
      if (!design.dark(row, column) || inEye(row, column)) continue;
      const move =
        last < 0
          ? `M${Number((inset + column).toFixed(2))} ${Number((inset + row).toFixed(2))}`
          : `m${column - last} 0`;
      dots += `${move}h${edge}v${edge}h-${edge}z`;
      last = column;
    }
  }
  const markers = corners
    .map(([top, left]) => {
      const x = MARGIN + left;
      const y = MARGIN + top;
      return (
        `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="1.9" fill="none" stroke="${INK}"/>` +
        `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="1" fill="${INK}"/>`
      );
    })
    .join("");
  const at = MARGIN + tile.at;
  // The mark is drawn on a 24-unit square and takes six tenths of the tile.
  const scale = (tile.size * 0.62) / 24;
  const markAt = at + (tile.size - 24 * scale) / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}">` +
    `<rect width="${side}" height="${side}" fill="#ffffff"/>` +
    `<path d="${dots}" fill="${INK}" stroke="${INK}" stroke-width="${MODULE_CORNER * 2}" stroke-linejoin="round"/>` +
    markers +
    `<rect x="${at}" y="${at}" width="${tile.size}" height="${tile.size}" rx="${tile.size * 0.3}" fill="${WHATSAPP_GREEN}"/>` +
    `<g transform="translate(${markAt} ${markAt}) scale(${scale})" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9l-5.05.9"/>` +
    `<path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/>` +
    "</g></svg>"
  );
}
