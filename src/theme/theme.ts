/**
 * Semantic theme. Names describe the job, not the colour; light and dark are two objects with the
 * same keys. Screens read colours only from here, through `useAppTheme()`.
 *
 * The Phase 6 keys (canvas, surface, accent, …) are kept and now point at DESIGN.md roles; the
 * DESIGN.md roles that had no Phase 6 name are added under their own names (sunk, track, dock, …).
 */
import {
  darkPalette,
  darkShadows,
  lightPalette,
  lightShadows,
  radii,
  spacing,
  typography,
  type Palette,
  type ShadowSet,
} from "./tokens";

export interface ThemeColors {
  // --- Surfaces
  /** Screen background (DESIGN.md "screen / canvas"). */
  canvas: string;
  /** Behind phone frames in the prototype; the gallery's outer background. */
  page: string;
  /** Cards, sheets, inputs (DESIGN.md "card"). */
  surface: string;
  /** Sage surface: pills, tiles, segmented tracks, skeletons (DESIGN.md "sunk"). */
  surfaceAlt: string;
  /** Pressed sage; skeleton blocks inside a card (DESIGN.md "sunk-2"). */
  surfaceAltStrong: string;

  // --- Text
  /** Headings, numbers, selected segment fill. */
  ink: string;
  /** Body, labels (DESIGN.md "ink-2"). */
  inkSecondary: string;
  /** Captions, units, disclaimers; ≥ 4.5:1 on canvas and sage (DESIGN.md "mute"). */
  inkMuted: string;
  /** Light text on dark overlays and photos. */
  inkInverse: string;
  /** Text on an `ink` fill (selected segment, language pill): the screen colour. */
  onInk: string;

  // --- Lines
  /** Hairlines (DESIGN.md "line"). */
  border: string;
  /** Outlines, tube rims, secondary button ring (DESIGN.md "line-strong"). */
  borderStrong: string;

  // --- Accent (one green)
  /** Primary fills with `onAccent` text: Save, shutter, avatar (DESIGN.md "btn"). */
  accent: string;
  /** Pressed primary fill. */
  accentPressed: string;
  /** Bright accent: portion fill, focus ring, brand mark (DESIGN.md "accent"). */
  accentBright: string;
  /** Green tint behind accent text and selected chips. */
  accentSoft: string;
  /** Green text, verified line, tile icons (DESIGN.md "accent-ink"). */
  accentInk: string;
  /** Text and icons on `accent` (DESIGN.md "on-btn"). */
  onAccent: string;
  /** Focus outline (3 px, offset 2). */
  focus: string;
  /** Optional lime accent (open call in DESIGN.md); unused until decided. */
  lime: string;
  onLime: string;

  // --- Gauges
  /** Empty gauge. */
  track: string;
  /** Usual-day fill, the muted green under the portion. */
  fillUsual: string;
  /** Portion fill on gauges (the bright accent). */
  fillPortion: string;

  // --- Dock
  dock: string;
  onDock: string;
  /** Ring of a disabled shutter: on-dock at 40 %. */
  dockRing: string;

  // --- State colours: use through tones and the verdict presentation tables, never as decoration.
  success: string;
  successSoft: string;
  successInk: string;
  /** Caution fill (verdict disc, bars). */
  warning: string;
  warningSoft: string;
  /** Caution text and icons on `warningSoft` and on the canvas. */
  warningInk: string;
  /** Icon on the caution fill. */
  onWarning: string;
  danger: string;
  dangerSoft: string;
  dangerInk: string;
  /** Text and icons on a `danger` fill (over-limit bead, danger button). */
  onDanger: string;
  /** No blue in this system: "info" is the neutral notice (unknown-bg, ink text). */
  info: string;
  infoSoft: string;
  infoInk: string;
  /** Missing or unverified data. */
  unknown: string;
  unknownSoft: string;

  // --- Scrims
  /** Translucent control background over photos (camera buttons). */
  overlay: string;
  /** Sheet and modal scrim. */
  overlayStrong: string;
}

export interface AppTheme {
  scheme: "light" | "dark";
  colors: ThemeColors;
  spacing: typeof spacing;
  radii: typeof radii;
  /** Latin type scale; `AppText` swaps in the Gujarati scale by language. */
  typography: typeof typography;
  shadows: ShadowSet;
}

function colorsFrom(p: Palette): ThemeColors {
  return {
    canvas: p.screen,
    page: p.page,
    surface: p.card,
    surfaceAlt: p.sunk,
    surfaceAltStrong: p.sunk2,
    ink: p.ink,
    inkSecondary: p.ink2,
    inkMuted: p.mute,
    inkInverse: p.onDock,
    onInk: p.screen,
    border: p.line,
    borderStrong: p.lineStrong,
    accent: p.btn,
    accentPressed: p.btn,
    accentBright: p.accent,
    accentSoft: p.safeBg,
    accentInk: p.accentInk,
    onAccent: p.onBtn,
    focus: p.accent,
    lime: p.lime,
    onLime: p.onLime,
    track: p.track,
    fillUsual: p.fillUsual,
    fillPortion: p.accent,
    dock: p.dock,
    onDock: p.onDock,
    dockRing: p.dockRing,
    success: p.safe,
    successSoft: p.safeBg,
    successInk: p.safe,
    warning: p.cautionFill,
    warningSoft: p.cautionBg,
    warningInk: p.caution,
    onWarning: p.onCautionFill,
    danger: p.avoid,
    dangerSoft: p.avoidBg,
    dangerInk: p.avoid,
    onDanger: p.screen,
    info: p.unknown,
    infoSoft: p.unknownBg,
    infoInk: p.ink,
    unknown: p.unknown,
    unknownSoft: p.unknownBg,
    overlay: p.overlay,
    overlayStrong: p.scrim,
  };
}

export const lightTheme: AppTheme = {
  scheme: "light",
  colors: colorsFrom(lightPalette),
  spacing,
  radii,
  typography,
  shadows: lightShadows,
};

export const darkTheme: AppTheme = {
  scheme: "dark",
  colors: colorsFrom(darkPalette),
  spacing,
  radii,
  typography,
  shadows: darkShadows,
};

export function themeFor(scheme: "light" | "dark"): AppTheme {
  return scheme === "dark" ? darkTheme : lightTheme;
}
