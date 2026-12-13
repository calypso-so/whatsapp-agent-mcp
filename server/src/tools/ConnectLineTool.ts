import { McpTool } from "@calypsohq/elephant-mcp-server/kit";
import { PairingRefused } from "../api/WhatsAppPairing.js";
import { CONNECT } from "../groups.js";
import { stateName, type ToolOutcome } from "../notices/PairingOutcome.js";
import { NextCode } from "../pairing/NextCode.js";
import {
  attemptOf,
  codeExpiresAt,
  decide,
  isConnected,
  MAX_CODES,
  nextStep,
  type PairingLinks,
  type PairingMoment,
  retryHint,
  secondsToSay,
  TO_SHOW,
} from "../pairing/PairingStep.js";
import { qrImage } from "../pairing/QrImage.js";
import { billingUrl, channelsUrl, pairingUrl } from "../WhatsAppConsole.js";
import type { WhatsAppContext } from "./WhatsAppTool.js";

/**
 * `whatsapp-connect-line`: pair the person's own WhatsApp phone from the chat.
 *
 * The one tool that is not read-only. It asks the console to start (or
 * resume) the pairing on the person's behalf and answers with the code as a
 * picture, the seconds it is good for, and the link to the page that shows
 * the same code. The code's own text comes too (`qr_code`), for the agent
 * whose host does not show a tool's picture: it draws the code itself.
 * Called again it returns the current code or a fresh one, until the line is
 * connected, and then says so. It has no inputs: nothing a person could be
 * asked to type into a chat (a code, a number) exists here.
 */
