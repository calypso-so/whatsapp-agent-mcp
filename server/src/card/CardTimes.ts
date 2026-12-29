/**
 * Times as the card says them: in the viewer's own language and time zone.
 *
 * Only the page knows either. The server knows neither, so it hands over the
 * moment and the card says "12 minutes ago" or "today, 7:19 PM" by itself.
 * Compiled into the page; tested in Node, which has the same `Intl`.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** A day this near is taken for the right year without being told it. */
const UNMISTAKABLE_WITHIN_DAYS = 300;

export class CardTimes {
  private readonly locale: string | undefined;

  constructor(
    locale: string | undefined,
    /** The viewer's own when left out; named in tests. */
    private readonly timeZone?: string,
  ) {
    this.locale = CardTimes.usable(locale);
  }

  /** "12 minutes ago", "5 hours ago", "yesterday", "3 days ago". Never less than a minute. */
  ago(atMs: number, nowMs: number): string {
    const past = Math.max(0, nowMs - atMs);
    const said = new Intl.RelativeTimeFormat(this.locale, { numeric: "auto" });
    if (past < HOUR_MS) {
      return said.format(-Math.max(1, Math.floor(past / MINUTE_MS)), "minute");
    }
    if (past < DAY_MS) return said.format(-Math.floor(past / HOUR_MS), "hour");
    return said.format(-Math.floor(past / DAY_MS), "day");
  }

  /** "today, 7:19 PM", "yesterday, 7:19 PM", "Dec 3, 7:19 PM", and the year when it is another. */
  when(atMs: number, nowMs: number): string {
    const zone = this.timeZone ? { timeZone: this.timeZone } : {};
    const time = new Intl.DateTimeFormat(this.locale, {
      ...zone,
      hour: "numeric",
      minute: "2-digit",
    }).format(atMs);
    const daysBack = Math.round((this.day(nowMs) - this.day(atMs)) / DAY_MS);
    if (daysBack === 0 || daysBack === 1) {
      const day = new Intl.RelativeTimeFormat(this.locale, {
        numeric: "auto",
      }).format(-daysBack, "day");
      return `${day}, ${time}`;
    }
    const sameYear = this.year(atMs) === this.year(nowMs);
    const date = new Intl.DateTimeFormat(this.locale, {
      ...zone,
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "numeric" }),
    }).format(atMs);
    return `${date}, ${time}`;
  }

  /**
   * "Jan 29": a day, without its hour. The year is said only for a day far
   * enough off to be mistaken for the same one of another year.
   */
  date(atMs: number, nowMs: number): string {
    const sameYear =
      this.year(atMs) === this.year(nowMs) ||
      Math.abs(atMs - nowMs) < UNMISTAKABLE_WITHIN_DAYS * DAY_MS;
    return new Intl.DateTimeFormat(this.locale, {
      ...(this.timeZone ? { timeZone: this.timeZone } : {}),
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "numeric" }),
    }).format(atMs);
  }

  /** "Thursday" for a day within the coming week; null for any other. */
  weekday(atMs: number, nowMs: number): string | null {
    const daysAhead = Math.round((this.day(atMs) - this.day(nowMs)) / DAY_MS);
    if (daysAhead < 0 || daysAhead > 6) return null;
    return new Intl.DateTimeFormat(this.locale, {
      ...(this.timeZone ? { timeZone: this.timeZone } : {}),
      weekday: "long",
    }).format(atMs);
  }

  /** The start of the day a moment falls on in the viewer's zone, as if that zone were UTC. */
  private day(ms: number): number {
    const parts = new Intl.DateTimeFormat("en-CA", {
      ...(this.timeZone ? { timeZone: this.timeZone } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(ms);
    const part = (type: string) =>
      Number(parts.find((found) => found.type === type)?.value);
    return Date.UTC(part("year"), part("month") - 1, part("day"));
  }

  private year(ms: number): number {
    return new Date(this.day(ms)).getUTCFullYear();
  }

  /** A host's locale as `Intl` takes it (`es_MX` is `es-MX`); none when it is not one. */
  private static usable(locale: string | undefined): string | undefined {
    const tag = (locale ?? "").trim().replace(/_/g, "-");
    if (!tag) return undefined;
    try {
      return Intl.getCanonicalLocales(tag)[0];
    } catch {
      return undefined;
    }
  }
}
