/**
 * Design primitives: raw values with no meaning attached. Screens never import these directly;
 * they use the semantic theme from ./theme.ts (via useAppTheme). The colour, type, shape and depth
 * values are mapped from docs/design/DESIGN.md and docs/design/proto/kit.css (D-046); when they
 * disagree, DESIGN.md wins.
 */
import { Platform, type TextStyle } from "react-native";

// -------------------------------------------------------------------------------------------------
// Colour

/** The role table from DESIGN.md "Colour", light column (kit.css `:root`). */
export const lightPalette = {
  page: "#F1EEE7",
  screen: "#FAF8F4",
  card: "#FFFFFF",
  sunk: "#EEF1E9",
  sunk2: "#E2E7DC",
  line: "#E9E5DC",
  lineStrong: "#D6D1C5",
  ink: "#1F1E1A",
  ink2: "#4D4B44",
  mute: "#6B675E",
  accent: "#1FA34E",
  accentInk: "#13793B",
  btn: "#13793B",
  onBtn: "#FFFFFF",
  lime: "#73C234",
  onLime: "#14200A",
  track: "#ECE8DF",
  fillUsual: "#9CC4A6",
  dock: "#1F1E1A",
  onDock: "#F2EFE8",
  safe: "#13793B",
  safeBg: "#E4F1E5",
  caution: "#8A5200",
  cautionBg: "#FBF0DA",
  cautionFill: "#D98C0A",
  /** Icon on the caution disc (kit.css `.v-ic`). */
  onCautionFill: "#1C1606",
  avoid: "#B3261E",
  avoidBg: "#FBE6E1",
  unknown: "#5F5C55",
  unknownBg: "#EFEDE8",
  /** Sheet scrim (people.html `--scrim`). */
  scrim: "rgba(20,18,10,0.45)",
  /** Translucent control background over photos (camera). */
  overlay: "rgba(0,0,0,0.3)",
  /** On-dock at 40 %: the ring of a disabled shutter (home-states.html). */
  dockRing: "rgba(242,239,232,0.4)",
} as const;

export type Palette = { readonly [K in keyof typeof lightPalette]: string };

/** DESIGN.md "Colour", dark column (kit.css `[data-theme="dark"]`). Designed, not inverted. */
export const darkPalette: Palette = {
  page: "#0F0F0D",
  screen: "#161613",
  card: "#1E1E1A",
  sunk: "#20241E",
  sunk2: "#2C322A",
  line: "#2C2B26",
  lineStrong: "#3D3B35",
  ink: "#F2EFE8",
  ink2: "#CFCBC1",
  mute: "#A39F94",
  accent: "#3DBE68",
  accentInk: "#5DCF85",
  btn: "#1B7340",
  onBtn: "#F4F1EA",
  lime: "#7CCB3E",
  onLime: "#10180A",
  track: "#2E2D28",
  fillUsual: "#3E6E4B",
  dock: "#2A2A25",
  onDock: "#F2EFE8",
  safe: "#5DCF85",
  safeBg: "#18291D",
  caution: "#F0B54D",
  cautionBg: "#2C2313",
  cautionFill: "#E0A33A",
  onCautionFill: "#1C1606",
  avoid: "#FF8C7C",
  avoidBg: "#33191A",
  unknown: "#B5B1A7",
  unknownBg: "#2A2925",
  scrim: "rgba(0,0,0,0.62)",
  overlay: "rgba(0,0,0,0.3)",
  dockRing: "rgba(242,239,232,0.4)",
};

/**
 * Legacy primitives from the Phase 6 kit. Only `reminderService` still reads one (the Android
 * notification LED colour); everything else moved to the role palettes above.
 */
export const palette = {
  green500: "#4CAF50",
  white: "#FFFFFF",
  black: "#000000",
} as const;

// -------------------------------------------------------------------------------------------------
// Space and shape

/** 4-pt spacing scale. */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 40,
} as const;

/**
 * DESIGN.md "Shape": controls are full pills, containers 22, small tags and inner wells 10.
 * The old step names map onto those three shapes so existing screens follow the rule too.
 */
