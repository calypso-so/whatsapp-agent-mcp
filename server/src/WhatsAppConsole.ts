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

/**
 * Where a person scans the QR code that pairs this workspace's phone. The
 * link names the workspace and is not a key: the page asks for sign-in.
 */
export function pairingUrl(
  workspaceId: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return `${consoleUrl(env)}/pair?team=${encodeURIComponent(workspaceId)}`;
}

/** Where a person connects a line, finishes a sign-up or resumes new conversations. */
export function channelsUrl(env: NodeJS.ProcessEnv = process.env): string {
  return `${consoleUrl(env)}/channels`;
}

/** Where a person sees the workspace's plan and chooses a paid one. */
export function billingUrl(env: NodeJS.ProcessEnv = process.env): string {
  return `${consoleUrl(env)}/project/billing/whatsapp`;
}
