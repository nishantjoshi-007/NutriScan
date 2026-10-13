import React from "react";
import { Text } from "react-native";
import { render } from "@testing-library/react-native";
import { ThemeProvider, makeStyles, useAppTheme } from "../ThemeProvider";
import { darkTheme, lightTheme } from "../theme";
import { toneColors, type Tone } from "../tones";
import {
  FONT_WEIGHTS,
  NUMERIC_VARIANTS,
  darkPalette,
  fontStyle,
  gujaratiTypography,
  lightPalette,
  radii,
  snapWeight,
  typography,
  type TypeVariant,
} from "../tokens";

const useStyles = makeStyles((t) => ({
  label: { color: t.colors.ink, fontSize: t.typography.body.fontSize },
}));

function Probe() {
  const theme = useAppTheme();
  const styles = useStyles();
  return (
    <Text style={styles.label} testID="probe">
      {theme.scheme}
    </Text>
  );
}

const flat = (style: unknown) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

describe("theme tokens (DESIGN.md / kit.css)", () => {
  test("light and dark expose the same semantic keys, palettes and shadows", () => {
    expect(Object.keys(darkTheme.colors).sort()).toEqual(Object.keys(lightTheme.colors).sort());
    expect(Object.keys(darkPalette).sort()).toEqual(Object.keys(lightPalette).sort());
    expect(Object.keys(darkTheme.shadows).sort()).toEqual(Object.keys(lightTheme.shadows).sort());
  });

  test("the emerald accent fills with white text; the bright accent is the portion / focus colour", () => {
    expect(lightTheme.colors.accent).toBe("#13793B");
    expect(lightTheme.colors.onAccent).toBe("#FFFFFF");
    expect(lightTheme.colors.accentBright).toBe("#1FA34E");
    expect(lightTheme.colors.fillPortion).toBe("#1FA34E");
    expect(lightTheme.colors.focus).toBe("#1FA34E");
    expect(darkTheme.colors.accent).toBe("#1B7340");
    expect(darkTheme.colors.accentBright).toBe("#3DBE68");
  });

  test("paper canvas, sage surfaces and the usual-day fill match the role table", () => {
    expect(lightTheme.colors.canvas).toBe("#FAF8F4");
    expect(darkTheme.colors.canvas).toBe("#161613");
    expect(lightTheme.colors.surfaceAlt).toBe("#EEF1E9");
    expect(darkTheme.colors.surfaceAlt).toBe("#20241E");
    expect(lightTheme.colors.fillUsual).toBe("#9CC4A6");
    expect(darkTheme.colors.fillUsual).toBe("#3E6E4B");
    expect(lightTheme.colors.ink).not.toBe("#000000");
  });

  test("no blue anywhere: info is the neutral notice", () => {
    expect(toneColors(lightTheme, "info").bg).toBe(lightPalette.unknownBg);
    expect(toneColors(darkTheme, "info").bg).toBe(darkPalette.unknownBg);
  });

  test("every tone resolves to five colours in both schemes", () => {
    const tones: Tone[] = ["neutral", "success", "warning", "danger", "info", "accent"];
    for (const theme of [lightTheme, darkTheme]) {
      for (const tone of tones) {
        const c = toneColors(theme, tone);
        for (const v of [c.fg, c.bg, c.ink, c.solid, c.onSolid]) expect(v).toMatch(/^#[0-9A-F]{6}$/i);
      }
    }
  });

  test("shapes: containers 22, controls pills, tags 10", () => {
    expect(radii.card).toBe(22);
    expect(radii.lg).toBe(22);
    expect(radii.pill).toBe(999);
    expect(radii.tag).toBe(10);
  });

  test("shadows are two-layer boxShadow strings; dark uses black", () => {
    expect(lightTheme.shadows.card.boxShadow.split("),").length).toBe(2);
    expect(lightTheme.shadows.card.boxShadow).toContain("rgba(48,42,22,0.08)");
    expect(darkTheme.shadows.card.boxShadow).toContain("rgba(0,0,0,0.35)");
    expect(lightTheme.shadows.md).toEqual(lightTheme.shadows.card);
  });
});

describe("type", () => {
  test("no type size below the 12 pt floor, in either script", () => {
    for (const style of [...Object.values(typography), ...Object.values(gujaratiTypography)]) {
      expect(style.fontSize).toBeGreaterThanOrEqual(12);
    }
  });

  test("fontStyle: PostScript name on iOS, family + weight on Android", () => {
    expect(fontStyle("Figtree", 600, "ios")).toEqual({ fontFamily: "Figtree-SemiBold" });
    expect(fontStyle("BricolageDisplay", 800, "ios")).toEqual({ fontFamily: "BricolageDisplay-ExtraBold" });
    expect(fontStyle("NotoSansGujarati", 400, "ios")).toEqual({ fontFamily: "NotoSansGujarati-Regular" });
    expect(fontStyle("Figtree", 600, "android")).toEqual({ fontFamily: "Figtree", fontWeight: "600" });
    expect(fontStyle("BricolageText", 800, "android")).toEqual({ fontFamily: "BricolageText", fontWeight: "800" });
  });

  test("weights snap to a shipped cut (no 650, no Gujarati 800)", () => {
    expect(snapWeight("Figtree", 650)).toBe(700);
    expect(snapWeight("Figtree", 800)).toBe(700);
    expect(snapWeight("NotoSansGujarati", 800)).toBe(700);
    expect(snapWeight("BricolageDisplay", 600)).toBe(700);
    for (const [family, weights] of Object.entries(FONT_WEIGHTS)) {
      for (const w of weights) expect(snapWeight(family as keyof typeof FONT_WEIGHTS, w)).toBe(w);
    }
  });

  test("DESIGN.md roles: Bricolage for display and headings, Figtree for text", () => {
    expect(typography.dishName.fontSize).toBe(56);
    expect(typography.dishName.fontFamily).toMatch(/^BricolageDisplay/);
    expect(typography.headline.fontSize).toBe(46);
    expect(typography.verdict.fontSize).toBe(32);
    expect(typography.section.fontFamily).toMatch(/^BricolageText/);
    expect(typography.body.fontFamily).toMatch(/^Figtree/);
    expect(typography.label.fontSize).toBe(15);
  });

  test("Gujarati: Noto Sans Gujarati, tracking 0, leading × 1.25", () => {
    const latin: TypeVariant[] = ["body", "dishName", "verdict", "section", "label"];
    for (const v of latin) {
      expect(gujaratiTypography[v].fontFamily).toMatch(/^NotoSansGujarati/);
      expect(gujaratiTypography[v].letterSpacing).toBe(0);
      expect(gujaratiTypography[v].lineHeight).toBe(Math.round(typography[v].lineHeight * 1.25));
    }
    expect(gujaratiTypography.dishName.lineHeight).toBe(69);
  });

  test("numbers stay Latin with tabular figures, even in Gujarati", () => {
    expect(NUMERIC_VARIANTS).toEqual(expect.arrayContaining(["headline", "gaugeValue", "numeric"]));
    for (const v of NUMERIC_VARIANTS) {
      expect(gujaratiTypography[v]).toEqual(typography[v]);
      expect(typography[v].fontVariant).toEqual(["tabular-nums"]);
      expect(typography[v].fontFamily).not.toMatch(/Gujarati/);
    }
  });
});

describe("ThemeProvider basics", () => {
  test("useAppTheme defaults to light and makeStyles resolves tokens", async () => {
    const screen = await render(<Probe />);
    const node = screen.getByTestId("probe");
    expect(node.props.children).toBe("light");
    expect(flat(node.props.style).color).toBe(lightTheme.colors.ink);
    expect(flat(node.props.style).fontSize).toBe(16);
  });

  test("forcedScheme switches the subtree; the Phase 6 `theme` prop still works", async () => {
    const forced = await render(
      <ThemeProvider forcedScheme="dark">
        <Probe />
      </ThemeProvider>
    );
    expect(forced.getByTestId("probe").props.children).toBe("dark");
    expect(flat(forced.getByTestId("probe").props.style).color).toBe(darkTheme.colors.ink);
    const legacy = await render(
      <ThemeProvider theme={darkTheme}>
        <Probe />
      </ThemeProvider>
    );
    expect(legacy.getByTestId("probe").props.children).toBe("dark");
  });
});
