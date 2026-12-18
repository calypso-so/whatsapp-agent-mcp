/**
 * Which hosts draw the pairing card.
 *
 * The endpoint keeps nothing between requests, so a tool call does not know
 * what its host can draw. What it does know is the name the host's client
 * registered with. A host is listed here once it has been seen drawing the
 * card in production; any other is taken not to, so a host without cards is
 * never told to look at one.
 */
const SEEN_DRAWING_THE_CARD: ReadonlySet<string> = new Set(["chatgpt"]);

export function drawsTheCard(clientName: string | undefined): boolean {
  return SEEN_DRAWING_THE_CARD.has((clientName ?? "").trim().toLowerCase());
}

/** The env name that lists the hosts told to use the setup card's button. */
export const SETUP_CARD_HOSTS_ENV = "WHATSAPP_SETUP_CARD_HOSTS";

/**
 * Whether a host draws the card beside the connection check, where the card
 * opens on the welcome.
 *
 * A host draws a card for a tool only once its own copy of the tool list
 * says the tool has one, and a host may keep an older list for a day or
 * more after this server changes. Until it has the new list it draws
 * nothing beside the check, and words that say "tap the button in the card"
 * would point at nothing. So a host is named in the env, comma separated,
 * only after it has been seen drawing the welcome; unset, no host is told
 * to use the button, and every caller gets the words that need no card.
 */
export function drawsTheSetupCard(
  clientName: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return named(env[SETUP_CARD_HOSTS_ENV], clientName);
}

/** The env name that lists the hosts told to lean on the "right now" card. */
export const NOW_CARD_HOSTS_ENV = "WHATSAPP_NOW_CARD_HOSTS";

/**
 * Whether a host draws the card beside the overview. The same caution as
 * for the setup card: a host is named only after it has been seen drawing
 * it, and until then every caller gets the words that need no card.
 */
export function drawsTheNowCard(
  clientName: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return named(env[NOW_CARD_HOSTS_ENV], clientName);
}

/** The env name that lists the hosts where a reply is confirmed in the card. */
export const REPLY_HOSTS_ENV = "WHATSAPP_REPLY_HOSTS";

/**
 * Whether a host draws the reply card, so the person can press Send there.
 * The same caution as for the other cards, and here it decides more than
 * words: a host that is not named is never told a draft is on screen.
 */
export function drawsTheReplyCard(
  clientName: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return named(env[REPLY_HOSTS_ENV], clientName);
}

/** A host's name is on a comma-separated list. */
function named(
  list: string | undefined,
  clientName: string | undefined,
): boolean {
  const name = (clientName ?? "").trim().toLowerCase();
  if (!name) return false;
  return (list ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .includes(name);
}
