import type React from "react";
import { Circle, Ellipse, Line, Path, Polygon, Polyline, Rect } from "react-native-svg";
import type { IconElement, IconTag } from "./paths";

export const PRIMITIVES: Record<IconTag, React.ComponentType<Record<string, unknown>>> = {
  path: Path,
  circle: Circle,
  ellipse: Ellipse,
  rect: Rect,
  line: Line,
  polyline: Polyline,
  polygon: Polygon,
};

/** Props for one primitive, mapping each paint through `paint` (default: currentColor -> color). */
export function primitiveProps(
  element: IconElement,
  paint: (value: string, key: string) => string
): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(element.attrs)) {
    props[key] = key === "fill" || key === "stroke" ? paint(value, key) : value;
  }
  return props;
}
