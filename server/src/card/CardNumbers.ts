/**
 * Numbers as the card says them: in the viewer's own language.
 *
 * Compiled into the page; tested in Node, which has the same `Intl`.
 */
export class CardNumbers {
  private readonly counts: Intl.NumberFormat;
  private readonly prices: Intl.NumberFormat;

  constructor(locale: string | undefined) {
    const tag = CardNumbers.usable(locale);
    // Always grouped: Spanish would otherwise write 1500 beside 12.500.
    // "always" is newer than this build's type library knows.
    const grouped = { useGrouping: "always", maximumFractionDigits: 0 };
    this.counts = new Intl.NumberFormat(
      tag,
      grouped as unknown as Intl.NumberFormatOptions,
    );
    this.prices = new Intl.NumberFormat(tag, {
      style: "currency",
      currency: "USD",
      currencyDisplay: "narrowSymbol",
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
    });
  }

  /** "1,500", "1.500". */
  count(value: number): string {
    return this.counts.format(value);
  }

  /** "$39", "$9.99": a price in US dollars, with cents only when it has them. */
  usd(value: number): string {
    return Number.isInteger(value)
      ? this.prices.format(value)
      : this.prices.format(Math.round(value * 100) / 100);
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
