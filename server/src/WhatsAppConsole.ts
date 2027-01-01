/**
 * The WhatsApp console: where a person does what a chat must not.
 *
 * Scanning a QR code, finishing a WhatsApp Business sign-up and resuming new
 * conversations all happen there, so every link this server hands a user
 * starts from here.
 */
export const WHATSAPP_CONSOLE_URL = "https://whatsapp.calypso.so";

/** The env name that points the links at another console, a staging one. */
export const CONSOLE_URL_ENV = "WHATSAPP_CONSOLE_URL";

/**
 * The console's address: the one above unless the env names another.
 *
 * A person opens these links and signs in on the page they land on, so
 * anything that is not an https address is refused, not repaired.
 */
export function consoleUrl(env: NodeJS.ProcessEnv = process.env): string {
  const override = env[CONSOLE_URL_ENV]?.trim();
  if (!override) return WHATSAPP_CONSOLE_URL;
  let url: URL | undefined;
  try {
    url = new URL(override);
  } catch {
    url = undefined;
  }
  if (url?.protocol !== "https:") {
    throw new Error(`${CONSOLE_URL_ENV} must be an https URL.`);
  }
  return url.origin;
}

/** The longest assistant name the pairing page will show. */
const ASSISTANT_NAME_MAX = 24;

/**
 * The assistant a person is talking to, worded for the pairing page, from
 * the name its OAuth client registered with ("ChatGPT", "Claude Code
 * (whatsapp-agent)").
 *
 * The page shows it as words ("Go back to ChatGPT") and takes a short name
 * only: letters, digits, spaces and hyphens. A trailing note in brackets is
 * dropped; anything else the page would refuse is not sent at all.
 */
export function assistantName(clientName?: string): string | undefined {
  const name = (clientName ?? "")
    .replace(/\s*\([^()]*\)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!name || name.length > ASSISTANT_NAME_MAX) return undefined;
  return /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u.test(name) ? name : undefined;
}

/**
 * Where a person scans the QR code that pairs this workspace's phone. The
 * link names the workspace and is not a key: the page asks for sign-in.
 *
 * It also names the assistant the person came from (`from`), when there is
 * one to name, so the page can send them back to it by name once the phone
 * is paired.
 */
export function pairingUrl(
  workspaceId: string,
  env: NodeJS.ProcessEnv = process.env,
  clientName?: string,
): string {
  const url = `${consoleUrl(env)}/pair?team=${encodeURIComponent(workspaceId)}`;
  const from = assistantName(clientName);
  return from ? `${url}&from=${encodeURIComponent(from)}` : url;
}

/** Where a person connects a line, finishes a sign-up or resumes new conversations. */
export function channelsUrl(env: NodeJS.ProcessEnv = process.env): string {
  return `${consoleUrl(env)}/channels`;
}

/** The boards: where a person reads and answers the chats. */
export function boardsUrl(env: NodeJS.ProcessEnv = process.env): string {
  return `${consoleUrl(env)}/boards`;
}

/** Where a person sees the workspace's plan and chooses a paid one. */
export function billingUrl(env: NodeJS.ProcessEnv = process.env): string {
  return `${consoleUrl(env)}/project/billing/whatsapp`;
}

/**
 * Where a person changes the plan, opened on the plan chooser: the WhatsApp
 * plans page of the WhatsApp console, never another product's.
 *
 * `manage=plans` asks the page to open its chooser; naming a plan
 * (`offerId`) also marks that plan in it. The page opens the chooser for
 * the workspace's owner and chooses nothing by itself.
 */
export function plansUrl(
  env: NodeJS.ProcessEnv = process.env,
  offerId?: string,
): string {
  const url = `${billingUrl(env)}?manage=plans`;
  return offerId ? `${url}&offer=${encodeURIComponent(offerId)}` : url;
}
