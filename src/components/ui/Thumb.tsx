import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { makeStyles, useAppTheme, useReduceMotion } from "../../theme/ThemeProvider";
import { Icon, type IconName } from "./Icon";
import { Skeleton } from "./States";

export interface ThumbProps {
  /** Picture to show (a photo on disk, a cached generated image). */
  uri?: string | null;
  /** Square size; 56 for a photo beside a title, 76 in the recipe list. */
  size?: number;
  /** A picture may still come: a skeleton holds the place. */
  pending?: boolean;
  /** Drawn when there is no picture and none is coming. */
  fallback?: IconName;
  /** On the image itself (present only when there is a picture). */
  testID?: string;
}

const useStyles = makeStyles((t) => ({
  well: {
    borderRadius: t.radii.tag,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
}));

/**
 * Picture thumbnail (`.thumb`, recipes `.rc` thumb), decorative. A skeleton sits under the picture
 * while it loads and stands in while one may still come; without either, the fallback symbol.
 */
export default function Thumb({ uri, size = 56, pending = false, fallback, testID }: ThumbProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const skeleton = <Skeleton inCard radius={theme.radii.tag} width={size} height={size} />;
  return (
    <View
      style={[styles.well, { width: size, height: size }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {uri ? (
        <>
          <View style={StyleSheet.absoluteFill}>{skeleton}</View>
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={reduceMotion ? null : 200}
            recyclingKey={uri}
            accessible={false}
            testID={testID}
          />
        </>
      ) : pending ? (
        skeleton
      ) : fallback ? (
        <Icon name={fallback} size={Math.round(size * 0.42)} strokeWidth={1.8} color={theme.colors.accentInk} />
      ) : null}
    </View>
  );
}
