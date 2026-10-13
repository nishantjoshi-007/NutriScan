import React from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Svg from "react-native-svg";
import { useAppTheme } from "../../theme/ThemeProvider";
import { ICON_DEFAULTS, ICON_PATHS, type IconName } from "./icons/paths";
import { PRIMITIVES, primitiveProps } from "./icons/primitives";

export type { IconName };

export const ICON_NAMES = Object.keys(ICON_PATHS) as IconName[];

export interface IconProps {
  name: IconName;
  /** Rendered width and height in dp. */
  size?: number;
  /** Replaces currentColor (stroke and fill). Defaults to the theme's primary ink colour. */
  color?: string;
  /** Overrides the source stroke width (2 unless the symbol says otherwise). */
  strokeWidth?: number;
  /** Set for meaningful icons; omit for decorative ones so screen readers skip them. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function Icon({ name, size = 24, color, strokeWidth, accessibilityLabel, style }: IconProps) {
  const theme = useAppTheme();
  const tint = color ?? theme.colors.ink;
  const def = ICON_PATHS[name];
  const labelled = accessibilityLabel !== undefined && accessibilityLabel !== "";

  return (
    <Svg
      width={size}
      height={size}
      viewBox={def.viewBox}
      fill="none"
      stroke={tint}
      strokeWidth={strokeWidth ?? ICON_DEFAULTS.strokeWidth}
      strokeLinecap={ICON_DEFAULTS.strokeLinecap}
      strokeLinejoin={ICON_DEFAULTS.strokeLinejoin}
      style={style}
      {...(labelled
        ? { accessible: true, accessibilityRole: "image" as const, accessibilityLabel }
        : {
            accessible: false,
            accessibilityElementsHidden: true,
            importantForAccessibility: "no-hide-descendants" as const,
          })}
    >
      {def.elements.map((element, index) => {
        const Primitive = PRIMITIVES[element.tag];
        return <Primitive key={index} {...primitiveProps(element, (v) => (v === "currentColor" ? tint : v))} />;
      })}
    </Svg>
  );
}
