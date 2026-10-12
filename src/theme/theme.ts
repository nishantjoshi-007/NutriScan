/**
 * Semantic theme. Names describe the job, not the colour, so a dark theme is a second object with
 * the same keys (Phase 9). Screens read colours only from here, through `useAppTheme()`.
 */
import { palette, radii, shadows, spacing, typography } from "./tokens";

export interface ThemeColors {
  /** Page background. */
  canvas: string;
  /** Cards, sheets, inputs. */
  surface: string;
  /** Slightly recessed areas inside a surface (chips, rows, progress tracks). */
  surfaceAlt: string;
  /** Primary text. */
  ink: string;
  /** Secondary text, labels. */
  inkSecondary: string;
  /** Muted text and placeholders; still passes 4.5:1 on canvas. */
  inkMuted: string;
  /** Inverse text, on accent and on dark overlays. */
  inkInverse: string;
  border: string;
  borderStrong: string;
  /** The one accent: primary actions and emphasis. */
  accent: string;
  accentPressed: string;
  /** Tinted background for accent-coloured chips, selected states, hero tints. */
  accentSoft: string;
  /** Text on accentSoft. */
  accentInk: string;
  onAccent: string;
  /** State colours; use through SafetyBadge / status helpers, never as decoration. */
  success: string;
  successSoft: string;
  successInk: string;
  warning: string;
  warningSoft: string;
  warningInk: string;
  danger: string;
  dangerSoft: string;
  dangerInk: string;
  info: string;
  infoSoft: string;
  infoInk: string;
  /** Scrim over images (camera preview, recipe hero). */
  overlay: string;
  overlayStrong: string;
}

export interface AppTheme {
  scheme: "light" | "dark";
  colors: ThemeColors;
  spacing: typeof spacing;
  radii: typeof radii;
  typography: typeof typography;
  shadows: typeof shadows;
}

export const lightTheme: AppTheme = {
  scheme: "light",
  colors: {
    canvas: palette.neutral50,
    surface: palette.white,
    surfaceAlt: palette.neutral100,
    ink: palette.ink,
    inkSecondary: palette.neutral500,
    inkMuted: palette.neutral400,
    inkInverse: palette.white,
    border: palette.neutral200,
    borderStrong: palette.neutral300,
    accent: palette.green500,
    accentPressed: palette.green600,
    accentSoft: palette.green100,
    accentInk: palette.green700,
    onAccent: palette.white,
    success: palette.success,
    successSoft: palette.successSoft,
    successInk: palette.successInk,
    warning: palette.warning,
    warningSoft: palette.warningSoft,
    warningInk: palette.warningInk,
    danger: palette.danger,
    dangerSoft: palette.dangerSoft,
    dangerInk: palette.dangerInk,
    info: palette.info,
    infoSoft: palette.infoSoft,
    infoInk: palette.infoInk,
    overlay: "rgba(0,0,0,0.3)",
    overlayStrong: "rgba(0,0,0,0.6)",
  },
  spacing,
  radii,
  typography,
  shadows,
};

/**
 * Placeholder until Phase 9 designs the dark theme. Same keys, so `useAppTheme()` consumers
 * compile against it today; values are deliberately the light ones until designed.
 */
export const darkTheme: AppTheme = { ...lightTheme, scheme: "dark" };
