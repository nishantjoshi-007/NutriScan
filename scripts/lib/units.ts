/**
 * Unit conversions used by the data build, each with its basis. The app's units are pinned in
 * CLAUDE.md and src/types/nutrition.ts; sources report µg (= mcg), mg and g, which need no change.
 */
import { roundSig } from "./household";

/** Vitamin D: 1 µg = 40 IU (exact, by definition of the IU for vitamin D). */
export const VITAMIN_D_IU_PER_MCG = 40;

export function vitaminDIu(mcg: number | null): number | null {
  return mcg === null ? null : roundSig(mcg * VITAMIN_D_IU_PER_MCG);
}

/**
 * Vitamin A in IU from its components, the definition USDA used for SR "Vitamin A, IU" (nutrient 318):
 * 1 IU = 0.3 µg retinol = 0.6 µg beta-carotene = 1.2 µg alpha-carotene or beta-cryptoxanthin.
 * Null if any component is unknown. RAE µg alone has no single IU factor (it depends on the mix of
 * retinol and carotenoids), so a source that reports only RAE gets null, not a guess.
 */
export function vitaminAIu(c: {
  retinol: number | null;
  betaCarotene: number | null;
  alphaCarotene: number | null;
  cryptoxanthin: number | null;
}): number | null {
  const { retinol, betaCarotene, alphaCarotene, cryptoxanthin } = c;
  if (retinol === null || betaCarotene === null || alphaCarotene === null || cryptoxanthin === null) return null;
  return roundSig(retinol / 0.3 + betaCarotene / 0.6 + (alphaCarotene + cryptoxanthin) / 1.2);
}
