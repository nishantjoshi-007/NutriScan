import React from "react";
import { ScrollView, ScrollViewProps, StyleProp, View, ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";

export interface ScreenProps {
  children: React.ReactNode;
  /** Sticky header rendered above the scroll area (usually <ScreenHeader />); keeps its own padding. */
  header?: React.ReactNode;
  /** Scrollable content (default) or a fixed layout. */
  scroll?: boolean;
  /** Apply the top inset (false when the screen draws its own header over an image / camera). */
  safeTop?: boolean;
  /** Extra bottom padding for content under a FooterBar / FAB. */
  bottomSpace?: number;
  /** Full-bleed background (camera, hero). */
  background?: "canvas" | "surface" | "dark";
  contentStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  scrollProps?: Omit<ScrollViewProps, "children" | "style" | "contentContainerStyle">;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  root: { flex: 1 },
  canvas: { backgroundColor: t.colors.canvas },
  surface: { backgroundColor: t.colors.surface },
  dark: { backgroundColor: t.colors.ink },
  content: { paddingHorizontal: t.spacing.lg },
}));

/** Page container: safe-area aware, canvas background, optional scroll. Every screen starts here. */
export default function Screen({
  children,
  header,
  scroll = true,
  safeTop = true,
  bottomSpace = 0,
  background = "canvas",
  contentStyle,
  style,
  scrollProps,
  testID,
}: ScreenProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const padTop = safeTop ? insets.top : 0;
  const padBottom = insets.bottom + bottomSpace + theme.spacing.lg;

  if (!scroll) {
    return (
      <View style={[styles.root, styles[background], { paddingTop: padTop }, style]} testID={testID}>
        {header}
        {children}
      </View>
    );
  }
  return (
    <View style={[styles.root, styles[background], { paddingTop: padTop }, style]} testID={testID}>
      {header}
      <ScrollView
        {...scrollProps}
        style={styles.root}
        contentContainerStyle={[styles.content, { paddingBottom: padBottom }, contentStyle]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    </View>
  );
}
