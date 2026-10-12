import type { StyleProp, ViewStyle } from "react-native";

export interface LanguageSwitcherProps {
  style?: StyleProp<ViewStyle>;
  onLanguageChange?: (language: string) => void;
}
