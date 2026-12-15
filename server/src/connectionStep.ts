/**
 * What to tell a person about their WhatsApp line, one state at a time.
 *
 * A state's name tells a person nothing. Each state that needs something
 * from them gets the one next step instead; a connected line needs none.
 */

/** The facts the wording is made of, as the API reported them. */
export type ConnectionMoment = {
  readonly state: unknown;
  readonly last_disconnected_at?: unknown;
  readonly as_of?: unknown;
};

export type ConnectionLinks = {
  /** Where the QR code is scanned. Absent when a scan is not the fix. */
  readonly pairing?: string;
  /** The console page where a line is connected, finished or resumed. */
  readonly channels: string;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "3 December 2026 at 09:12 UTC", or nothing when the API gave no time. */
export function utcMoment(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return undefined;
  const two = (part: number) => String(part).padStart(2, "0");
  return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()} at ${two(at.getUTCHours())}:${two(at.getUTCMinutes())} UTC`;
}

/**
 * Said to the calling agent, never to the person: which tool connects the
 * line. `next_step` is read out as written, so this travels in a field of
 * its own. Waiting does not connect a line, and checking again starts
 * nothing; only the connect tool does, with the person there to scan.
 */
export const TO_CONNECT =
  "To connect or reconnect this line, call whatsapp-connect-line when the user is present and wants to connect: it returns the code to scan. Calling whatsapp-connection-status again does not start or retry a connection.";

/**
 * Said to the calling agent, never to the person, where the setup card is
 * drawn and offers to connect: the card's own button starts the pairing.
 */
export const TO_CONNECT_BY_CARD =
  "The card shown with this answer has a Connect WhatsApp button that starts the pairing and shows the code by itself. Do not call whatsapp-connect-line as well, unless the user asks you in words to show the code.";

/** The one thing to do, where the card is drawn and offers to connect. */
const TAP_TO_CONNECT =
  "Tap Connect WhatsApp in the card when your phone is in your hand.";

/**
 * `cardOffers` is true where the setup card is drawn with this answer and
 * its button can start a pairing: the words then point at the button.
 */
export function connectionNextStep(
  connection: ConnectionMoment,
  links: ConnectionLinks,
  cardOffers = false,
): string | undefined {
  const { pairing, channels } = links;
  // The state is what the line last reported, not a live probe, so the
  // states that pass by themselves say when that was.
  const reportedAt = utcMoment(connection.as_of);
  const reported = reportedAt ? `, as last reported on ${reportedAt}` : "";
  switch (connection.state) {
    case "paused":
      return `The line is connected, and new conversations are paused. Resume them at ${channels}.`;
    case "reconnecting":
      return `The line is reconnecting by itself${reported}. There is nothing to do: check again in a minute.`;
    case "disconnected": {
      const droppedAt = utcMoment(connection.last_disconnected_at);
      const dropped = droppedAt
        ? `The line dropped on ${droppedAt}.`
        : `The line dropped${reported}.`;
      if (pairing && cardOffers) return `${dropped} ${TAP_TO_CONNECT}`;
      return pairing
        ? `${dropped} It stays disconnected until a code is scanned. Ask me to connect it and I will show the code to scan here, or open the link and scan it there with the phone that has this WhatsApp.`
        : `${dropped} Reconnect it at ${channels}.`;
    }
    case "connecting":
      if (pairing && cardOffers) return TAP_TO_CONNECT;
      return pairing
        ? `A code is waiting to be scanned${reported}. Ask me to connect WhatsApp and I will show it here, or open the link and scan it there with the phone that has this WhatsApp.`
        : `A code is waiting to be scanned${reported}. Scan it at ${channels}.`;
    case "setup_pending":
      return `The WhatsApp Business sign-up was started and not finished. Finish it at ${channels}.`;
    case "not_connected":
      if (pairing && cardOffers) return TAP_TO_CONNECT;
      return pairing
        ? "No WhatsApp line is connected to this workspace yet, and none will be until a code is scanned. Ask me to connect it and I will show the code to scan here, or open the link and scan it there with the phone that has the WhatsApp to connect."
        : `No WhatsApp line is connected to this workspace yet. Connect one at ${channels}.`;
    default:
      // Connected, or a state this server does not know: nothing to add.
      return undefined;
  }
}
