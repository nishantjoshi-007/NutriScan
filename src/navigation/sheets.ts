import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import type { AppTheme } from "../theme/theme";

/**
 * Native-stack options for a form-sheet route (https://reactnavigation.org/docs/native-stack-navigator,
 * options `presentation`, `sheetAllowedDetents`, `sheetCornerRadius`, `sheetGrabberVisible`, `contentStyle`).
 *
 * Platform limits from that page:
 * - Android uses BottomSheetBehavior (max 3 detents). `sheetGrabberVisible` is iOS only.
 * - Android: a top-level `flex: 1` container inside a `fitToContents` sheet makes the sheet not show at
 *   all. Sheet content must size itself, or the route must override `sheetAllowedDetents` with fixed
 *   fractions such as `[0.4, 0.9]`.
 * - Android: nested stack navigators and `headerShown` are not supported inside a form sheet; sheet
 *   screens draw their own title row (so `headerShown: false` here).
 * - Android: a nested ScrollView needs `nestedScrollEnabled`, and it does not work if the content is
 *   shorter than the ScrollView.
 * - `contentStyle.backgroundColor` is set so leftover area in a taller sheet is not translucent.
 */
export function sheetScreenOptions(theme: AppTheme): NativeStackNavigationOptions {
  return {
    presentation: "formSheet",
    sheetAllowedDetents: "fitToContents",
    sheetCornerRadius: theme.radii.card,
    sheetGrabberVisible: true,
    contentStyle: { backgroundColor: theme.colors.surface },
    headerShown: false,
  };
}
