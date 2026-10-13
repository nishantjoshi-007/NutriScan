import React from "react";
import { Pressable, StyleProp, View, ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";
import { Icon, type IconName } from "./Icon";
import { usePressFeedback } from "./press";

export interface DockAction {
  /** Visible label under the icon; also the spoken name. */
  label: string;
  symbol: IconName;
  onPress: () => void;
  /** Off when the action needs a connection and there is none (pair with `note`). */
  disabled?: boolean;
  testID?: string;
}

export interface DockProps {
  /** The raised shutter in the middle ("Take a photo"). */
  onShutter: () => void;
  shutterLabel: string;
  shutterSymbol?: IconName;
  shutterDisabled?: boolean;
  left: DockAction;
  right: DockAction;
  /** Names the toolbar ("Check a food"). */
  accessibilityLabel: string;
  /** Neutral note on a solid strip above the dock (offline: "Photo and typing need a connection."). */
  note?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Bottom padding a scroll view needs so nothing hides under the dock (DESIGN.md: 132 px). */
export const DOCK_SPACE = 132;
/** Same with the note strip above the dock (home-states.html `.scroll.noted`). */
export const DOCK_SPACE_WITH_NOTE = 212;

const DOCK_H = 84;
const SHUTTER = 76;
const RING = 6;

const useStyles = makeStyles((t) => ({
  zone: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: t.spacing.md,
    paddingHorizontal: t.spacing.lg,
    backgroundColor: t.colors.canvas,
    borderTopWidth: 1,
    borderTopColor: t.colors.border,
  },
  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: t.spacing.md,
    paddingHorizontal: 14,
    borderRadius: t.radii.card,
    backgroundColor: t.colors.unknownSoft,
  },
  noteText: { flex: 1 },
  dock: {
    position: "absolute",
    left: t.spacing.md,
    right: t.spacing.md,
    height: DOCK_H,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.dock,
    flexDirection: "row",
    alignItems: "center",
    ...t.shadows.dock,
  },
  side: {
    flex: 1,
    height: DOCK_H,
    borderRadius: t.radii.pill,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  middle: { width: 104, height: DOCK_H, alignItems: "center", justifyContent: "flex-start", top: -14 },
  ring: {
    width: SHUTTER + RING * 2,
    height: SHUTTER + RING * 2,
    margin: -RING,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.dock,
    alignItems: "center",
    justifyContent: "center",
    ...t.shadows.shutter,
  },
  shutter: {
    width: SHUTTER,
    height: SHUTTER,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  shutterOff: { backgroundColor: t.colors.dock, borderWidth: 2, borderColor: t.colors.dockRing },
  shutterLabel: { marginTop: 2 },
  off: { opacity: 0.5 },
}));

function SideButton({ action }: { action: DockAction }) {
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  return (
    <Pressable
      onPress={action.onPress}
      disabled={action.disabled}
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityState={{ disabled: !!action.disabled }}
      testID={action.testID}
      style={({ pressed }) => [styles.side, !action.disabled && press(pressed)]}
    >
      <View style={action.disabled ? styles.off : undefined}>
        <Icon name={action.symbol} size={26} color={theme.colors.onDock} />
      </View>
      <AppText
        variant="captionStrong"
        colorValue={theme.colors.onDock}
        numberOfLines={1}
        style={action.disabled ? styles.off : undefined}
      >
        {action.label}
      </AppText>
    </Pressable>
  );
}

/**
 * Floating dock for Home (DESIGN.md "Dock"): dark pill with two side actions and the shutter
 * raised 14 px above it inside a 6 px dock-coloured ring. Sits above the home indicator.
 */
export default function Dock({
  onShutter,
  shutterLabel,
  shutterSymbol = "camera",
  shutterDisabled,
  left,
  right,
  accessibilityLabel,
  note,
  style,
  testID = "dock",
}: DockProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const press = usePressFeedback();
  const bottom = insets.bottom + 14;

  const shutter = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    onShutter();
  };

  return (
    <>
      {note ? (
        <View style={[styles.zone, { paddingBottom: bottom + DOCK_H + 28 }]} testID={`${testID}-note`}>
          <View style={styles.note} accessible accessibilityRole="text">
            <Icon name="offline" size={22} color={theme.colors.unknown} />
            <AppText variant="bodySmall" style={styles.noteText}>
              {note}
            </AppText>
          </View>
        </View>
      ) : null}
      <View
        style={[styles.dock, { bottom }, style]}
        accessibilityRole="toolbar"
        accessibilityLabel={accessibilityLabel}
        testID={testID}
      >
        <SideButton action={left} />
        <Pressable
          onPress={shutter}
          disabled={shutterDisabled}
          accessibilityRole="button"
          accessibilityLabel={shutterLabel}
          accessibilityState={{ disabled: !!shutterDisabled }}
          testID={`${testID}-shutter`}
          style={({ pressed }) => [styles.middle, !shutterDisabled && press(pressed)]}
        >
          <View style={styles.ring}>
            <View style={[styles.shutter, shutterDisabled && styles.shutterOff]}>
              <View style={shutterDisabled ? styles.off : undefined}>
                <Icon
                  name={shutterSymbol}
                  size={32}
                  color={shutterDisabled ? theme.colors.onDock : theme.colors.onAccent}
                />
              </View>
            </View>
          </View>
          <AppText
            variant="captionStrong"
            colorValue={theme.colors.onDock}
            numberOfLines={1}
            style={[styles.shutterLabel, shutterDisabled && styles.off]}
          >
            {shutterLabel}
          </AppText>
        </Pressable>
        <SideButton action={right} />
      </View>
    </>
  );
}
