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

/**
 * The same code as one `<svg>` document, for the pairing card: sharp at any
 * size, and drawn here so the card needs no drawing code of its own.
 */
export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, {
    type: "svg",
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#000000", light: "#ffffff" },
  });
}
