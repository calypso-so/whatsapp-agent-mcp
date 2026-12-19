import {
  type GrantScopes,
  type McpTool,
  type ToolGroup,
  ToolPreset,
  type ToolPresetOptions,
} from "@calypsohq/elephant-mcp-server/kit";
import { CONNECT, READ } from "./groups.js";
import { AgentActivityTool } from "./tools/AgentActivityTool.js";
import { ConnectionStatusTool } from "./tools/ConnectionStatusTool.js";
import { ConnectLineTool } from "./tools/ConnectLineTool.js";
import { FindChatTool } from "./tools/FindChatTool.js";
import { ListBoardsTool } from "./tools/ListBoardsTool.js";
import { ListChatsTool } from "./tools/ListChatsTool.js";
import { ListConversationsTool } from "./tools/ListConversationsTool.js";
import { ListFollowUpsTool } from "./tools/ListFollowUpsTool.js";
import { OpenChatTool } from "./tools/OpenChatTool.js";
import { OverviewTool } from "./tools/OverviewTool.js";
import { ReadMessagesTool } from "./tools/ReadMessagesTool.js";
import type { WhatsAppContext } from "./tools/WhatsAppTool.js";

/** Any tool of this server: the ones that read, the one that pairs a phone, and the two of a reply. */
export type WhatsAppAgentTool = McpTool<WhatsAppContext>;

/** The promise of a connection that only reads. */
export const READ_ONLY_PROMISE =
  "It never messages your customers, and it never moves, assigns or closes a chat: it only reads. When the user asks to send, reply, move, assign or close, do not call any tool, not even to find the chat: say this connection cannot and that they do it on the boards at https://whatsapp.calypso.so.";

/**
 * The promise of a connection that may reply: it still sends nothing by
 * itself. Said in place of the read-only one, and only to a caller who is
 * offered the reply tools.
 */
export const REPLY_PROMISE =
  "It never sends a message by itself, and it never moves, assigns or closes a chat. It can prepare a reply to a customer who wrote in the last 24 hours: whatsapp-draft-reply shows the user the draft, and the reply leaves only if the user presses Send themselves. Moving, assigning and closing a chat are done on the boards at https://whatsapp.calypso.so.";

/**
 * The same promise for a caller whose app puts the draft to the person in
 * its own prompt: there the yes is an Accept, and the call ends with it.
 */
export const REPLY_PROMISE_ASKED =
  "It never sends a message by itself, and it never moves, assigns or closes a chat. It can prepare a reply to a customer who wrote in the last 24 hours: whatsapp-draft-reply puts the draft to the user in this app's own prompt, and the reply leaves only if the user accepts it there themselves. Moving, assigning and closing a chat are done on the boards at https://whatsapp.calypso.so.";

/**
 * What a caller who may reply is told: the same words, with the other
 * promise. `asks`: their app puts the draft to the person itself.
 */
export function instructionsWithReplies(
  instructions: string,
  asks = false,
): string {
  return instructions.replace(
    READ_ONLY_PROMISE,
    asks ? REPLY_PROMISE_ASKED : REPLY_PROMISE,
  );
}

/** Said to every caller. The promise comes before anything it can do. */
export const INSTRUCTIONS = [
  "WhatsApp Agent by Calypso reads this team's WhatsApp boards: the chats waiting for a reply, who owns each one, what the Calypso Agent handled, and the follow-ups that are due.",
  READ_ONLY_PROMISE,
  "Start with whatsapp-overview. Open a chat only when the user asks about one, and read its messages only when the question needs what was actually said.",
  "Call whatsapp-connection-status when the user asks whether WhatsApp is connected, or when the boards come back empty or stale.",
  "Quote waiting times, counts and owners exactly as returned; do not estimate them.",
  'For what a teammate did over a day or a week, use whatsapp-agent-activity (its by_member rows) and whatsapp-list-conversations, which include closed conversations; whatsapp-list-chats only shows what is open now. Per-teammate figures are by the conversation\'s current owner, and replies are counted per conversation, so say "in the conversations she owns", never "she sent".',
].join(" ");

/** Said to a caller who may pair a phone from the chat. */
export const CONNECT_INSTRUCTIONS =
  "The one thing it does for the user besides reading is pair their own WhatsApp phone: when they ask to connect WhatsApp, or whatsapp-connection-status says a scan is the fix, call whatsapp-connect-line, show the image it returns and say its next_step as written. Call it again when they say they scanned or the code faded, until it answers connected. Never ask for a code, a password or a phone number.";

/** Said to a caller whose connection predates pairing from the chat. */
export const RECONNECT_TO_CONNECT =
  "This connection cannot show the QR code that pairs a WhatsApp phone: it was made before that existed. When the user asks to connect their WhatsApp, give them the pairing link from whatsapp-connection-status and say that reconnecting WhatsApp Agent once will let the code show here.";

/**
 * What one caller is told: the reading promise for everyone, then what this
 * connection can do about pairing, or how to get it.
 */
export function composeInstructions(
  about: string,
  _groups: readonly ToolGroup[],
  grant: GrantScopes,
): string {
  return `${about} ${grant.allows(CONNECT) ? CONNECT_INSTRUCTIONS : RECONNECT_TO_CONNECT}`;
}

/**
 * WhatsApp Agent by Calypso: one endpoint, two scopes, ten tools that read
 * and one that pairs the person's own phone.
 *
 * The path names the product, as Elephant's does, because Calypso's
 * authorization server tells products apart by the path of the resource.
 */
export class WhatsAppAgentPreset extends ToolPreset<WhatsAppAgentTool> {
  constructor(
    private readonly options: ToolPresetOptions<WhatsAppAgentTool>,
    private readonly alsoAdvertised: readonly string[] = [],
  ) {
    super(options);
  }

  /**
   * Every scope a connection to this resource may carry: those of the
   * preset's own tools, and those of the tools a rollout adds per caller.
   * An app asks only for the scopes it is told about here, and the consent
   * screen offers an optional one only to an app that asked for it.
   */
  override scopes(): string[] {
    return [...new Set([...super.scopes(), ...this.alsoAdvertised])];
  }

  /** The same resource, telling apps of one more scope they may ask for. */
  advertising(scope: string): WhatsAppAgentPreset {
    return new WhatsAppAgentPreset(this.options, [
      ...this.alsoAdvertised,
      scope,
    ]);
  }
}

export const WHATSAPP_AGENT = new WhatsAppAgentPreset({
  id: "whatsapp-agent",
  path: "/whatsapp/mcp",
  serverName: "whatsapp-agent",
  displayName: "WhatsApp Agent by Calypso",
  scope: READ.scope,
  instructions: INSTRUCTIONS,
  documentationUrl: "https://www.calypso.so/whatsapp",
  composeInstructions,
  tools: [
    new OverviewTool(),
    new ConnectionStatusTool(),
    new ConnectLineTool(),
    new ListBoardsTool(),
    new ListChatsTool(),
    new FindChatTool(),
    new OpenChatTool(),
    new ReadMessagesTool(),
    new ListFollowUpsTool(),
    new AgentActivityTool(),
    new ListConversationsTool(),
  ],
});