export const radii = {
  sm: 10,
  md: 10,
  lg: 22,
  xl: 22,
  xxl: 22,
  /** Small tags, inner wells, the estimate source box. */
  tag: 10,
  /** Cards, tiles, notices, verdict block, sheets. */
  card: 22,
  pill: 999,
} as const;

/**
 * Fixed brand-mark artwork colours (sprite.html symbol "mark" + gradient "g-mark"). They do not
 * change with the theme; icons/paths.ts (generated) references these instead of hex literals.
 */
export const brandMark = {
  /** Cream tile behind the mark and the leaf vein drawn on it. */
  tile: "#FAF8F4",
  /** Handle stroke and the dark gradient stop. */
  deep: "#13793B",
  /** Light gradient stop. */
  bright: "#1FA34E",
} as const;

/** Minimum touch target (iOS HIG / Material, DESIGN.md "Touch targets ≥ 44 px"). */
export const HIT_TARGET = 44;

/** Press feedback (DESIGN.md "Motion"): scale 0.96; reduced motion swaps it for a dim. */
export const PRESS_SCALE = 0.96;
export const PRESS_DIM = 0.85;

// -------------------------------------------------------------------------------------------------
// Depth: RN `boxShadow` strings (New Architecture), one scale (DESIGN.md "Shape and depth").

export interface ShadowSet {
  none: object;
  /** Cards, tiles, nutrient cards, the usual-day card. */
  card: { boxShadow: string };
  /** The floating dock (deeper drop). */
  dock: { boxShadow: string };
  /** The raised shutter inside the dock. */
  shutter: { boxShadow: string };
  /** Legacy step names, kept so `...theme.shadows.md` in current screens resolves. */
  sm: { boxShadow: string };
  md: { boxShadow: string };
  lg: { boxShadow: string };
}

function shadowSet(card: string, dock: string, shutter: string): ShadowSet {
  return {
    none: {},
    card: { boxShadow: card },
    dock: { boxShadow: dock },
    shutter: { boxShadow: shutter },
    sm: { boxShadow: card },
    md: { boxShadow: card },
    lg: { boxShadow: dock },
  };
}

export const lightShadows = shadowSet(
  "0px 1px 2px rgba(48,42,22,0.06), 0px 10px 28px rgba(48,42,22,0.08)",
  "0px 12px 30px rgba(20,18,10,0.28)",
  "0px 8px 18px rgba(20,18,10,0.25)"
);

/** "Dark theme uses black at higher alpha." */
export const darkShadows = shadowSet(
  "0px 1px 2px rgba(0,0,0,0.4), 0px 10px 28px rgba(0,0,0,0.35)",
  "0px 12px 30px rgba(0,0,0,0.5)",
  "0px 8px 18px rgba(0,0,0,0.4)"
);

// -------------------------------------------------------------------------------------------------
// Fonts

/**
 * Families registered natively by the expo-font config plugin (app.json). Bricolage is instanced
 * twice (docs/research/dependencies.md section 5): Display at opsz 96 for 32–56 pt, Text at a
 * small opsz for 18–24 pt.
 */
export type FontFamily = "BricolageDisplay" | "BricolageText" | "Figtree" | "NotoSansGujarati";
export type FontWeightNumber = 400 | 600 | 700 | 800;

/** Static cuts shipped in assets/fonts. */
export const FONT_WEIGHTS: Readonly<Record<FontFamily, readonly FontWeightNumber[]>> = {
  BricolageDisplay: [700, 800],
  BricolageText: [600, 700, 800],
  Figtree: [400, 600, 700],
  NotoSansGujarati: [400, 600, 700],
};

const WEIGHT_SUFFIX: Record<FontWeightNumber, string> = {
  400: "Regular",
  600: "SemiBold",
  700: "Bold",
  800: "ExtraBold",
};

/** Nearest shipped cut; ties go to the heavier one. */
export function snapWeight(family: FontFamily, weight: number): FontWeightNumber {
  let best = FONT_WEIGHTS[family][0];
  for (const w of FONT_WEIGHTS[family]) {
    if (Math.abs(w - weight) <= Math.abs(best - weight)) best = w;
  }
  return best;
}

