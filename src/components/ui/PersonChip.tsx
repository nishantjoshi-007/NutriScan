import React from "react";
import { Pressable, StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";
import AppText from "./AppText";
import { usePressFeedback } from "./press";

export interface AvatarProps {
  /** Shown letter; defaults to the first character of `name`. */
  initial?: string;
  name: string;
  /** 32 in the usual-day card, 34 in the person chip, 40 in the people list. */
  size?: number;
  style?: StyleProp<ViewStyle>;
}

const useStyles = makeStyles((t) => ({
  avatar: {
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  chip: {
    width: HIT_TARGET,
    height: HIT_TARGET,
    borderRadius: t.radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  chipPressed: { backgroundColor: t.colors.surfaceAlt },
}));

/** Round initial on the primary fill (`.avatar`). Decorative: the control around it carries the name. */
export function Avatar({ initial, name, size = 32, style }: AvatarProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const letter = (initial ?? Array.from(name.trim())[0] ?? "?").toLocaleUpperCase();
  const fontSize = Math.max(14, Math.round(size * 0.5));
  return (
    <View
      style={[styles.avatar, { width: size, height: size }, style]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <AppText
        variant="personName"
        colorValue={theme.colors.onAccent}
        style={{ fontSize, lineHeight: Math.round(fontSize * 1.25), letterSpacing: 0 }}
      >
        {letter}
      </AppText>
    </View>
  );
}

export interface PersonChipProps {
  /** Whose numbers are shown. */
  name: string;
  initial?: string;
  /** Opens the person switcher. */
  onPress: () => void;
  testID?: string;
}

/** Avatar-only person control for result bars (`.person-chip`): 44 px target, spoken "Change person. Now: …". */
export default function PersonChip({ name, initial, onPress, testID }: PersonChipProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const press = usePressFeedback();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t("kit.person.change", { name })}
      testID={testID}
      style={({ pressed }) => [styles.chip, pressed && styles.chipPressed, press(pressed)]}
    >
      <Avatar name={name} initial={initial} size={34} />
    </Pressable>
  );
}
