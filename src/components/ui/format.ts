/**
 * Number formatting for the kit. Numbers stay in Latin digits with grouping ("1,420") in both
 * languages: they draw in Bricolage / Figtree with tabular figures (DESIGN.md "Type").
 */
const formatters = new Map<number, Intl.NumberFormat>();

export function formatNumber(value: number, maxDigits = 1): string {
  let f = formatters.get(maxDigits);
  if (!f) {
    f = new Intl.NumberFormat("en-US", { maximumFractionDigits: maxDigits });
    formatters.set(maxDigits, f);
  }
  return f.format(value);
}

/** "≈" before estimated numbers (DESIGN.md "Estimate screens … prefix ≈"). */
export const APPROX = "≈";
