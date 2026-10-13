import React, { useState } from "react";
import { StyleProp, TextInput, TextInputProps, View, ViewStyle } from "react-native";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";
import { Icon, type IconName } from "./Icon";

export interface InputProps extends Omit<TextInputProps, "style"> {
  label?: string;
  /** Error message; sets the danger border and is announced as an alert. */
  error?: string | null;
  hint?: string;
  /** Kit icon at the start of the field (the search variant defaults to the search glyph). */
  symbol?: IconName;
  /** Trailing content (unit label, clear button). */
  right?: React.ReactNode;
  /**
   * field = 10 px box (forms); search = pill with a line-strong ring that turns accent on focus and a
   * sage fill when not editable (recipes.html `.search`, text.html `.ask`).
   */
  variant?: "field" | "search";
  /** field: 48 / 56 px. search: 52 px, or the 62 px raised "What are you eating?" field. */
  size?: "md" | "lg";
  containerStyle?: StyleProp<ViewStyle>;
}

const useStyles = makeStyles((t) => ({
  wrap: { gap: t.spacing.xs },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.sm,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
    borderRadius: t.radii.tag,
    paddingHorizontal: t.spacing.lg,
    minHeight: 48,
  },
  lg: { minHeight: 56 },
  multiline: { alignItems: "flex-start", paddingVertical: t.spacing.md, minHeight: 120 },
  error: { borderColor: t.colors.danger },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.sm,
    backgroundColor: t.colors.surface,
    borderRadius: t.radii.pill,
    minHeight: 52,
    paddingLeft: t.spacing.lg,
    paddingRight: 4,
  },
  searchLg: { minHeight: 62, gap: 10, paddingLeft: 18, paddingRight: 9 },
  searchOff: { backgroundColor: t.colors.surfaceAlt },
  input: { flex: 1, ...t.typography.body, color: t.colors.ink, paddingVertical: t.spacing.sm },
  inputSearch: { ...t.typography.bodyLarge },
  inputLg: { ...t.typography.subheading },
  inputOff: { color: t.colors.inkMuted },
}));

export default function Input({
  label,
  error,
  hint,
  symbol,
  right,
  variant = "field",
  size = "md",
  containerStyle,
  multiline,
  onFocus,
  onBlur,
  ...rest
}: InputProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const search = variant === "search";
  const off = rest.editable === false;
  const icon = symbol ?? (search ? "search" : undefined);

  // The search ring is an inset shadow, so focus thickens it without moving the text.
  let box: StyleProp<ViewStyle>;
  if (search) {
    const ring = off
      ? null
      : `inset 0px 0px 0px ${focused ? 2.5 : 1.5}px ${focused ? theme.colors.accentBright : theme.colors.borderStrong}`;
    const lift = size === "lg" && !off ? theme.shadows.card.boxShadow : null;
    const shadow = [ring, lift].filter(Boolean).join(", ");
    box = [
      styles.search,
      size === "lg" && styles.searchLg,
      off && styles.searchOff,
      shadow ? { boxShadow: shadow } : null,
    ];
  } else {
    box = [styles.field, size === "lg" && styles.lg, multiline && styles.multiline, error && styles.error];
  }

  return (
    <View style={[styles.wrap, containerStyle]}>
      {label ? (
        <AppText variant="label" color="inkSecondary">
          {label}
        </AppText>
      ) : null}
      <View style={box}>
        {icon ? <Icon name={icon} size={20} color={theme.colors.inkMuted} /> : null}
        <TextInput
          {...rest}
          multiline={multiline}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          placeholderTextColor={theme.colors.inkMuted}
          accessibilityLabel={rest.accessibilityLabel ?? label ?? rest.placeholder}
          style={[
            styles.input,
            search && styles.inputSearch,
            size === "lg" && styles.inputLg,
            off && search && styles.inputOff,
            multiline && { textAlignVertical: "top" as const },
          ]}
        />
        {right}
      </View>
      {error ? (
        <AppText variant="caption" color="danger" accessibilityRole="alert">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" color="inkMuted">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}