export class ConnectLineTool extends McpTool<WhatsAppContext> {
  readonly name = "whatsapp-connect-line";
  readonly title = "Connect WhatsApp";
  readonly description = [
    "Pairs the user's own WhatsApp phone to the workspace from the chat. Starts the pairing (or picks up the one running) and returns the QR code as an image and as `qr_code`, the text the image encodes, with `qr_valid_for_seconds`, the `pairing_link` to the page that shows the same code, and `next_step`, the words to say.",
    "",
    "Use it when the user asks to connect, pair or reconnect their WhatsApp, or when whatsapp-connection-status says a scan is the fix (`can_pair_by_qr`). Show the image and say `next_step` as written; never describe the code and never ask the user to type, paste or read a code, a password or a phone number.",
    "When the image is not shown to the user, draw `qr_code` as a QR code and show that. Never write `qr_code` out as text and never send it anywhere else: it is only for drawing, and it stops working at `qr_expires_at`.",
    "Call it again when the user says they scanned, says the code faded, or asks for a new code: it answers `connected` once the phone is linked, or a current or fresh code with new seconds. Stop offering codes when it says so (`next_step` sends the user to the link).",
    "When the workspace uses the WhatsApp Business connection there is no code; the answer says where that connection is managed.",
  ].join("\n");
  readonly inputSchema = {};
  readonly group = CONNECT;
  readonly annotations = {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  protected readonly failure = "Could not start the pairing.";

  protected async run(args: Record<string, never>, context: WhatsAppContext) {
    // What this call found, for the operator channel: one note at each place
    // the call can end. The answer to the person is not touched by it.
    const note = (outcome: ToolOutcome) =>
      context.outcomes?.record(args, outcome);
    const connection = await this.connection(context);
    const links = ConnectLineTool.links(
      connection.workspaceId,
      context.clientName,
    );
    if (connection.connected) {
      note({ kind: "already_connected" });
      return this.answer({ kind: "already_connected" }, links);
    }
    if (!connection.canPairByQr) {
      note({ kind: "use_channels" });
      return this.answer({ kind: "use_channels" }, links);
    }
    if (!context.pairing) {
      note({ kind: "no_token" });
      return this.answer({ kind: "no_token" }, links);
    }

    // The line's state before this call acted; unknown until the runtime says.
    let lineBefore: string | undefined;
    try {
      const pairing = context.pairing;
      let before = await pairing.status();
      lineBefore = stateName(before.status, "not started");
      let action = decide(before, Date.now());
      if (action.kind === "wait") {
        // The code out has seconds left and the runtime is about to replace
        // it: the next one is shown instead, at the start of its life.
        before = await new NextCode(() => pairing.status()).after(before);
        action = decide(before, Date.now());
        // Still the same code: ask the runtime once, as for any other line.
        if (action.kind === "wait") action = { kind: "pair" };
      }
      if (action.kind === "connected") {
        note({ kind: "connected", lineBefore });
        return this.answer({ kind: "connected" }, links);
      }

      const status =
        action.kind === "reuse"
          ? before
          : await pairing.pair(action.kind === "fresh");
      if (isConnected(status)) {
        note({ kind: "connected", lineBefore });
        return this.answer({ kind: "connected" }, links);
      }

      const qr = typeof status.qr === "string" ? status.qr.trim() : "";
      if (!qr) {
        note({ kind: "connecting", lineBefore });
        return this.answer({ kind: "connecting" }, links);
      }

      const attempt = attemptOf(status);
      if (attempt > MAX_CODES) {
        note({ kind: "too_many", attempt, lineBefore });
        return this.answer({ kind: "too_many" }, links, attempt);
      }

      const seconds = secondsToSay(
        action.kind === "reuse" ? action.expiresAtMs : codeExpiresAt(status),
        Date.now(),
      );
      const moment: PairingMoment =
        action.kind === "fresh"
          ? { kind: "restarted", seconds }
          : attempt > 1
            ? { kind: "renewed", seconds }
            : { kind: "first", seconds };
      note({
        kind: "code",
        attempt,
        seconds,
        code: action.kind === "reuse" ? "reused" : moment.kind,
        lineBefore,
      });
      await context.log.event("info", "Pairing code shown.", {
        tool: this.name,
        attempt,
        seconds,
      });
      return {
        json: {
          state: "pairing",
          attempt,
          qr_valid_for_seconds: seconds,
          qr_expires_at: new Date(
            action.kind === "reuse"
              ? action.expiresAtMs
              : codeExpiresAt(status) || Date.now() + seconds * 1000,
          ).toISOString(),
          // The same text the picture encodes, for an agent that draws it.
          qr_code: qr,
          to_show: TO_SHOW,
          pairing_link: links.pairing,
          next_step: nextStep(moment, links),
        },
        image: { data: await qrImage(qr), mimeType: "image/png" as const },
      };
    } catch (error) {
      if (error instanceof PairingRefused) {
        note({
          kind: "refused",
          reason: error.kind,
          httpStatus: error.httpStatus,
          lineBefore,
        });
        await context.log.event("info", "Pairing refused by the console.", {
          tool: this.name,
          reason: error.kind,
        });
        return this.answer({ kind: "refused", reason: error.kind }, links);
      }
      throw error;
    }
  }

  /** The console's own view of the line, which decides whether a code may be offered at all. */
  private async connection(context: WhatsAppContext) {
    const answer = await context.reads.connection();
    const read = (answer && typeof answer === "object" ? answer : {}) as Record<
      string,
      unknown
    >;
    return {
      connected: read.connected === true,
      canPairByQr: read.can_pair_by_qr === true,
      workspaceId:
        typeof read.workspace_id === "string" ? read.workspace_id : "",
    };
  }

  private answer(moment: PairingMoment, links: PairingLinks, attempt?: number) {
    const state =
      moment.kind === "connected" || moment.kind === "already_connected"
        ? "connected"
        : moment.kind === "connecting"
          ? "connecting"
          : moment.kind === "too_many"
            ? "pairing"
            : "not_paired";
    const retry = retryHint(moment);
    return {
      json: {
        state,
        ...(attempt ? { attempt } : {}),
        ...(moment.kind === "refused" ? { reason: moment.reason } : {}),
        ...(state !== "connected" ? { pairing_link: links.pairing } : {}),
        next_step: nextStep(moment, links),
        ...(retry ? { to_retry: retry } : {}),
      },
    };
  }

  private static links(workspaceId: string, clientName?: string): PairingLinks {
    const pairing = pairingUrl(workspaceId, process.env, clientName);
    return {
      pairing,
      channels: channelsUrl(),
      billing: billingUrl(),
      reconnect: pairing,
    };
  }
}
