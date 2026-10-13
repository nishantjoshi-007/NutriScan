import type { AppTheme } from "./theme";

/**
 * A tone is a semantic colour family. Status helpers return a tone; components turn it into
 * theme colours here, so no screen ever maps a status to a colour itself.
 */
export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";

export interface ToneColors {
  /** Icon / border / strong text on `bg` or the canvas. */
  fg: string;
  /** Tinted background. */
  bg: string;
  /** Readable text on `bg`. */
  ink: string;
  /** Solid fill (verdict disc, bead). */
  solid: string;
  /** Icon / text on `solid`. */
  onSolid: string;
}

export function toneColors(theme: AppTheme, tone: Tone): ToneColors {
  const c = theme.colors;
  switch (tone) {
    case "success":
      return { fg: c.successInk, bg: c.successSoft, ink: c.successInk, solid: c.accent, onSolid: c.onAccent };
    case "warning":
      return { fg: c.warningInk, bg: c.warningSoft, ink: c.warningInk, solid: c.warning, onSolid: c.onWarning };
    case "danger":
      return { fg: c.dangerInk, bg: c.dangerSoft, ink: c.dangerInk, solid: c.danger, onSolid: c.onDanger };
    case "info":
      return { fg: c.info, bg: c.infoSoft, ink: c.infoInk, solid: c.unknown, onSolid: c.onInk };
    case "accent":
      return { fg: c.accentInk, bg: c.accentSoft, ink: c.accentInk, solid: c.accent, onSolid: c.onAccent };
    default:
      return { fg: c.unknown, bg: c.unknownSoft, ink: c.unknown, solid: c.unknown, onSolid: c.onInk };
  }
}
