import type { ViewStyle } from "react-native";
import { useReduceMotion } from "../../theme/ThemeProvider";
import { PRESS_DIM, PRESS_SCALE } from "../../theme/tokens";

const SCALED: ViewStyle = { transform: [{ scale: PRESS_SCALE }] };
const DIMMED: ViewStyle = { opacity: PRESS_DIM };

/**
 * Press feedback from DESIGN.md "Motion": scale 0.96 while pressed; under reduced motion a dim
 * instead. Returns a function for a `Pressable` style callback.
 */
export function usePressFeedback(): (pressed: boolean) => ViewStyle | null {
  const reduce = useReduceMotion();
  return (pressed) => (pressed ? (reduce ? DIMMED : SCALED) : null);
}
