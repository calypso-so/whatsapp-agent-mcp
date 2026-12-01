import type { ServerResponse } from "node:http";

/**
 * Glama's proof that an endpoint is ours.
 *
 * Glama hands the publisher a claim token and asks for it back as a small JSON
 * document under the endpoint's own address: `<endpoint>/.well-known/glama.json`.
 * It has to be public: no sign-in and no redirect, because Glama fetches it
 * with nothing but the URL. The token is not a secret. It stays published for
 * as long as the listing should stay verified.
 */
export class GlamaClaim {
  static readonly SCHEMA = "https://glama.ai/mcp/schemas/connector.json";

  constructor(
    private readonly endpointPath: string,
    private readonly token: string,
  ) {}

  /** The claim named by `<PREFIX>_GLAMA_CLAIM`, or none: an unset claim publishes nothing. */
  static fromEnv(
    env: NodeJS.ProcessEnv,
    product: { readonly prefix: string },
    endpointPath: string,
  ): GlamaClaim | undefined {
    const token = env[`${product.prefix}_GLAMA_CLAIM`]?.trim();
    return token ? new GlamaClaim(endpointPath, token) : undefined;
  }

  /** Where Glama looks for the document. */
  get path(): string {
    return `${this.endpointPath}/.well-known/glama.json`;
  }

  get document(): { readonly $schema: string; readonly claim: string } {
    return { $schema: GlamaClaim.SCHEMA, claim: this.token };
  }

  /** Answer a request for the document: it can be read and nothing else. */
  answer(method: string | undefined, res: ServerResponse): void {
    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(method === "HEAD" ? undefined : JSON.stringify(this.document));
  }
}
