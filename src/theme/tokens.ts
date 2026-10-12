/**
 * Design primitives: raw values with no meaning attached. Screens never import these directly;
 * they use the semantic theme from ./theme.ts (via useAppTheme) so dark mode in Phase 9 is a
 * values-only change. Values here consolidate what the app already uses (plan.md Phase 6,
 * decisions D-031); they are not a redesign.
 */

export const palette = {
  // Greens (the one accent). 500 is the historical #4CAF50 used across the app.
  green50: "#F2FFF5",
  green100: "#E8F5E8",
  green200: "#C8E6C9",
  green500: "#4CAF50",
  green600: "#43A047",
  green700: "#388E3C",
  green900: "#1B5E20",
  // Muted sage used for secondary text on green surfaces and quiet labels.
  sage: "#607D62",

  // Neutrals (slightly green-biased, matching the existing #F6F7F6 / #111811 pair).
  white: "#FFFFFF",
  neutral50: "#F6F7F6",
  neutral100: "#F3F4F6",
  neutral200: "#E5E7EB",
  neutral300: "#D1D5DB",
  neutral400: "#9CA3AF",
  neutral500: "#6B7280",
  neutral700: "#374151",
  ink: "#111811",
  black: "#000000",

  // State colours (semantic use only, never decoration).
  success: "#22C55E",
  successSoft: "#DCFCE7",
  successInk: "#166534",
  warning: "#F59E0B",
  warningSoft: "#FEF3C7",
  warningInk: "#92400E",
  danger: "#EF4444",
  dangerSoft: "#FEE2E2",
  dangerInk: "#991B1B",
  info: "#2563EB",
  infoSoft: "#DBEAFE",
  infoInk: "#1D4ED8",
} as const;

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

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  pill: 999,
} as const;

/** Type scale: size + line height + weight. Font family stays the platform default until Phase 9. */
export const typography = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: "700" as const },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "700" as const },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: "700" as const },
  subheading: { fontSize: 18, lineHeight: 24, fontWeight: "600" as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: "400" as const },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: "600" as const },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600" as const },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: "400" as const },
  /** Smallest size allowed for readable text (accessibility floor); nothing below 12. */
  tiny: { fontSize: 12, lineHeight: 16, fontWeight: "500" as const },
} as const;

/** Elevation presets; the only shadow values in the app. */
export const shadows = {
  none: {},
  sm: {
    shadowColor: palette.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  md: {
    shadowColor: palette.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  lg: {
    shadowColor: palette.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
  },
} as const;

/** Minimum touch target (iOS HIG / Material). */
export const HIT_TARGET = 44;