export interface FontStyle {
  fontFamily: string;
  fontWeight?: TextStyle["fontWeight"];
}

/**
 * The one way to pick a font. iOS registers static fonts under their PostScript names
 * (`Figtree-SemiBold`), so the name alone selects the cut and no weight is set (a weight would make
 * iOS search the family again). Android registers one family per name and selects the file with
 * `fontWeight`.
 */
export function fontStyle(family: FontFamily, weight: number, os: string = Platform.OS): FontStyle {
  const w = snapWeight(family, weight);
  if (os === "ios") return { fontFamily: `${family}-${WEIGHT_SUFFIX[w]}` };
  return { fontFamily: family, fontWeight: String(w) as TextStyle["fontWeight"] };
}

// -------------------------------------------------------------------------------------------------
// Type scale

interface TypeSpec {
  family: FontFamily;
  /** DESIGN.md weight; 650 is snapped per role below (no 650 cut exists). */
  weight: FontWeightNumber;
  size: number;
  lineHeight: number;
  /** em, as DESIGN.md writes tracking. */
  tracking?: number;
  /** Numbers: tabular figures, always a Latin face (Noto Sans Gujarati has no `tnum`). */
  numeric?: boolean;
}

/**
 * DESIGN.md "Type". Line heights are the doc's ratios rounded to whole points. Weight 650 snaps to
 * 600 for labels, captions and row titles (they sit next to 400 body text and read as a step up)
 * and to 700 for button text (a control must out-weigh the label beside it).
 */
const TYPE_SPEC = {
  // --- DESIGN.md roles
  /** Wordmark: Bricolage 21 / 800, tracking −0.02em. */
  wordmark: { family: "BricolageText", weight: 800, size: 21, lineHeight: 26, tracking: -0.02 },
  /** Dish name: 56 / 800, line-height 0.98, tracking −0.035em. */
  dishName: { family: "BricolageDisplay", weight: 800, size: 56, lineHeight: 55, tracking: -0.035 },
  /** Headline number: 46 / 800, tabular. */
  headline: { family: "BricolageDisplay", weight: 800, size: 46, lineHeight: 48, tracking: -0.035, numeric: true },
  /** Estimated headline number (kit.css `.est .nt-val .num`: 700). */
  headlineEstimate: {
    family: "BricolageDisplay",
    weight: 700,
    size: 46,
    lineHeight: 48,
    tracking: -0.035,
    numeric: true,
  },
  /** Verdict word: 32 / 800. */
  verdict: { family: "BricolageDisplay", weight: 800, size: 32, lineHeight: 32, tracking: -0.025 },
  /** Screen title on off-root screens (`.screen-h`): 32 / 800, line-height 1.05. */
  screenTitle: { family: "BricolageDisplay", weight: 800, size: 32, lineHeight: 34, tracking: -0.025 },
  /** Section head: 22 / 700. */
  section: { family: "BricolageText", weight: 700, size: 22, lineHeight: 25, tracking: -0.015 },
  /** Gauge value: 22 / 800, tabular. */
  gaugeValue: { family: "BricolageText", weight: 800, size: 22, lineHeight: 24, tracking: -0.02, numeric: true },
  /** Person name: Bricolage 18 / 700. */
  personName: { family: "BricolageText", weight: 700, size: 18, lineHeight: 22, tracking: -0.01 },
  /** Tile title, row dish name: Figtree 17 / 650 → 600. */
  tileTitle: { family: "Figtree", weight: 600, size: 17, lineHeight: 21 },
  /** Long body: Figtree 17 / 400, line-height 1.45 (verdict sentence, AI text, states). */
  bodyLarge: { family: "Figtree", weight: 400, size: 17, lineHeight: 25 },
  /** Body: Figtree 16 / 400, line-height 1.45. */
  body: { family: "Figtree", weight: 400, size: 16, lineHeight: 23 },
  /** Small body: Figtree 15 / 400 (notices, notes, sub-lines, portions). */
  bodySmall: { family: "Figtree", weight: 400, size: 15, lineHeight: 21 },
  /** Button text: 17 / 650 → 700. */
  button: { family: "Figtree", weight: 700, size: 17, lineHeight: 22 },
  /** Small button and control text: 15 / 650 → 700. */
  buttonSmall: { family: "Figtree", weight: 700, size: 15, lineHeight: 20 },
  /** Label, control, pills, segments, tags: 15 / 650 → 600. */
  label: { family: "Figtree", weight: 600, size: 15, lineHeight: 20 },
  /** Caption: 14 / 400 (disclaimers, times, notes). */
  caption: { family: "Figtree", weight: 400, size: 14, lineHeight: 20 },
  /** Caption, strong: 14 / 650 → 600 (gauge "left", tube names). */
  captionStrong: { family: "Figtree", weight: 600, size: 14, lineHeight: 18 },
  /** Small caption: 13 / 400 (gauge "of 2,000 mg"). */
  small: { family: "Figtree", weight: 400, size: 13, lineHeight: 17 },
  /** Numbers in rows and inputs: Figtree 16 / 650 → 600, tabular. */
  numeric: { family: "Figtree", weight: 600, size: 16, lineHeight: 22, numeric: true },
  /** Unit beside a headline number: 15 / 600. */
  unit: { family: "Figtree", weight: 600, size: 15, lineHeight: 20 },

  // --- Phase 6 names, kept so current screens compile; each maps onto a DESIGN.md role.
  /** = verdict / screen title (32 / 800). */
  display: { family: "BricolageDisplay", weight: 800, size: 32, lineHeight: 34, tracking: -0.025 },
  /** = section head, one step up (24 / 700). */
  title: { family: "BricolageText", weight: 700, size: 24, lineHeight: 28, tracking: -0.015 },
  /** = section head (22 / 700). */
  heading: { family: "BricolageText", weight: 700, size: 22, lineHeight: 25, tracking: -0.015 },
  /** = person name (18 / 700). */
  subheading: { family: "BricolageText", weight: 700, size: 18, lineHeight: 22, tracking: -0.01 },
  /** = body at 600. */
  bodyStrong: { family: "Figtree", weight: 600, size: 16, lineHeight: 23 },
  /** The 12 pt floor; nothing smaller exists. */
  tiny: { family: "Figtree", weight: 600, size: 12, lineHeight: 16 },
} as const satisfies Record<string, TypeSpec>;

