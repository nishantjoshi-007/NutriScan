import React from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import AppText from "./AppText";
import { Icon, type IconName } from "./Icon";

/** Where the numbers come from. Not a verdict, so never the state colours. */
export type SourceKind = "verified" | "estimate" | "label";

export interface SourceLineProps {
  kind: SourceKind;
  /** Overrides the default line ("Verified numbers, from a household recipe"). */
  text?: string;
  /** Muted sentence under the line (`.est-note`), e.g. why this is only an estimate. */
  note?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const SYMBOL: Record<SourceKind, IconName> = { verified: "verified", estimate: "estimate", label: "package" };

const useStyles = makeStyles((t) => ({
  line: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, marginTop: t.spacing.md },
  estimate: {
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: t.colors.borderStrong,
    borderRadius: t.radii.tag,
    paddingVertical: t.spacing.sm,
    paddingHorizontal: 10,
  },
  text: { flex: 1 },
  note: { marginTop: t.spacing.sm },
}));

/**
 * Source line (DESIGN.md): verified = accent-ink text with a seal; estimate = dashed box, ink-2
 * text, optional muted note; label = ink-2 with a package icon. Always icon + words.
 */
export default function SourceLine({ kind, text, note, style, testID }: SourceLineProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const color = kind === "verified" ? theme.colors.accentInk : theme.colors.inkSecondary;
  return (
    <View style={style} testID={testID}>
      <View style={[styles.line, kind === "estimate" && styles.estimate]} accessible accessibilityRole="text">
        <Icon name={SYMBOL[kind]} size={22} color={color} />
        <AppText variant="label" colorValue={color} style={styles.text}>
          {text ?? t(`kit.source.${kind}`)}
        </AppText>
      </View>
      {note ? (
        <AppText variant="bodySmall" color="inkMuted" style={styles.note}>
          {note}
        </AppText>
      ) : null}
    </View>
  );
}
