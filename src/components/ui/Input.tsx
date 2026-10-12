import React from "react";
import { StyleProp, TextInput, TextInputProps, View, ViewStyle } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

export interface InputProps extends Omit<TextInputProps, "style"> {
  label?: string;
  /** Error message; sets the danger border and is announced as an alert. */
  error?: string | null;
  hint?: string;
  icon?: IoniconName;
  /** Trailing content (unit label, clear button). */
  right?: React.ReactNode;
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
    borderRadius: t.radii.md,
    paddingHorizontal: t.spacing.lg,
    minHeight: 48,
  },
  lg: { minHeight: 56 },
  multiline: { alignItems: "flex-start", paddingVertical: t.spacing.md, minHeight: 120 },
  error: { borderColor: t.colors.danger },
  input: { flex: 1, ...t.typography.body, color: t.colors.ink, paddingVertical: t.spacing.sm },
  inputLg: { ...t.typography.subheading },
}));

export default function Input({
  label,
  error,
  hint,
  icon,
  right,
  size = "md",
  containerStyle,
  multiline,
  ...rest
}: InputProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  return (
    <View style={[styles.wrap, containerStyle]}>
      {label ? (
        <AppText variant="label" color="inkSecondary">
          {label}
        </AppText>
      ) : null}
      <View style={[styles.field, size === "lg" && styles.lg, multiline && styles.multiline, error && styles.error]}>
        {icon ? <Ionicons name={icon} size={20} color={theme.colors.inkMuted} /> : null}
        <TextInput
          {...rest}
          multiline={multiline}
          placeholderTextColor={theme.colors.inkMuted}
          accessibilityLabel={rest.accessibilityLabel ?? label ?? rest.placeholder}
          style={[styles.input, size === "lg" && styles.inputLg, multiline && { textAlignVertical: "top" as const }]}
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
