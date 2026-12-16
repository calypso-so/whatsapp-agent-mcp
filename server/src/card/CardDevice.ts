/**
 * Which side of a scan the card is on.
 *
 * The code is scanned with the phone that has WhatsApp. On a computer that
 * phone is free to scan the screen; on the phone itself the code cannot be
 * scanned at all. A tablet is a second screen like a computer.
 *
 * Pure: what the page can tell of its device in, one answer out. The same
 * rule the console's pairing page follows.
 */

/** A touch screen whose shorter side is under this is a phone. */
export const PHONE_MAX_SCREEN_PX = 600;

/** What the page can tell of its device. */
export type DeviceSigns = {
  /** Where the host says it runs: `web`, `desktop` or `mobile`. */
  readonly platform?: string;
  /** The main pointer is a finger. */
  readonly touch?: boolean;
  /** The shorter side of the device's screen, in CSS pixels. */
  readonly screen?: number;
};

export function onAPhone(signs: DeviceSigns): boolean {
  const screen = Number(signs.screen);
  // The screen says it best: a phone's browser calls itself `web`, and a
  // tablet's app calls itself `mobile`.
  if (screen > 0) return signs.touch === true && screen < PHONE_MAX_SCREEN_PX;
  return signs.platform === "mobile";
}
