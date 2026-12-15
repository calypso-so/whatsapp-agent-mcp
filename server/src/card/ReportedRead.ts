import type { Showing } from "./PairingCardController.js";

/** One call to the watch tool, with the inputs given. */
type Call = (args: Record<string, unknown>) => Promise<unknown>;

/**
 * The card's read of the line, with what the card says about itself sent
 * along: how long it was out of view, and the device it is on.
 *
 * A host may hold an older list of the watch tool's inputs and refuse the
 * ones it does not know. The report is only a note for the server's log, so
 * it must never cost the person their code: a read that fails with the
 * report is made again without it, and when that one goes through, the
 * report is left out for the rest of this card's life. When both fail, the
 * report was not the reason, and it is sent again next time.
 */
export class ReportedRead {
  private carried = true;

  constructor(private readonly call: Call) {}

  async read(was: Showing, report: Record<string, unknown>): Promise<unknown> {
    if (!this.carried) return this.call({ was });
    try {
      const result = await this.call({ was, ...report });
      if (!failed(result)) return result;
    } catch {
      // Told apart from a failing server by the read that follows.
    }
    const plain = await this.call({ was });
    if (!failed(plain)) this.carried = false;
    return plain;
  }
}

function failed(result: unknown): boolean {
  return (
    !!result &&
    typeof result === "object" &&
    (result as { isError?: unknown }).isError === true
  );
}
