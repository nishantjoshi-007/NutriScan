import React, { useId } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Stop } from "react-native-svg";
import { MARK_DEF } from "./icons/paths";
import { PRIMITIVES, primitiveProps } from "./icons/primitives";

export interface BrandMarkProps {
  size?: number;
  /** Flat single-colour version: no tile, no gradient, no leaf vein. */
  mono?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

const SOURCE_GRADIENT = "url(#g-mark)";

// The mark is fixed artwork: its gradient stops and tile colours live in the generated
// icons/paths.ts (from the prototype sprite), not in theme tokens, so this file has no colour literals.
const TILE = MARK_DEF.elements[0]?.attrs.fill;

export function BrandMark({ size = 48, mono, style, accessibilityLabel }: BrandMarkProps) {
  const gradientId = `g-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { gradient } = MARK_DEF;
  const labelled = accessibilityLabel !== undefined && accessibilityLabel !== "";

  const paint = (value: string): string => {
    if (value === "none") return value;
    if (mono !== undefined) return mono;
    return value === SOURCE_GRADIENT ? `url(#${gradientId})` : value;
  };

  const elements = MARK_DEF.elements.filter((element) => {
    if (mono === undefined) return true;
    // Drop the background tile and the tile-coloured vein, which would vanish on a flat fill.
    return element.attrs.fill !== TILE && element.attrs.stroke !== TILE;
  });

  return (
    <Svg
      width={size}
      height={size}
      viewBox={MARK_DEF.viewBox}
      style={style}
      {...(labelled
        ? { accessible: true, accessibilityRole: "image" as const, accessibilityLabel }
        : {
            accessible: false,
            accessibilityElementsHidden: true,
            importantForAccessibility: "no-hide-descendants" as const,
          })}
    >
      {mono === undefined ? (
        <Defs>
          <LinearGradient id={gradientId} x1={gradient.x1} y1={gradient.y1} x2={gradient.x2} y2={gradient.y2}>
            {gradient.stops.map((stop) => (
              <Stop key={stop.offset} offset={stop.offset} stopColor={stop.color} />
            ))}
          </LinearGradient>
        </Defs>
      ) : null}
      {elements.map((element, index) => {
        const Primitive = PRIMITIVES[element.tag];
        return <Primitive key={index} {...primitiveProps(element, paint)} />;
      })}
    </Svg>
  );
}
