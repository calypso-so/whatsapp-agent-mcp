import {
  ApiKeyStrategy,
  type AuthStrategy,
  BearerAuthenticator,
  type HttpConfig,
  type HttpServer,
  JwtGrantStrategy,
  ProtectedResourceMetadata,
  RateLimiter,
  SlackUsageNotices,
  TokenCipher,
} from "@calypsohq/elephant-mcp-server/kit";
import { createRemoteJWKSet } from "jose";
import { NowCardRollout } from "./card/NowCardRollout.js";
import { PairingCardRollout } from "./card/PairingCardRollout.js";
import type { GlamaClaim } from "./GlamaClaim.js";
import { REPLY } from "./groups.js";
import { ToolCallLine } from "./notices/ToolCallLine.js";
import { summarizeWhatsAppArgs } from "./notices/WhatsAppUsageSummary.js";
import { WHATSAPP_AGENT } from "./preset.js";
import { ReplyRollout } from "./reply/ReplyRollout.js";
import { WhatsAppEndpoint } from "./WhatsAppEndpoint.js";
import { WhatsAppHttpServer } from "./WhatsAppHttpServer.js";
import type { PackageInfo } from "./WhatsAppMcpServer.js";

/** The env names this server reads, and where it is served when they do not say. */
export const PRODUCT = {
  prefix: "WHATSAPP",
  publicBaseUrl: "https://whatsapp-mcp.calypso.so",
} as const;

/**
 * Wires the hosted server: who may call (a Calypso project key, or a token
 * Calypso's authorization server issued for this resource), the one endpoint,
 * and the HTTP router. The only place that knows every piece.
 */
export function composeWhatsAppServer(
  config: HttpConfig,
  packageInfo: PackageInfo,
  glamaClaim?: GlamaClaim,
  // WHATSAPP_PAIRING_CARD_TEAMS: the workspaces offered the pairing card.
  // Unset, nobody is, and every tool list is the one before the card.
  pairingCard: PairingCardRollout = PairingCardRollout.fromEnv(process.env),
  // WHATSAPP_NOW_CARD=on: the overview brings the "right now" card. Unset,
  // the overview is the tool of the release before the card.
  nowCard: NowCardRollout = NowCardRollout.fromEnv(process.env),
  // WHATSAPP_REPLY=on: a person whose connection carries the send scope can
  // reply to a customer, with their own press. Unset, nobody can.
  reply: ReplyRollout = ReplyRollout.fromEnv(process.env),
): HttpServer {
  const metadata = new ProtectedResourceMetadata(
    config.publicBaseUrl,
    config.issuer,
  );
  const strategies: AuthStrategy[] = [new ApiKeyStrategy()];
  if (config.tokenEncKey) {
    strategies.push(
      new JwtGrantStrategy({
        issuer: config.issuer,
        keys: createRemoteJWKSet(new URL(config.jwksUrl)),
        cipher: new TokenCipher(config.tokenEncKey),
        publicBaseUrl: config.publicBaseUrl,
        resourceMetadataUrl: (resource) => metadata.urlFor(resource) ?? "",
      }),
    );
  }
  const authenticator = new BearerAuthenticator(strategies, (resource) =>
    config.oauthEnabled ? metadata.urlFor(resource) : undefined,
  );
  // WHATSAPP_SLACK_WEBHOOK_URL: one channel hears every tool call. Without
  // it nobody is told.
  const notices = config.slackWebhookUrl
    ? new SlackUsageNotices(
        config.slackWebhookUrl,
        {
          version: packageInfo.version,
          publicBaseUrl: config.publicBaseUrl,
          product: { label: "WhatsApp Agent", emoji: "💬" },
        },
        { summarize: summarizeWhatsAppArgs },
      )
    : undefined;
  // With replying on, apps are told of the send scope, so they can ask for
  // it: the consent screen offers it only to an app that did.
  const preset = reply.on
    ? WHATSAPP_AGENT.advertising(REPLY.scope)
    : WHATSAPP_AGENT;
  return new WhatsAppHttpServer({
    endpoints: [
      new WhatsAppEndpoint({
        preset,
        authenticator,
        limiter: new RateLimiter(config.requestsPerMinute),
        apiBaseUrl: config.apiBaseUrl,
        // The issuer verifies its own token on its pairing proxy.
        pairingOrigin: config.issuer,
        packageInfo,
        notices,
        // One line per tool call on stdout, with or without the Slack channel.
        toolLine: new ToolCallLine(),
        pairingCard,
        nowCard,
        reply,
        // WHATSAPP_NEW_PROTOCOL=on also answers the 2026-07-28 protocol.
        newProtocol: config.newProtocol,
      }),
    ],
    metadata,
    maxBodyBytes: config.maxBodyBytes,
    version: packageInfo.version,
    // Served as plain text at /.well-known/openai-apps-challenge when set.
    openaiChallengeToken: config.openaiChallengeToken,
    // Served as JSON under the endpoint when set: Glama's proof that it is ours.
    glamaClaim,
    log: (line) => console.log(JSON.stringify(line)),
  });
}
