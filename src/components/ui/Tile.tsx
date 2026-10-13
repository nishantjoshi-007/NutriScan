import { Pressable, View } from "react-native";
import { makeStyles, useAppTheme } from "../../theme/ThemeProvider";
import { HIT_TARGET } from "../../theme/tokens";
import AppText from "./AppText";
import { Icon, type IconName } from "./Icon";
import { usePressFeedback } from "./press";

export interface TileProps {
  symbol: IconName;
  title: string;
  subtitle?: string;
  /** Full-width row (`.tile-wide`): icon well, title and line, a chevron. Home's History tile. */
  wide?: boolean;
  onPress: () => void;
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  tile: {
    flexGrow: 1,
    flexBasis: "45%",
    gap: 10,
    padding: 14,
    borderRadius: t.radii.card,
    backgroundColor: t.colors.surfaceAlt,
    minHeight: 118,
  },
  wide: { flexBasis: "100%", flexDirection: "row", alignItems: "center", gap: 14, minHeight: 84 },
  wideText: { flex: 1, minWidth: 0 },
  well: {
    width: HIT_TARGET,
    height: HIT_TARGET,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
}));

/**
 * Home tile (`.tile`): sage, white round icon well, title and an optional line. Lay out in a wrapping
 * row; `wide` takes the whole row with a chevron at the end.
 */
export default function Tile({ symbol, title, subtitle, wide, onPress, testID }: TileProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle].filter(Boolean).join(". ")}
      testID={testID}
      style={({ pressed }) => [styles.tile, wide && styles.wide, press(pressed)]}
    >
      <View style={styles.well}>
        <Icon name={symbol} size={24} color={theme.colors.accentInk} />
      </View>
      <View style={wide ? styles.wideText : undefined}>
        <AppText variant="tileTitle">{title}</AppText>
        {subtitle ? (
          <AppText variant="caption" color="inkMuted">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {wide ? <Icon name="next" size={24} color={theme.colors.inkMuted} /> : null}
    </Pressable>
  );
}