export type TypeVariant = keyof typeof TYPE_SPEC;

export interface TypeStyle extends FontStyle {
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  fontVariant?: TextStyle["fontVariant"];
}

/** Gujarati line height is the Latin one × 1.25 (DESIGN.md: Gujarati drops tracking, opens leading). */
export const GUJARATI_LINE_HEIGHT_SCALE = 1.25;

function buildType(spec: TypeSpec, gujarati: boolean): TypeStyle {
  const latin = !gujarati || spec.numeric === true;
  return {
    ...fontStyle(latin ? spec.family : "NotoSansGujarati", spec.weight),
    fontSize: spec.size,
    lineHeight: latin ? spec.lineHeight : Math.round(spec.lineHeight * GUJARATI_LINE_HEIGHT_SCALE),
    letterSpacing: latin ? Math.round((spec.tracking ?? 0) * spec.size * 100) / 100 : 0,
    ...(spec.numeric ? { fontVariant: ["tabular-nums"] as TextStyle["fontVariant"] } : null),
  };
}

function buildScale(gujarati: boolean): Record<TypeVariant, TypeStyle> {
  const out = {} as Record<TypeVariant, TypeStyle>;
  for (const key of Object.keys(TYPE_SPEC) as TypeVariant[]) out[key] = buildType(TYPE_SPEC[key], gujarati);
  return out;
}

/** Resolved type scale for Latin scripts (English). */
export const typography = buildScale(false);

/** Same scale for Gujarati: Noto Sans Gujarati, tracking 0, leading × 1.25; numeric roles stay Latin. */
export const gujaratiTypography = buildScale(true);

/** Variants that always draw in a Latin face with tabular figures. */
export const NUMERIC_VARIANTS: readonly TypeVariant[] = (Object.keys(TYPE_SPEC) as TypeVariant[]).filter(
  (k) => (TYPE_SPEC[k] as TypeSpec).numeric === true
);
