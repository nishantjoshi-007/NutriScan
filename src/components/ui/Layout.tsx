import React from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";

const useStyles = makeStyles((t) => ({
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: t.spacing.lg,
    paddingTop: t.spacing.lg,
    gap: t.spacing.sm,
  },
  footerAttached: { backgroundColor: t.colors.surface, borderTopWidth: 1, borderTopColor: t.colors.border },
  footerRow: { flexDirection: "row", gap: t.spacing.md },
}));

export interface FooterBarProps {
  children: React.ReactNode;
  /** floating = transparent over content; attached = surface with a top border. */
  variant?: "floating" | "attached";
  /** Lay buttons out side by side. */
  row?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Bottom action bar that respects the home indicator. Pair with Screen `bottomSpace`. */
export function FooterBar({ children, variant = "floating", row, style }: FooterBarProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  return (
    <View
      style={[
        styles.footer,
        variant === "attached" && styles.footerAttached,
        row && styles.footerRow,
        { paddingBottom: insets.bottom + theme.spacing.lg },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Height a FooterBar needs; use as Screen `bottomSpace`. */
export const FOOTER_SPACE = 96;
