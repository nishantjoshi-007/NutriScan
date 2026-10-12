import type { AppTheme } from "./theme";

/**
 * A tone is a semantic colour family. Status helpers return a tone; components turn it into
 * theme colours here, so no screen ever maps a status to a hex value itself.
 */
export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";

export interface ToneColors {
  /** Icon / border / strong text. */
  fg: string;
  /** Tinted background. */
  bg: string;
  /** Readable text on `bg`. */
  ink: string;
}

export function toneColors(theme: AppTheme, tone: Tone): ToneColors {
  const c = theme.colors;
  switch (tone) {
    case "success":
      return { fg: c.success, bg: c.successSoft, ink: c.successInk };
    case "warning":
      return { fg: c.warning, bg: c.warningSoft, ink: c.warningInk };
    case "danger":
      return { fg: c.danger, bg: c.dangerSoft, ink: c.dangerInk };
    case "info":
      return { fg: c.info, bg: c.infoSoft, ink: c.infoInk };
    case "accent":
      return { fg: c.accent, bg: c.accentSoft, ink: c.accentInk };
    default:
      return { fg: c.inkSecondary, bg: c.surfaceAlt, ink: c.inkSecondary };
  }
}
