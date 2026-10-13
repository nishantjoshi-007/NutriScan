/**
 * WCAG 2.x contrast for every text / background pair the kit draws, in both schemes, computed from
 * the token table (not from rendered output). Body text ≥ 4.5:1; large or bold display text and
 * icons on solid fills ≥ 3:1 (DESIGN.md: "every text pair re-checked at ≥ 4.5:1").
 */
import { darkTheme, lightTheme, type AppTheme, type ThemeColors } from "../theme";
import { toneColors, type Tone } from "../tones";

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not an opaque hex colour: ${hex}`);
  const n = parseInt(m[1], 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

type Key = keyof ThemeColors;
/** [foreground, background, where it is used] */
const BODY_PAIRS: [Key, Key, string][] = [
  ["ink", "canvas", "headings, numbers, body on the screen"],
  ["ink", "surface", "card text"],
  ["ink", "surfaceAlt", "tile titles, back pill, details rows"],
  ["ink", "surfaceAltStrong", "pressed sage"],
  ["inkSecondary", "canvas", "labels, source line"],
  ["inkSecondary", "surface", "nutrient label, gauge names"],
  ["inkSecondary", "surfaceAlt", "segments, chips, state icon well"],
  ["inkMuted", "canvas", "captions, disclaimers"],
  ["inkMuted", "surface", "units, gauge 'of'"],
  ["inkMuted", "surfaceAlt", "tile subtitle, disabled button text"],
  ["accentInk", "canvas", "verified source line"],
  ["accentInk", "surface", "ghost button, tile icons"],
  ["accentInk", "surfaceAlt", "verified tag on sage"],
  ["onAccent", "accent", "primary button, avatar"],
  ["onInk", "ink", "selected segment and chip"],
  ["onDock", "dock", "dock labels"],
  ["onDanger", "danger", "danger button"],
  ["unknown", "canvas", "'Not set' / 'Not available'"],
  ["unknown", "surface", "'Not set' in the usual-day card"],
  ["unknown", "unknownSoft", "unknown nutrient card"],
  ["inkSecondary", "unknownSoft", "why a value is missing"],
  ["ink", "unknownSoft", "neutral notice, offline banner"],
  ["dangerInk", "surface", "'Over by …' in a card"],
  ["dangerInk", "canvas", "'Over by …'"],
];

const TONES: Tone[] = ["neutral", "success", "warning", "danger", "info", "accent"];

describe.each([
  ["light", lightTheme],
  ["dark", darkTheme],
] as [string, AppTheme][])("contrast, %s theme", (_name, theme) => {
  const c = theme.colors;

  test.each(BODY_PAIRS)("%s on %s ≥ 4.5:1 (%s)", (fg, bg) => {
    expect(contrast(c[fg], c[bg])).toBeGreaterThanOrEqual(4.5);
  });

  test.each(TONES)("%s tone: ink, body ink and ink-2 on the tint ≥ 4.5:1", (tone) => {
    const t = toneColors(theme, tone);
    expect(contrast(t.ink, t.bg)).toBeGreaterThanOrEqual(4.5); // notice title, verdict word
    expect(contrast(t.fg, t.bg)).toBeGreaterThanOrEqual(4.5); // icons, one-line notices
    expect(contrast(c.ink, t.bg)).toBeGreaterThanOrEqual(4.5); // notice body, verdict sentence
    expect(contrast(c.inkSecondary, t.bg)).toBeGreaterThanOrEqual(4.5); // drivers, basis line
  });

  test.each(TONES)("%s tone: icon on the solid disc ≥ 3:1", (tone) => {
    const t = toneColors(theme, tone);
    expect(contrast(t.onSolid, t.solid)).toBeGreaterThanOrEqual(3);
  });

  test("large display text (verdict word, dish name) clears 3:1 everywhere it sits", () => {
    for (const bg of [c.canvas, c.surface]) expect(contrast(c.ink, bg)).toBeGreaterThanOrEqual(3);
  });

  test("over-limit bead: arrow on the avoid fill ≥ 3:1", () => {
    expect(contrast(c.onDanger, c.danger)).toBeGreaterThanOrEqual(3);
  });
});

test("the helper agrees with known WCAG values", () => {
  expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
  expect(contrast("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
});
