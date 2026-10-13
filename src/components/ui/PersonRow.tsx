import React from "react";
import { Pressable, StyleProp, View, ViewStyle } from "react-native";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";
import { Icon } from "./Icon";
import { Avatar } from "./PersonChip";
import { usePressFeedback } from "./press";

export interface PersonRowProps {
  /** The person's name, or the action's words for `kind="add"`. */
  title: string;
  /** Muted second line ("Now showing"). */
  subtitle?: string;
  /** person = avatar + name; add = plus well + "Add person". */
  kind?: "person" | "add";
  /** check = the switcher's selected mark (shown when `selected`); next = a chevron to another screen. */
  trailing?: "check" | "next" | "none";
  selected?: boolean;
  onPress?: () => void;
  /** Spoken label; defaults to the title (and subtitle). */
  accessibilityLabel?: string;
  /** A control beside the row (the switcher's edit button); kept outside the pressable row. */
  accessory?: React.ReactNode;
  /** Draws the hairline above the row (every row but the first in a list card). */
  divided?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  wrap: { flexDirection: "row", alignItems: "center" },
  withAccessory: { paddingRight: t.spacing.sm },
  divided: { borderTopWidth: 1, borderTopColor: t.colors.border },
  row: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.md,
    paddingVertical: t.spacing.md,
    paddingLeft: 14,
    paddingRight: 6,
    minHeight: 68,
  },
  rowPressed: { backgroundColor: t.colors.surfaceAlt },
  texts: { flex: 1, minWidth: 0 },
  plus: {
    width: 40,
    height: 40,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  hidden: { opacity: 0 },
}));

/**
 * One row of a people list card (people.html `.p-row`): avatar, name, optional muted line and a
 * check or chevron. Used by the person switcher sheet and the Settings people list.
 */
export default function PersonRow({
  title,
  subtitle,
  kind = "person",
  trailing = "none",
  selected,
  onPress,
  accessibilityLabel,
  accessory,
  divided,
  style,
  testID,
}: PersonRowProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  return (
    <View style={[styles.wrap, !!accessory && styles.withAccessory, divided && styles.divided, style]}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
        accessibilityState={trailing === "check" ? { selected: !!selected } : undefined}
        testID={testID}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed, press(pressed)]}
      >
        {kind === "add" ? (
          <View style={styles.plus}>
            <Icon name="plus" size={22} color={theme.colors.accentInk} />
          </View>
        ) : (
          <Avatar name={title} size={40} />
        )}
        <View style={styles.texts}>
          <AppText variant="personName" numberOfLines={2}>
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="bodySmall" color="inkMuted" numberOfLines={2}>
              {subtitle}
            </AppText>
          ) : null}
        </View>
        {trailing === "check" ? (
          <Icon
            name="check"
            size={22}
            strokeWidth={2.4}
            color={theme.colors.accentInk}
            style={selected ? undefined : styles.hidden}
          />
        ) : trailing === "next" ? (
          <Icon name="next" size={20} color={theme.colors.inkMuted} />
        ) : null}
      </Pressable>
      {accessory}
    </View>
  );
}
