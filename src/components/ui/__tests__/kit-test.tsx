/**
 * Phase 11 kit: every new or restyled component rendered in light, dark and Gujarati. Checks the
 * spoken labels, the theme colours per scheme, and that no state is shown by colour alone (each
 * status carries words and an icon).
 */
import React from "react";
import * as Haptics from "expo-haptics";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "../../../i18n/i18n";
import { ThemeProvider, type ResolvedScheme } from "../../../theme/ThemeProvider";
import { darkTheme, lightTheme, type AppTheme } from "../../../theme/theme";
import { toneColors } from "../../../theme/tones";
import { fitsUsualDay, type DayAmounts } from "../../../utils/verdict";
import {
  AppText,
  BandTag,
  Button,
  Card,
  Chip,
  Dock,
  EmptyState,
  ErrorState,
  Gauge,
  GaugeLegend,
  IconButton,
  Input,
  LanguageToggle,
  ListRow,
  LoadingState,
  Notice,
  NutrientCard,
  OfflineBanner,
  ScreenHeader,
  Segmented,
  SourceLine,
  SourceTag,
  ThemeModePicker,
  Thumb,
  ThemeToggle,
  Tile,
  BackButton,
  Toggle,
  VerdictBlock,
} from "../index";

jest.mock("expo-image", () => {
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  const ReactModule = jest.requireActual<typeof import("react")>("react");
  return { __esModule: true, Image: (props: Record<string, unknown>) => ReactModule.createElement(View, props) };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

let mockOnline = true;
jest.mock("../../../network/NetworkProvider", () => ({ useIsOnline: () => mockOnline }));

type Case = { scheme: ResolvedScheme; lang: "en" | "gu"; theme: AppTheme };
const CASES: Case[] = [
  { scheme: "light", lang: "en", theme: lightTheme },
  { scheme: "dark", lang: "en", theme: darkTheme },
  { scheme: "dark", lang: "gu", theme: darkTheme },
];

const flat = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(Infinity).filter((s) => s && typeof s === "object"));

/** Number of kit icons (react-native-svg roots) under a node. */
function svgCount(json: unknown): number {
  return (JSON.stringify(json).match(/RNSVGSvgView/g) ?? []).length;
}

const USUAL: DayAmounts = { calories: 1400, potassium_mg: 1420, phosphorus_mg: 610, sodium_mg: 1560, protein_g: 34 };
const NOTHING: DayAmounts = { calories: 0, potassium_mg: 0, phosphorus_mg: 0, sodium_mg: 0, protein_g: 0 };
const UNSET: DayAmounts = { calories: null, potassium_mg: null, phosphorus_mg: null, sodium_mg: null, protein_g: null };
const PORTION: DayAmounts = { calories: 240, potassium_mg: 157, phosphorus_mg: 126, sodium_mg: 238, protein_g: 6.4 };

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe.each(CASES)("kit in $scheme / $lang", ({ scheme, lang, theme }) => {
  const t = (key: string, opts?: Record<string, unknown>) => i18n.t(key, opts) as string;
  const show = (ui: React.ReactElement) => render(<ThemeProvider forcedScheme={scheme}>{ui}</ThemeProvider>);

  beforeAll(async () => {
    await i18n.changeLanguage(lang);
  });

  beforeEach(() => {
    mockOnline = true;
  });

  test("AppText: Bricolage / Figtree in English, Noto Sans Gujarati in Gujarati; numbers stay Latin", async () => {
    const screen = await show(
      <>
        <AppText variant="body">body</AppText>
        <AppText variant="section">section</AppText>
        <AppText variant="headline">1,577</AppText>
        <AppText variant="label" latin>
          EN
        </AppText>
      </>
    );
    const body = flat(screen.getByText("body").props.style);
    const section = flat(screen.getByText("section").props.style);
    const headline = flat(screen.getByText("1,577").props.style);
    if (lang === "gu") {
      expect(body.fontFamily).toBe("NotoSansGujarati-Regular");
      expect(section.letterSpacing).toBe(0);
      expect(body.lineHeight).toBe(Math.round(23 * 1.25));
    } else {
      expect(body.fontFamily).toBe("Figtree-Regular");
      expect(section.fontFamily).toBe("BricolageText-Bold");
    }
    expect(body.color).toBe(theme.colors.ink);
    expect(headline.fontFamily).toBe("BricolageDisplay-ExtraBold");
    expect(headline.fontVariant).toEqual(["tabular-nums"]);
    expect(flat(screen.getByText("EN").props.style).fontFamily).toBe("Figtree-SemiBold");
  });

  test("Button: emerald pill with on-accent text, symbol icon, haptic, disabled is sage", async () => {
    const onPress = jest.fn();
    const haptic = jest.spyOn(Haptics, "impactAsync");
    const screen = await show(
      <>
        <Button label={t("common.save")} symbol="save" haptic onPress={onPress} />
        <Button label="off" disabled />
      </>
    );
    const save = screen.getByLabelText(t("common.save"));
    expect(flat(save.props.style).backgroundColor).toBe(theme.colors.accent);
    expect(flat(save.props.style).borderRadius).toBe(999);
    expect(flat(within(save).getByText(t("common.save")).props.style).color).toBe(theme.colors.onAccent);
    expect(svgCount(save)).toBe(1);
    await fireEvent.press(save);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalled();
    const off = screen.getByLabelText("off");
    expect(off.props.accessibilityState).toEqual({ disabled: true, busy: false });
    expect(flat(off.props.style).backgroundColor).toBe(theme.colors.surfaceAlt);
    expect(flat(within(off).getByText("off").props.style).color).toBe(theme.colors.inkMuted);
  });

  test("IconButton accepts a kit symbol; a `checked` button is a switch", async () => {
    const screen = await show(<IconButton symbol="moon" variant="surface" accessibilityLabel="Dark" checked={false} />);
    const btn = screen.getByLabelText("Dark");
    expect(btn.props.accessibilityRole).toBe("switch");
    expect(btn.props.accessibilityState.checked).toBe(false);
    expect(flat(btn.props.style).backgroundColor).toBe(theme.colors.surfaceAlt);
  });

  test("Chip and Segmented: selection is an ink fill and a spoken state", async () => {
    const onChange = jest.fn();
    const screen = await show(
      <>
        <Chip label="chip" selected />
        <Segmented
          accessibilityLabel={t("kitGallery.sample.portion")}
          value="b"
          onChange={onChange}
          options={[
            { value: "a", label: t("kitGallery.sample.p1") },
            { value: "b", label: t("kitGallery.sample.p2") },
          ]}
        />
      </>
    );
    const chip = screen.getByLabelText("chip");
    expect(chip.props.accessibilityState.selected).toBe(true);
    expect(flat(chip.props.style).backgroundColor).toBe(theme.colors.ink);
    const b = screen.getByLabelText(t("kitGallery.sample.p2"));
    expect(b.props.accessibilityState).toEqual({ selected: true });
    expect(flat(b.props.style).backgroundColor).toBe(theme.colors.ink);
    expect(flat(within(b).getByText(t("kitGallery.sample.p2")).props.style).color).toBe(theme.colors.onInk);
    await fireEvent.press(screen.getByLabelText(t("kitGallery.sample.p1")));
    expect(onChange).toHaveBeenCalledWith("a");
    expect(screen.getByLabelText(t("kitGallery.sample.portion")).props.accessibilityRole).toBe("radiogroup");
  });

  test("Segmented compact: pill is 38 px but the touch target is at least 44", async () => {
    const screen = await show(
      <Segmented
        compact
        testID="seg"
        accessibilityLabel="Language"
        value="a"
        onChange={jest.fn()}
        options={[
          { value: "a", label: "EN" },
          { value: "b", label: "GU" },
        ]}
      />
    );
    const pill = screen.getByTestId("seg-a");
    const height = flat(pill.props.style).height as number;
    const slop = pill.props.hitSlop as { top: number; bottom: number };
    expect(height).toBe(38);
    expect(height + slop.top + slop.bottom).toBeGreaterThanOrEqual(44);
  });

  test("Gauge numbers use the Latin tabular face in every language", async () => {
    const fit = fitsUsualDay({ usual: USUAL, portion: NOTHING }).potassium;
    const screen = await show(<Gauge testID="g" variant="usual" label={t("results.potassium")} unit="mg" fit={fit} />);
    const g = screen.getByTestId("g");
    const left = within(g).getByText("580");
    const of = within(g).getByText("2,000");
    for (const node of [left, of]) {
      expect(flat(node.props.style).fontFamily).not.toBe("NotoSansGujarati-Regular");
      expect(String(flat(node.props.style).fontFamily)).not.toMatch(/Gujarati/);
    }
    within(g).getByText(t("kit.gauge.left", { amount: "580" }));
    within(g).getByText(t("kit.gauge.of", { limit: "2,000", unit: t("common.units.mg") }));
  });

  test("Gauge over-by number is Latin too", async () => {
    const fit = fitsUsualDay({ usual: USUAL, portion: PORTION }).protein;
    const screen = await show(<Gauge testID="g" label={t("results.protein")} unit="g" fit={fit} />);
    const num = within(screen.getByTestId("g")).getByText("0.4");
    expect(String(flat(num.props.style).fontFamily)).not.toMatch(/Gujarati/);
  });

  test("Card: 22 px raised card with the shadow scale; tinted and dashed variants", async () => {
    const screen = await show(
      <>
        <Card testID="raised">
          <AppText>a</AppText>
        </Card>
        <Card testID="tone" tone="danger">
          <AppText>b</AppText>
        </Card>
        <Card testID="dashed" variant="dashed">
          <AppText>c</AppText>
        </Card>
      </>
    );
    const raised = flat(screen.getByTestId("raised").props.style);
    expect(raised.borderRadius).toBe(22);
    expect(raised.boxShadow).toBe(theme.shadows.card.boxShadow);
    expect(flat(screen.getByTestId("tone").props.style).backgroundColor).toBe(theme.colors.dangerSoft);
    expect(flat(screen.getByTestId("dashed").props.style).borderStyle).toBe("dashed");
  });

  test.each(["info", "warning", "danger", "success"] as const)("Notice %s: tint, icon and words", async (tone) => {
    const screen = await show(<Notice tone={tone} message="msg" testID="n" />);
    const box = screen.getByTestId("n");
    expect(flat(box.props.style).backgroundColor).toBe(toneColors(theme, tone).bg);
    expect(svgCount(box)).toBe(1);
    screen.getByText("msg");
    if (tone === "warning" || tone === "danger") screen.getByRole("alert");
  });

  test("OfflineBanner: the neutral strip with the offline icon, only when offline", async () => {
    mockOnline = false;
    const screen = await show(<OfflineBanner />);
    const banner = screen.getByTestId("offline-banner");
    expect(flat(banner.props.style).backgroundColor).toBe(theme.colors.unknownSoft);
    screen.getByText(t("common.offline"));
    expect(svgCount(banner)).toBe(1);
    mockOnline = true;
    const online = await show(<OfflineBanner />);
    expect(online.queryByTestId("offline-banner")).toBeNull();
  });

  test("States: skeletons announce loading; empty and error have one sentence and a way out", async () => {
    const onRetry = jest.fn();
    const onBack = jest.fn();
    const screen = await show(
      <>
        <LoadingState skeleton="rows" testID="sk" />
        <EmptyState inline title={t("kitGallery.sample.empty")} />
        <ErrorState message={t("kitGallery.sample.error")} onRetry={onRetry} onBack={onBack} />
      </>
    );
    const sk = screen.getByTestId("sk");
    expect(sk.props.accessibilityRole).toBe("progressbar");
    expect(sk.props.accessibilityLabel).toBe(t("common.loading"));
    expect(sk.props.accessibilityState).toEqual({ busy: true });
    screen.getByText(t("kitGallery.sample.empty"));
    screen.getByRole("alert");
    await fireEvent.press(screen.getByLabelText(t("common.retry")));
    await fireEvent.press(screen.getByLabelText(t("common.back")));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  test("SourceLine: verified, estimate (dashed) and label, each with an icon and words", async () => {
    const screen = await show(
      <>
        <SourceLine kind="verified" testID="v" />
        <SourceLine kind="estimate" note="rough" testID="e" />
        <SourceLine kind="label" testID="l" />
      </>
    );
    for (const [id, key] of [
      ["v", "kit.source.verified"],
      ["e", "kit.source.estimate"],
      ["l", "kit.source.label"],
    ]) {
      const node = screen.getByTestId(id);
      within(node).getByText(t(key));
      expect(svgCount(node)).toBe(1);
    }
    expect(flat(within(screen.getByTestId("v")).getByText(t("kit.source.verified")).props.style).color).toBe(
      theme.colors.accentInk
    );
    screen.getByText("rough");
  });

  test("AppText: digits inside a Gujarati sentence draw in the Latin face", async () => {
    const screen = await show(<AppText testID="s">{t("recipeDetails.serves", { count: 4 })}</AppText>);
    const sentence = screen.getByText(t("recipeDetails.serves", { count: 4 }));
    expect(sentence.props.testID).toBe("s");
    const digits = within(sentence).queryByText("4");
    if (lang === "gu") {
      expect(flat(sentence.props.style).fontFamily).toBe("NotoSansGujarati-Regular");
      expect(flat(digits?.props.style).fontFamily).toBe("Figtree-Regular");
    } else {
      expect(digits).toBeNull();
    }
  });

  test("BandTag and SourceTag: icon and words; a band tag can carry its own words", async () => {
    const screen = await show(
      <>
        <BandTag band="unknown" testID="b" />
        <BandTag band="low" label={t("recipeSearch.tag.low")} testID="r" />
        <SourceTag kind="verified" label={t("confirm.tagTable")} testID="s" />
      </>
    );
    within(screen.getByTestId("b")).getByText(t("kit.verdict.word.unknown"));
    within(screen.getByTestId("r")).getByText(t("recipeSearch.tag.low"));
    expect(flat(screen.getByTestId("r").props.style).backgroundColor).toBe(toneColors(theme, "success").bg);
    for (const id of ["b", "r", "s"]) expect(svgCount(screen.getByTestId(id))).toBe(1);
    expect(flat(screen.getByTestId("s").props.style).backgroundColor).toBe(theme.colors.surfaceAlt);
  });

  test("ListRow: a radio row reads as a checked radio; plain rows are buttons", async () => {
    const onPress = jest.fn();
    const screen = await show(
      <Card padding="none">
        <ListRow title="Chapati" subtitle="રોટલી" radio={{ checked: true }} onPress={onPress} testID="a" />
        <ListRow title="Dal" divided onPress={onPress} testID="b" />
      </Card>
    );
    expect(screen.getByRole("radio", { name: "Chapati, રોટલી" }).props.accessibilityState).toMatchObject({
      checked: true,
    });
    await fireEvent.press(screen.getByRole("button", { name: "Dal" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test("Card flat: white with a line ring and no shadow (a list card in a sheet)", async () => {
    const screen = await show(
      <Card testID="flat" variant="flat">
        <AppText>a</AppText>
      </Card>
    );
    const style = flat(screen.getByTestId("flat").props.style);
    expect(style.backgroundColor).toBe(theme.colors.surface);
    expect(style.borderColor).toBe(theme.colors.border);
    expect(style.boxShadow).toBeUndefined();
  });

  test("Notice done: sage strip, check icon, the one action at the end", async () => {
    const onUndo = jest.fn();
    const screen = await show(
      <Notice variant="done" message="Rotli removed" actions={[{ label: "Undo", onPress: onUndo }]} testID="n" />
    );
    const box = screen.getByTestId("n");
    expect(flat(box.props.style).backgroundColor).toBe(theme.colors.surfaceAlt);
    expect(svgCount(box)).toBe(1);
    screen.getByText("Rotli removed");
    await fireEvent.press(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  test("Tile wide: full row with a chevron, spoken as title and line", async () => {
    const onPress = jest.fn();
    const screen = await show(
      <Tile wide symbol="history" title="History" subtitle="All 3 checks." onPress={onPress} testID="w" />
    );
    const tile = screen.getByRole("button", { name: "History. All 3 checks." });
    expect(flat(tile.props.style).flexBasis).toBe("100%");
    expect(svgCount(screen.getByTestId("w"))).toBe(2);
    await fireEvent.press(tile);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test("ListRow: second name, highlight, expanded state, a separate accessory, static rows are text", async () => {
    const onPress = jest.fn();
    const onBin = jest.fn();
    const screen = await show(
      <Card padding="none">
        <ListRow
          title="Toor dal"
          titleAlt="તુવેર દાળ"
          highlight="dal"
          expanded={false}
          onPress={onPress}
          accessory={<IconButton symbol="trash" accessibilityLabel="Remove Toor dal" onPress={onBin} />}
          testID="a"
        />
        <ListRow title="Static" testID="s" />
      </Card>
    );
    const row = screen.getByRole("button", { name: "Toor dal, તુવેર દાળ" });
    expect(row.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.getByText("dal")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Remove Toor dal" }));
    expect(onBin).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByTestId("s").props.accessibilityRole).toBe("text");
  });

  test("Thumb: the picture, a skeleton while one may come, else the fallback symbol", async () => {
    const screen = await show(
      <>
        <Thumb uri="file:///p.jpg" testID="img" />
        <Thumb pending testID="pending" />
        <Thumb fallback="bowl" testID="none" />
      </>
    );
    const image = screen.getByTestId("img", { includeHiddenElements: true });
    expect(image.props.source).toEqual({ uri: "file:///p.jpg" });
    expect(image.props.contentFit).toBe("cover");
    expect(screen.queryByTestId("pending", { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId("none", { includeHiddenElements: true })).toBeNull();
    expect(svgCount(screen.toJSON())).toBe(1);
  });

  test("Input search: pill with the search glyph and a ring; sage and ringless when not editable", async () => {
    const screen = await show(
      <>
        <Input variant="search" accessibilityLabel="on" placeholder="Search" />
        <Input variant="search" accessibilityLabel="off" editable={false} />
      </>
    );
    // The field box: the nearest host view above the text input with the 52 px height.
    const box = (label: string) => {
      let node = screen.getByLabelText(label).parent;
      while (node && flat(node.props.style).minHeight !== 52) node = node.parent;
      return flat(node?.props.style);
    };
    expect(box("on").borderRadius).toBe(theme.radii.pill);
    expect(box("on").boxShadow).toContain(theme.colors.borderStrong);
    expect(box("off").backgroundColor).toBe(theme.colors.surfaceAlt);
    expect(box("off").boxShadow).toBeUndefined();
    await fireEvent(screen.getByLabelText("on"), "focus");
    expect(box("on").boxShadow).toContain(theme.colors.accentBright);
    expect(svgCount(screen.toJSON())).toBe(2);
  });

  test("NutrientCard: number, unit, level glyph and word; estimate says 'about'; missing is 'Not available'", async () => {
    const screen = await show(
      <>
        <NutrientCard testID="k" label={t("results.potassium")} value={157} unit="mg" band="medium" />
        <NutrientCard testID="na" label={t("results.sodium")} value={160} unit="mg" band="medium" estimate />
        <NutrientCard testID="p" label={t("results.phosphorus")} value={null} unit="mg" band="unknown" />
      </>
    );
    const k = screen.getByTestId("k");
    within(k).getByText("157");
    within(k).getByText(t("verdict.band.medium"));
    expect(svgCount(k)).toBe(1); // level glyph next to the word
    expect(k.props.accessibilityLabel).toBe(
      `${t("results.potassium")}, 157 ${t("common.units.mg")}, ${t("verdict.band.medium")}`
    );
    expect(screen.getByTestId("k-band-warning")).toBeTruthy();

    const est = screen.getByTestId("na");
    within(est).getByText("≈160");
    expect(est.props.accessibilityLabel).toContain(
      t("kit.nutrient.about", { value: "160", unit: t("common.units.mg") })
    );
    expect(flat(est.props.style).borderStyle).toBe("dashed");

    const p = screen.getByTestId("p");
    within(p).getByText(t("verdict.notAvailable"));
    expect(within(p).queryByText("0")).toBeNull();
    expect(svgCount(p)).toBe(1);
    expect(flat(p.props.style).backgroundColor).toBe(theme.colors.unknownSoft);
  });

  test("NutrientCard sourceTag: a caption and part of the spoken label, only with a value (D-060)", async () => {
    const screen = await show(
      <>
        <NutrientCard
          testID="p"
          label={t("results.phosphorus")}
          value={156}
          unit="mg"
          band="medium"
          estimate
          sourceTag={t("kit.source.offEstimate")}
        />
        <NutrientCard testID="mg" label="Mg" value={null} unit="mg" sourceTag={t("kit.source.aiEstimate")} />
      </>
    );
    expect(screen.getByTestId("p-source").props.children).toBe(t("kit.source.offEstimate"));
    expect(screen.getByTestId("p").props.accessibilityLabel).toBe(
      `${t("results.phosphorus")}, ${t("kit.nutrient.about", { value: "156", unit: t("common.units.mg") })}, ${t("verdict.band.medium")}, ${t("kit.source.offEstimate")}`
    );
    expect(screen.queryByTestId("mg-source")).toBeNull();
  });

  test.each(["low", "medium", "high", "unknown"] as const)("VerdictBlock %s: tint, disc icon, word", async (band) => {
    const screen = await show(
      <VerdictBlock testID="vb" band={band} drivers={["potassium"]} text="sentence" basis="basis" />
    );
    const block = screen.getByTestId("vb");
    const tone = toneColors(
      theme,
      band === "low" ? "success" : band === "medium" ? "warning" : band === "high" ? "danger" : "neutral"
    );
    expect(flat(block.props.style).backgroundColor).toBe(tone.bg);
    within(block).getByText(t(`kit.verdict.word.${band}`));
    within(block).getByText(t(`kit.verdict.drivers.${band}`, { list: t("results.potassium") }));
    expect(svgCount(block)).toBe(2); // state disc + basis icon
    expect(block.props.accessibilityRole).toBe("summary");
    expect(block.props.accessibilityLabel).toContain(t(`kit.verdict.word.${band}`));
    if (band === "unknown") expect(t("kit.verdict.word.unknown")).toBe(t("verdict.notAvailable"));
  });

  test.each(["low", "medium"] as const)(
    "VerdictBlock %s over the day: danger state, 'Over for today'",
    async (band) => {
      const screen = await show(
        <VerdictBlock testID="vb" band={band} drivers={["potassium"]} dayOver={["sodium", "protein"]} text="sentence" />
      );
      const block = screen.getByTestId("vb");
      expect(flat(block.props.style).backgroundColor).toBe(toneColors(theme, "danger").bg);
      within(block).getByText(t("kit.verdict.word.overDay"));
      expect(within(block).queryByText(t(`kit.verdict.word.${band}`))).toBeNull();
      const drivers = t("kit.verdict.drivers.overDay", { list: `${t("results.sodium")}, ${t("results.protein")}` });
      within(block).getByText(drivers);
      expect(block.props.accessibilityLabel).toBe(
        [t("kit.verdict.label"), t("kit.verdict.word.overDay"), "sentence", drivers].join(". ")
      );
    }
  );

  test.each(["high", "unknown"] as const)("VerdictBlock %s keeps its own word when the day is over", async (band) => {
    const screen = await show(<VerdictBlock testID="vb" band={band} dayOver={["protein"]} />);
    const block = screen.getByTestId("vb");
    within(block).getByText(t(`kit.verdict.word.${band}`));
    expect(within(block).queryByText(t("kit.verdict.word.overDay"))).toBeNull();
  });

  test("VerdictBlock with no day-over nutrients keeps the serving word", async () => {
    const screen = await show(<VerdictBlock testID="vb" band="low" dayOver={[]} />);
    within(screen.getByTestId("vb")).getByText(t("kit.verdict.word.low"));
  });

  test("Gauge usual: muted fill, value, 'of' and 'left'; spoken as one image", async () => {
    const fit = fitsUsualDay({ usual: USUAL, portion: NOTHING }).potassium;
    const screen = await show(<Gauge testID="g" variant="usual" label={t("results.potassium")} unit="mg" fit={fit} />);
    const g = screen.getByTestId("g");
    expect(g.props.accessibilityRole).toBe("image");
    expect(g.props.accessibilityLabel).toBe(
      t("kit.gauge.a11yUsual", {
        name: t("results.potassium"),
        value: "1,420",
        limit: "2,000",
        unit: t("common.units.mg"),
      })
    );
    within(g).getByText("1,420");
    within(g).getByText(t("kit.gauge.left", { amount: "580" }));
    expect(within(g).queryByTestId("g-bead")).toBeNull();
  });

  test("Gauge portion over the limit: bead with an up arrow and 'Over by' words", async () => {
    const fit = fitsUsualDay({ usual: USUAL, portion: PORTION }).protein;
    const screen = await show(<Gauge testID="g" label={t("results.protein")} unit="g" fit={fit} />);
    const g = screen.getByTestId("g");
    expect(screen.getByTestId("g-bead")).toBeTruthy();
    expect(screen.getByTestId("g-portion")).toBeTruthy();
    const overText = t("verdict.day.overBy", { amount: `0.4 ${t("common.units.g")}` });
    within(g).getByText(overText);
    expect(svgCount(g)).toBe(2); // bead arrow + avoid icon beside the words
    expect(g.props.accessibilityLabel).toContain(t("verdict.day.overBy", { amount: `0.4 ${t("common.units.g")}` }));
  });

  test("Gauge estimate: hatched portion (svg pattern) and '≈' numbers", async () => {
    const fit = fitsUsualDay({ usual: USUAL, portion: PORTION }).potassium;
    const screen = await show(<Gauge testID="g" estimate label={t("results.potassium")} unit="mg" fit={fit} />);
    expect(screen.getByTestId("g-portion-est")).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).toContain("RNSVGPattern");
    screen.getByText("≈1,577");
    expect(screen.getByTestId("g").props.accessibilityLabel).toBe(
      t("kit.gauge.a11yEstimate", {
        name: t("results.potassium"),
        total: "1,577",
        limit: "2,000",
        unit: t("common.units.mg"),
      })
    );
  });

  test("Gauge with no usual day says 'Not set', never a zero", async () => {
    const fit = fitsUsualDay({ usual: UNSET, portion: NOTHING }).sodium;
    const screen = await show(<Gauge testID="g" variant="usual" label={t("results.sodium")} unit="mg" fit={fit} />);
    screen.getByText(t("kit.gauge.notSet"));
    expect(screen.queryByText("0")).toBeNull();
    const legend = await show(<GaugeLegend estimate />);
    expect(legend.toJSON()).toBeTruthy();
  });

  test("ScreenHeader: Back control with the word, display title, right symbol button", async () => {
    const onBack = jest.fn();
    const screen = await show(
      <ScreenHeader
        title={t("reminders.title")}
        onBack={onBack}
        rightIcon={{ symbol: "plus", label: "add", onPress: () => {} }}
      />
    );
    await fireEvent.press(screen.getByLabelText(t("common.back")));
    expect(onBack).toHaveBeenCalled();
    const title = screen.getByRole("header");
    expect(flat(title.props.style).fontSize).toBe(32);
    screen.getByLabelText("add");
  });

  test("BackButton: no backdrop, 44 px target; onDark keeps light ink and no fill", async () => {
    const screen = await show(
      <>
        <BackButton onPress={() => {}} label="plain" />
        <BackButton onPress={() => {}} label="dark" onDark />
      </>
    );
    const plain = flat(screen.getByLabelText("plain").props.style);
    expect(plain.backgroundColor).toBeUndefined();
    expect(plain.height).toBe(44);
    const dark = flat(screen.getByLabelText("dark").props.style);
    expect(dark.backgroundColor).toBeUndefined();
    expect(dark.height).toBe(44);
  });

  test("Toggle: switch role with a checked state that flips", async () => {
    const onChange = jest.fn();
    const screen = await show(<Toggle value={false} onValueChange={onChange} accessibilityLabel="tabs" />);
    const sw = screen.getByRole("switch");
    expect(sw.props.accessibilityState.checked).toBe(false);
    await fireEvent.press(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  test("Dock: two actions and the raised shutter; a disabled action does nothing; the note shows", async () => {
    const shutter = jest.fn();
    const left = jest.fn();
    const right = jest.fn();
    const screen = await show(
      <Dock
        accessibilityLabel={t("kitGallery.sample.checkFood")}
        onShutter={shutter}
        shutterLabel={t("kitGallery.sample.photo")}
        left={{ label: t("kitGallery.sample.type"), symbol: "type", onPress: left, disabled: true }}
        right={{ label: t("kitGallery.sample.barcode"), symbol: "barcode", onPress: right }}
        note={t("kitGallery.sample.dockNote")}
      />
    );
    const dock = screen.getByTestId("dock");
    expect(flat(dock.props.style).backgroundColor).toBe(theme.colors.dock);
    expect(dock.props.accessibilityLabel).toBe(t("kitGallery.sample.checkFood"));
    await fireEvent.press(screen.getByLabelText(t("kitGallery.sample.photo")));
    await fireEvent.press(screen.getByLabelText(t("kitGallery.sample.type")));
    await fireEvent.press(screen.getByLabelText(t("kitGallery.sample.barcode")));
    expect(shutter).toHaveBeenCalledTimes(1);
    expect(left).not.toHaveBeenCalled();
    expect(right).toHaveBeenCalledTimes(1);
    screen.getByText(t("kitGallery.sample.dockNote"));
  });
});

describe("theme and language controls (live provider)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage("en");
    });
  });

  test("ThemeToggle flips the scheme and its checked state; the picker shows the mode", async () => {
    const screen = await render(
      <ThemeProvider>
        <ThemeToggle />
        <ThemeModePicker />
        <Card testID="card">
          <AppText>x</AppText>
        </Card>
      </ThemeProvider>
    );
    const toggle = screen.getByTestId("theme-toggle");
    expect(toggle.props.accessibilityLabel).toBe("Dark theme");
    expect(toggle.props.accessibilityState.checked).toBe(false);
    expect(screen.getByLabelText("System").props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(toggle);
    expect(screen.getByTestId("theme-toggle").props.accessibilityState.checked).toBe(true);
    expect(flat(screen.getByTestId("card").props.style).backgroundColor).toBe(darkTheme.colors.surface);
    expect(screen.getByLabelText("Dark").props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(screen.getByLabelText("Light"));
    expect(flat(screen.getByTestId("card").props.style).backgroundColor).toBe(lightTheme.colors.surface);
  });

  test("LanguageToggle switches i18n and reports the selection", async () => {
    const screen = await render(
      <ThemeProvider forcedScheme="light">
        <LanguageToggle />
      </ThemeProvider>
    );
    expect(screen.getByLabelText("English").props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(screen.getByLabelText("ગુજરાતી"));
    expect(i18n.language).toBe("gu");
    expect(screen.getByLabelText("ગુજરાતી").props.accessibilityState).toEqual({ selected: true });
    screen.getByText("ગુ");
  });

  const show = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

  test("Notice: onDismiss adds a Dismiss control to both variants", async () => {
    const onDismiss = jest.fn();
    const screen = await show(
      <>
        <Notice variant="done" message="Removed" onDismiss={onDismiss} testID="d" />
        <Notice
          tone="danger"
          message="Failed"
          actions={[{ label: "Retry", onPress: jest.fn() }]}
          onDismiss={onDismiss}
          testID="e"
        />
      </>
    );
    await fireEvent.press(screen.getByTestId("d-dismiss"));
    await fireEvent.press(screen.getByTestId("e-dismiss"));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  test("ListRow: the highlight follows the search rule (punctuation, accents, commas)", async () => {
    const screen = await show(
      <Card padding="none">
        <ListRow title="Toor-dal" highlight="toor dal" testID="a" />
        <ListRow title="Dál, plain" highlight="dal," testID="b" />
      </Card>
    );
    expect(screen.getByText("Toor-dal")).toBeTruthy();
    expect(screen.getByText("Dál")).toBeTruthy();
  });

  test("ScreenHeader: a text action can report itself selected", async () => {
    const screen = await show(
      <ScreenHeader title="T" action={{ label: "Done", onPress: jest.fn(), selected: true }} />
    );
    expect(screen.getByRole("button", { name: "Done" }).props.accessibilityState).toMatchObject({ selected: true });
  });
});
