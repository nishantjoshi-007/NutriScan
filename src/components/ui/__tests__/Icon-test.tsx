import React from "react";
import { processColor } from "react-native";
import { render } from "@testing-library/react-native";
import { ThemeProvider } from "../../../theme/ThemeProvider";
import { lightTheme } from "../../../theme/theme";
import { BrandMark, ICON_NAMES, Icon } from "../index";
import { ICON_PATHS, MARK_DEF } from "../icons/paths";

const wrap = (ui: React.ReactElement) => <ThemeProvider>{ui}</ThemeProvider>;

/** react-native-svg converts colours to ARGB integers before they reach the native view. */
const argb = (colour: string) => String(processColor(colour));

async function tree(ui: React.ReactElement): Promise<string> {
  const { toJSON } = await render(wrap(ui));
  return JSON.stringify(toJSON());
}

describe("Icon", () => {
  test("registry and ICON_NAMES agree and are non-empty", () => {
    expect(ICON_NAMES.length).toBeGreaterThan(19);
    expect([...ICON_NAMES].sort()).toEqual(Object.keys(ICON_PATHS).sort());
    expect(Object.isFrozen(ICON_PATHS)).toBe(true);
  });

  test.each(ICON_NAMES)("%s renders", async (name) => {
    const json = await tree(<Icon name={name} />);
    expect(json).toContain("RNSVGSvgView");
  });

  test("colour replaces currentColor and defaults to the theme ink", async () => {
    expect(await tree(<Icon name="camera" color="#123456" />)).toContain(argb("#123456"));
    const dflt = await tree(<Icon name="camera" />);
    expect(dflt).toContain(argb(lightTheme.colors.ink));
  });

  test("strokeWidth override reaches the svg", async () => {
    const json = await tree(<Icon name="check" strokeWidth={3.5} />);
    expect(json).toContain("3.5");
  });

  test("decorative icons are hidden from screen readers", async () => {
    const { toJSON } = await render(wrap(<Icon name="check" />));
    const root = toJSON() as { props: Record<string, unknown> };
    expect(root.props.accessibilityElementsHidden).toBe(true);
    expect(root.props.importantForAccessibility).toBe("no-hide-descendants");
    expect(root.props.accessibilityRole).toBeUndefined();
  });

  test("labelled icons are images with the label", async () => {
    const { toJSON } = await render(wrap(<Icon name="check" accessibilityLabel="Safe" />));
    const root = toJSON() as { props: Record<string, unknown> };
    expect(root.props.accessibilityRole).toBe("image");
    expect(root.props.accessibilityLabel).toBe("Safe");
    expect(root.props.accessibilityElementsHidden).toBeUndefined();
  });
});

describe("BrandMark", () => {
  test("full-colour mode renders the gradient", async () => {
    const json = await tree(<BrandMark size={64} />);
    expect(json).toContain("RNSVGLinearGradient");
    expect(json).toContain("brushRef");
    expect(MARK_DEF.gradient.stops).toHaveLength(2);
  });

  test("mono mode is flat in the given colour", async () => {
    const json = await tree(<BrandMark mono="#222222" />);
    expect(json).not.toContain("RNSVGLinearGradient");
    expect(json).toContain(argb("#222222"));
    for (const stop of MARK_DEF.gradient.stops) expect(json).not.toContain(argb(stop.color));
  });
});
