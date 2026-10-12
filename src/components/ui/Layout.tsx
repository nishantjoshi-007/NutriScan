import React from "react";
import { Pressable, StyleProp, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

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
  fab: {
    position: "absolute",
    right: t.spacing.xl,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: t.colors.accent,
    alignItems: "center",
    justifyContent: "center",
    ...t.shadows.lg,
  },
  pressed: { opacity: 0.85 },
  section: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: t.spacing.md,
    gap: t.spacing.sm,
  },
  sectionLeft: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, flex: 1 },
  divider: { height: 1, backgroundColor: t.colors.border },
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

export interface FABProps {
  icon?: IoniconName;
  accessibilityLabel: string;
  onPress: () => void;
  /** Extra offset above the safe area (e.g. to sit above a bottom bar). */
  bottomOffset?: number;
  testID?: string;
}

export function FAB({ icon = "add", accessibilityLabel, onPress, bottomOffset = 0, testID }: FABProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={({ pressed }) => [
        styles.fab,
        { bottom: insets.bottom + theme.spacing.xxl + bottomOffset },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={28} color={theme.colors.onAccent} />
    </Pressable>
  );
}

export interface SectionHeaderProps {
  title: string;
  icon?: IoniconName;
  /** A text action, or any custom right-hand content (a count, a badge). */
  action?: { label: string; onPress: () => void } | React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function SectionHeader({ title, icon, action, style }: SectionHeaderProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  return (
    <View style={[styles.section, style]}>
      <View style={styles.sectionLeft}>
        {icon ? <Ionicons name={icon} size={20} color={theme.colors.accent} /> : null}
        <AppText variant="subheading" numberOfLines={1} style={{ flexShrink: 1 }}>
          {title}
        </AppText>
      </View>
      {action && typeof action === "object" && "label" in action && "onPress" in action ? (
        <Pressable onPress={action.onPress} accessibilityRole="button" hitSlop={8}>
          <AppText variant="label" color="accentInk">
            {action.label}
          </AppText>
        </Pressable>
      ) : (
        ((action as React.ReactNode) ?? null)
      )}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return <View style={[styles.divider, style]} />;
}
