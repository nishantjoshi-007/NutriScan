import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { ResultsParams, RootStackParamList, ScreenProps } from "../types/navigation";
import type { NutritionData } from "../types/nutrition";
import type { DailyLimitKey, DailyLimits } from "../constants/ckdLimits";
import foodTableService from "../services/foodTableService";
import peopleService from "../services/peopleService";
import searchHistoryService from "../services/searchHistoryService";
import explanationService from "../services/explanationService";
import { useIsOnline } from "../network/NetworkProvider";
import { useFocusLoad, useLoad } from "../hooks/useLoad";
import {
  FULL_NUTRITION_ROWS,
  amountsFromLegacy,
  analysePortion,
  atDisplayPrecision,
  dayAtDisplayPrecision,
  analysePortionAmounts,
  formLineKeyOf,
  localNames,
  lookupSourceKeysOf,
  isEstimateSource,
  numbersSourceOf,
  perHundredOf,
  portionLabelOf,
  sourceKindOf,
  toStoredNutrition,
  type NumbersSource,
  type PortionAnalysis,
} from "../utils/dishAnalysis";
import {
  PRAL_LABEL_KEYS,
  fitsUsualDay,
  phosphateAdditiveFlag,
  type AdditiveFlag,
  type DayAmounts,
  type DayFit,
} from "../utils/verdict";
import { logger } from "../utils/logger";
import {
  estimatedKeys as estimatedKeysOf,
  isEstimatedSource,
  sourceTagKeyOf,
  type Per100gKey,
  type Per100gSources,
} from "../utils/nutrientSources";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import PhosphateNotices from "../components/PhosphateNotices";
import WebSources from "../components/WebSources";
import {
  APPROX,
  AppText,
  Button,
  Card,
  ErrorState,
  FOOTER_SPACE,
  FooterBar,
  Gauge,
  GaugeLegend,
  Icon,
  LoadingState,
  Notice,
  NutrientCard,
  Screen,
  ScreenHeader,
  Skeleton,
  SourceLine,
  VerdictBlock,
  formatNumber,
  useAppLanguage,
} from "../components/ui";

type Day = { kind: "error" } | { kind: "ready"; totals: DayAmounts; limits: DailyLimits; empty: boolean };
type Action = "idle" | "busy" | "done" | "failed";

const GAUGES: { key: Exclude<DailyLimitKey, "calories">; unit: "mg" | "g"; labelKey: string }[] = [
  { key: "potassium", unit: "mg", labelKey: "results.potassium" },
  { key: "phosphorus", unit: "mg", labelKey: "results.phosphorus" },
  { key: "sodium", unit: "mg", labelKey: "results.sodium" },
  { key: "protein", unit: "g", labelKey: "results.protein" },
];

/** verdict.ts `pral` inputs. */
const PRAL_INPUT_KEYS = ["protein_g", "phosphorus_mg", "potassium_mg", "magnesium_mg", "calcium_mg"] as const;

/** Digits shown per unit: whole mg, kcal and IU; one decimal for g and mcg. */
const DIGITS: Record<string, number> = { mg: 0, kcal: 0, iu: 0, g: 1, mcg: 1 };

const useStyles = makeStyles((t) => ({
  dish: { paddingTop: 6, paddingHorizontal: 2 },
  portion: { marginTop: 6 },
  form: { marginTop: t.spacing.sm },
  web: { marginTop: t.spacing.sm },
  section: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  sub: { marginTop: -4, marginBottom: t.spacing.md, marginHorizontal: 2 },
  verdict: { marginTop: 18 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cell: { flexBasis: "47%", flexGrow: 1 },
  room: { paddingHorizontal: t.spacing.md, paddingVertical: t.spacing.lg },
  tubes: { flexDirection: "row", gap: 6 },
  roomAction: { marginTop: t.spacing.lg },
  facts: { marginTop: 14, paddingVertical: 4, paddingHorizontal: t.spacing.lg },
  factRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: t.spacing.md,
    paddingVertical: 10,
  },
  factDivider: { borderTopWidth: 1, borderTopColor: t.colors.borderStrong },
  factValue: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  notice: { marginTop: 14 },
  full: { marginTop: 14 },
  summary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 56,
    paddingHorizontal: t.spacing.lg,
  },
  fullList: { paddingHorizontal: t.spacing.lg, paddingBottom: 14 },
  meaning: { marginTop: 14, padding: t.spacing.lg },
  aiText: { marginTop: t.spacing.sm },
  aiNote: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: t.spacing.md },
  actions: { marginTop: 22, gap: 10 },
  disclaimer: { marginTop: 20, marginHorizontal: t.spacing.sm },
  footerButton: { flex: 1 },
}));

/** "≈1,420" / "1,420"; null when unknown. */
function shown(value: number | null, unit: string, approx: boolean): string | null {
  if (value === null) return null;
  return `${approx ? APPROX : ""}${formatNumber(value, DIGITS[unit] ?? 1)}`;
}

function isV2(params: ResultsParams): boolean {
  return typeof params.grams === "number" && (typeof params.foodId === "string" || !!params.modelEstimate);
}

/**
 * Result (results.html): dish, portion, where the numbers come from, the verdict worked out by
 * verdict.ts, the headline K / P / Na / protein, room left on top of the usual day, acid
 * load, phosphate additives, full nutrition and an optional AI explanation. Numbers come from the
 * food table (verified), a model reading or an INDB row (estimates), or a package label (exact, with
 * any value the label lacks estimated and tagged per value, D-060). Older
 * history and recipe items that carry `nutritionData` go through the same verdict functions.
 *
 * A typed "Ask AI" estimate (D-061) says how the AI got its numbers (`modelEstimate.basis`: a web
 * search or its own knowledge) and which form of the food they describe (`modelEstimate.state`). Both
 * are saved inside the stored estimate, so a history item reads the same. The sources and Google's
 * search chip (`webSources`, `searchSuggestionHtml`) come with a fresh answer only and are never stored;
 * a barcode product whose gap estimate searched the web (D-062) brings the same two.
 */
export default function ResultsScreen({ navigation, route }: ScreenProps<"Results">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const online = useIsOnline();
  const params = route.params;
  const { source, photoUri, modelEstimate, barcode, historyId } = params;
  const language = useAppLanguage();
  const v2 = isV2(params);
  const legacyData: NutritionData | null = !v2 && params.nutritionData ? params.nutritionData : null;
  const foodId = v2 && typeof params.foodId === "string" ? params.foodId : null;
  const grams = v2 ? (params.grams as number) : params.weight;

  // ---- Food-table row (none for a model, label or legacy reading) ----
  const { state: load, reload } = useLoad(() => foodTableService.getById(foodId as string), [foodId], {
    failure: "Result food did not load",
    skip: foodId ? undefined : { data: null },
  });
  const [explanation, setExplanation] = useState<{ key: string; text: string | null } | null>(null);
  const [save, setSave] = useState<Action>(historyId ? "done" : "idle");
  const [usualAdd, setUsualAdd] = useState<Action>("idle");
  const [fullOpen, setFullOpen] = useState(false);

  // ---- The usual day and limits (one person, D-059) ----
  // Re-read on focus too: coming back from the usual-day editor ("Set up usual day") must show the
  // day as it is now. The last answer stays on screen while a focus re-read runs.
  const { state: dayLoad, reload: reloadDay } = useFocusLoad(
    async (): Promise<Day> => {
      try {
        const [totals, limits, items] = await Promise.all([
          peopleService.usualDayTotals(),
          peopleService.getLimits(),
          peopleService.listUsualDay(),
        ]);
        return { kind: "ready", totals, limits, empty: items.length === 0 };
      } catch (error) {
        logger.warn("Usual day did not load", error instanceof Error ? error.message : "unknown");
        return { kind: "error" };
      }
    },
    [],
    { failure: "Usual day did not load" }
  );
  const currentDay = dayLoad.status === "ready" ? dayLoad.data : null;

  const food = load.status === "ready" ? load.data : null;
  const missing = load.status === "ready" && !!foodId && food === null;
  const numbers: NumbersSource = legacyData ? "earlier" : numbersSourceOf({ food, source, barcode });
  const estimate = isEstimateSource(numbers);
  const analysis: PortionAnalysis | null = legacyData
    ? analysePortionAmounts(amountsFromLegacy(legacyData), grams)
    : v2 && load.status === "ready" && !missing
      ? analysePortion(perHundredOf(food, modelEstimate), grams)
      : null;
  const dayFit =
    analysis && currentDay?.kind === "ready"
      ? fitsUsualDay(
          { usual: dayAtDisplayPrecision(currentDay.totals), portion: dayAtDisplayPrecision(analysis.day) },
          currentDay.limits
        )
      : null;
  // Only a package label's ingredient list can show an additive. A camera / text / recipe estimate's
  // ingredients are the model's guess at what is usually in the dish, so the flag stays unknown.
  const additive: AdditiveFlag =
    numbers === "label" ? phosphateAdditiveFlag(modelEstimate?.ingredients ?? null) : "unknown";
  // Per-value sources: only a barcode label carries them (D-060); estimated values read "≈" with their tag.
  const valueSources: Per100gSources | undefined = numbers === "label" ? modelEstimate?.per100gSources : undefined;
  const estimatedKeys = estimatedKeysOf(valueSources);
  const isEstimated = (key: string) => estimate || isEstimatedSource(valueSources?.[key as Per100gKey]);
  const nameEn = food?.nameEn ?? params.foodName ?? modelEstimate?.dishName ?? legacyData?.food ?? "";
  // Gujarati name: the table's, else the one a typed "Ask AI" answer carried.
  const nameGu = (food ? food.nameGu : params.foodNameGu) ?? null;
  const dishName = localNames({ nameEn, nameGu }, language).name;
  // Ready to explain once the day settled (loaded or failed).
  const daySettled = currentDay !== null;
  // The explanation describes the day fit too, so a changed usual day or limit (status or amount
  // over, per nutrient) gives a new key: the old text is hidden and a new one fetched.
  const fitSignature = dayFit
    ? (Object.keys(dayFit) as DailyLimitKey[])
        .sort()
        .map((k) => `${k}:${dayFit[k].status}:${dayFit[k].overBy ?? ""}`)
        .join(",")
    : "none";
  const explainKey = analysis ? `${foodId ?? "estimate"}|${grams}|${language}|${fitSignature}` : null;

  // ---- Explanation: optional copy, loaded after the numbers; nothing shows on failure or offline ----
  useEffect(() => {
    if (!analysis || !explainKey || !online || !daySettled) return;
    if (explanation?.key === explainKey) return;
    let cancelled = false;
    const run = async () => {
      const result = await explanationService.explainResult({
        dishName: nameEn,
        grams,
        nutrients: analysis.nutrients,
        verdict: analysis.verdict,
        dayFit,
        pral: analysis.pral,
        additive,
        numbersSource: numbers,
        ...(estimatedKeys.length > 0 ? { estimatedKeys } : {}),
        language,
      });
      if (!cancelled) setExplanation({ key: explainKey, text: result.text });
    };
    void run();
    return () => {
      cancelled = true;
    };
    // Inputs are derived from the deps below; the key changes whenever they do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [explainKey, online, daySettled, explanation?.key]);

  // ---- Actions ----
  const goBack = () => navigation.goBack();
  // "Not this dish?" goes back to where the dish was picked (Confirm or Type a dish), when that is in the stack.
  const routes = navigation.getState?.()?.routes ?? [];
  const picker = [...routes].reverse().find((r) => r.name === "Confirm" || r.name === "TextSearch");
  const notThisDish = !picker
    ? null
    : picker.name === "Confirm"
      ? () => navigation.popTo("Confirm", (picker.params ?? {}) as RootStackParamList["Confirm"])
      : () => navigation.popTo("TextSearch");
  const scanAgain = () =>
    navigation.reset({
      index: 1,
      routes: [{ name: "Home" }, { name: source === "barcode" ? "Barcode" : "Camera" }],
    });

  // Legacy items only ever open from history, so they arrive already saved (`historyId`).
  const saveToHistory = async () => {
    if (!analysis || legacyData || save === "busy" || save === "done") return;
    setSave("busy");
    const id = await searchHistoryService.saveSearch({
      imageUri: photoUri ?? "",
      weight: grams,
      foodName: nameEn,
      calories: analysis.nutrients.kcal as number,
      searchType:
        source === "barcode"
          ? "barcode"
          : source === "camera"
            ? "food_scan"
            : source === "recipe"
              ? "recipe"
              : "text_search",
      nutritionData: toStoredNutrition(analysis),
      analysis: {
        foodId,
        grams,
        source,
        dishNameGu: nameGu,
        modelEstimate: food ? undefined : modelEstimate,
        barcode,
        band: analysis.verdict.overall,
      },
    });
    setSave(id ? "done" : "failed");
  };

  const addToUsualDay = async () => {
    if (!foodId || usualAdd === "busy" || usualAdd === "done") return;
    setUsualAdd("busy");
    try {
      await peopleService.addUsualDayItem({ foodId, grams });
      setUsualAdd("done");
    } catch (error) {
      logger.warn("Could not add to the usual day", error instanceof Error ? error.message : "unknown");
      setUsualAdd("failed");
    }
  };

  const header = <ScreenHeader onBack={goBack} />;

  // ---- Page states ----
  if (!v2 && !legacyData) {
    return (
      <Screen header={header} scroll={false} testID="results-invalid">
        <ErrorState message={t("results.cannotOpen")} onBack={goBack} />
      </Screen>
    );
  }
  if (load.status === "loading") {
    return (
      <Screen header={header} testID="results-loading">
        <LoadingState skeleton="lines" title={t("results.loading")} />
      </Screen>
    );
  }
  if (load.status === "error" || missing) {
    return (
      <Screen header={header} scroll={false} testID="results-error">
        <ErrorState
          message={t(missing ? "results.missing" : "results.loadFailed")}
          onRetry={missing ? undefined : reload}
          onBack={goBack}
        />
      </Screen>
    );
  }
  if (!analysis) return null;

  // ---- Copy ----
  const unitG = t("common.units.g");
  const matchingPortion = food?.portions.find((p) => Math.abs(p.grams - grams) < 0.5);
  const portionLine = matchingPortion
    ? `${portionLabelOf(matchingPortion, language)} · ${formatNumber(grams)} ${unitG}`
    : `${formatNumber(grams)} ${unitG}`;

  const sourceKind = sourceKindOf(numbers);
  // A typed "Ask AI" estimate: from a web search or from what the model knows. Other model readings have neither.
  const lookupSource = lookupSourceKeysOf(numbers === "model" ? modelEstimate?.basis : undefined);
  const sourceText =
    numbers === "label" && estimatedKeys.length > 0
      ? t("kit.source.labelMixed", { count: estimatedKeys.length })
      : t(lookupSource?.text ?? `results.source.${numbers}`);
  const sourceNote = estimate ? t(lookupSource?.note ?? `results.sourceNote.${numbers}`) : undefined;
  // Which form the numbers describe (dry, cooked, as eaten); nothing is claimed without a state.
  const formLineKey = numbers === "model" ? formLineKeyOf(modelEstimate) : null;
  const basisKey = numbers === "label" ? "label" : estimate ? "estimate" : "verified";
  const basisText =
    basisKey === "label" && estimatedKeys.length > 0 ? t("results.basis.labelMixed") : t(`results.basis.${basisKey}`);
  const cardTag = (key: Per100gKey) => {
    const tagKey = sourceTagKeyOf(valueSources?.[key]);
    return tagKey ? t(tagKey) : undefined;
  };
  const gaugeKey: Record<(typeof GAUGES)[number]["key"], Per100gKey> = {
    potassium: "potassium_mg",
    phosphorus: "phosphorus_mg",
    sodium: "sodium_mg",
    protein: "protein_g",
  };
  const anyGaugeEstimated = GAUGES.some((g) => isEstimated(gaugeKey[g.key]));
  const phosphorusEstimated = numbers === "label" && isEstimatedSource(valueSources?.phosphorus_mg);

  const overGauges = dayFit ? GAUGES.filter((g) => dayFit[g.key].status === "over") : [];
  const overList = overGauges.map((g) => t(g.labelKey).toLocaleLowerCase());
  const verdictText = !dayFit
    ? undefined
    : overList.length > 0
      ? t("results.fit.over", { list: overList.join(", ") })
      : GAUGES.every((g) => dayFit[g.key].status === "within")
        ? t("results.fit.within")
        : t(currentDay?.kind === "ready" && currentDay.empty ? "results.fit.unset" : "results.fit.unknown");

  // PRAL is worked out from protein, P, K, Mg and Ca: "≈" (spoken "about") when any of them is an estimate.
  const pralEstimated = PRAL_INPUT_KEYS.some((key) => isEstimated(key) && analysis.nutrients[key] !== null);
  const pralValue = analysis.pral ? formatNumber(analysis.pral.value, 1) : null;
  const pralText =
    analysis.pral && pralValue !== null
      ? `${t(PRAL_LABEL_KEYS[analysis.pral.sign])} · ${pralEstimated ? APPROX : ""}${pralValue} ${t("results.mEq")}`
      : null;
  const pralSpoken =
    analysis.pral && pralValue !== null
      ? `${t(PRAL_LABEL_KEYS[analysis.pral.sign])}, ${
          pralEstimated
            ? t("kit.nutrient.about", { value: pralValue, unit: t("results.mEq") })
            : `${pralValue} ${t("results.mEq")}`
        }`
      : null;

  const renderGauge = (g: (typeof GAUGES)[number], fit: DayFit) => (
    <Gauge
      key={g.key}
      label={t(g.labelKey)}
      unit={g.unit}
      fit={fit}
      variant="portion"
      estimate={isEstimated(gaugeKey[g.key])}
      testID={`gauge-${g.key}`}
    />
  );

  const fullRows: { key: string; label: string; value: string | null; unit: string }[] = [
    ...FULL_NUTRITION_ROWS.map((row) => ({
      key: row.key,
      label: t(`results.nutrient.${row.key}`),
      value: shown(analysis.nutrients[row.key], row.unit, isEstimated(row.key)),
      unit: t(`common.units.${row.unit}`),
    })),
    // No sourced data for these (D-041, D-050): always "Not available".
    { key: "oxalate", label: t("results.oxalates"), value: null, unit: "" },
    { key: "purine", label: t("results.purines"), value: null, unit: "" },
  ];

  const notAvailable = (
    <View style={styles.factValue}>
      <Icon name="unknown" size={18} color={theme.colors.unknown} />
      <AppText variant="body" color="unknown">
        {t("verdict.notAvailable")}
      </AppText>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <Screen header={header} bottomSpace={FOOTER_SPACE + 16} testID="results-ready">
        <View style={styles.dish}>
          <AppText variant="dishName" accessibilityRole="header" testID="results-dish">
            {dishName}
          </AppText>
          <AppText variant="tileTitle" color="inkSecondary" style={styles.portion}>
            {portionLine}
          </AppText>
          <SourceLine kind={sourceKind} text={sourceText} note={sourceNote} testID="results-source" />
          {formLineKey ? (
            <AppText variant="bodySmall" color="inkSecondary" style={styles.form} testID="results-form-line">
              {t(formLineKey)}
            </AppText>
          ) : null}
          {numbers === "model" || numbers === "label" ? (
            <WebSources
              sources={params.webSources}
              searchSuggestionHtml={params.searchSuggestionHtml}
              testIDPrefix="results"
              style={styles.web}
            />
          ) : null}
        </View>

        <VerdictBlock
          band={analysis.verdict.overall}
          drivers={analysis.verdict.drivers}
          dayOver={overGauges.map((g) => g.key)}
          text={verdictText}
          basis={basisText}
          basisKind={basisKey}
          style={styles.verdict}
          testID="results-verdict"
        />

        <AppText variant="section" accessibilityRole="header" style={styles.section}>
          {t(estimate ? "portion.inGramsAbout" : "portion.inGrams", { grams: formatNumber(grams) })}
        </AppText>
        <View style={styles.grid}>
          {(["potassium", "phosphorus", "sodium"] as const).map((n) => (
            <NutrientCard
              key={n}
              label={t(`results.${n}`)}
              value={atDisplayPrecision(analysis.nutrients[`${n}_mg`], "mg")}
              unit="mg"
              band={analysis.verdict.bands[n]}
              estimate={isEstimated(`${n}_mg`)}
              sourceTag={cardTag(`${n}_mg`)}
              unavailableReason={
                numbers === "label" && n === "phosphorus" && analysis.nutrients.phosphorus_mg === null
                  ? t("barcode.whyPhosphorus")
                  : undefined
              }
              style={styles.cell}
              testID={`results-${n}`}
            />
          ))}
          <NutrientCard
            label={t("results.protein")}
            value={atDisplayPrecision(analysis.nutrients.protein_g, "g")}
            unit="g"
            estimate={isEstimated("protein_g")}
            sourceTag={cardTag("protein_g")}
            style={styles.cell}
            testID="results-protein"
          />
        </View>

        <AppText variant="section" accessibilityRole="header" style={styles.section}>
          {t("results.room")}
        </AppText>
        <AppText variant="bodySmall" color="inkMuted" style={styles.sub}>
          {t("results.roomSub")}
        </AppText>
        {currentDay?.kind === "error" ? (
          <ErrorState inline message={t("results.dayFailed")} onRetry={reloadDay} />
        ) : dayFit ? (
          <Card style={styles.room} testID="results-room">
            <GaugeLegend estimate={anyGaugeEstimated} />
            <View style={styles.tubes}>{GAUGES.map((g) => renderGauge(g, dayFit[g.key]))}</View>
            {currentDay?.kind === "ready" && currentDay.empty ? (
              <Button
                label={t("results.setUpDay")}
                variant="secondary"
                onPress={() => navigation.navigate("UsualDay")}
                style={styles.roomAction}
              />
            ) : null}
          </Card>
        ) : (
          <Skeleton height={240} radius={22} />
        )}

        <PhosphateNotices
          additive={additive}
          phosphorusEstimated={phosphorusEstimated}
          testIDPrefix="results"
          style={styles.notice}
        />

        <Card variant="sunk" padding="none" style={styles.facts}>
          <View
            style={styles.factRow}
            accessible
            accessibilityLabel={`${t("results.acidLoadPral")}: ${pralSpoken ?? t("verdict.notAvailable")}`}
          >
            <AppText variant="body" color="inkSecondary">
              {t("results.acidLoadPral")}
            </AppText>
            {pralText ? (
              <AppText variant="bodyStrong" testID="results-pral">
                {pralText}
              </AppText>
            ) : (
              notAvailable
            )}
          </View>
          {analysis.pral?.partial && analysis.pral.sign === "acid" ? (
            <AppText variant="caption" color="inkMuted" style={{ paddingBottom: 10 }}>
              {t("results.pralPartial")}
            </AppText>
          ) : null}
          {additive !== "present" ? (
            <View
              style={[styles.factRow, styles.factDivider]}
              accessible
              accessibilityLabel={`${t("results.additives")}: ${t(`verdict.additive.${additive}`)}`}
              testID={`results-additive-${additive}`}
            >
              <AppText variant="body" color="inkSecondary">
                {t("results.additives")}
              </AppText>
              <AppText
                variant="bodyStrong"
                color={additive === "unknown" ? "unknown" : "ink"}
                style={{ flexShrink: 1 }}
              >
                {t(`verdict.additive.${additive}`)}
              </AppText>
            </View>
          ) : null}
        </Card>

        <Card variant="sunk" padding="none" style={styles.full}>
          <Pressable
            onPress={() => setFullOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: fullOpen }}
            accessibilityLabel={t("results.full")}
            style={styles.summary}
            testID="results-full-toggle"
          >
            <AppText variant="tileTitle">{t("results.full")}</AppText>
            <Icon name={fullOpen ? "up" : "down"} size={24} color={theme.colors.ink} />
          </Pressable>
          {fullOpen ? (
            <View style={styles.fullList} testID="results-full">
              {fullRows.map((row) => (
                <View
                  key={row.key}
                  style={[styles.factRow, styles.factDivider]}
                  accessible
                  accessibilityLabel={`${row.label}: ${row.value ? `${row.value} ${row.unit}` : t("verdict.notAvailable")}`}
                >
                  <AppText variant="body" color="inkSecondary" style={{ flexShrink: 1 }}>
                    {row.label}
                  </AppText>
                  {row.value ? <AppText variant="bodyStrong">{`${row.value} ${row.unit}`}</AppText> : notAvailable}
                </View>
              ))}
            </View>
          ) : null}
        </Card>

        {explanation?.key === explainKey && explanation.text ? (
          <Card style={styles.meaning} testID="results-explanation">
            <AppText variant="section" accessibilityRole="header">
              {t("results.means")}
            </AppText>
            <AppText variant="bodyLarge" style={styles.aiText}>
              {explanation.text}
            </AppText>
            <View style={styles.aiNote}>
              <Icon name="pen" size={16} color={theme.colors.inkMuted} />
              <AppText variant="caption" color="inkMuted">
                {t("results.aiWritten")}
              </AppText>
            </View>
          </Card>
        ) : null}

        {save === "failed" ? (
          <Notice tone="danger" message={t("results.saveFailed")} style={styles.notice} testID="results-save-failed" />
        ) : null}
        {usualAdd === "failed" ? (
          <Notice
            tone="danger"
            message={t("results.usualFailed")}
            style={styles.notice}
            testID="results-usual-failed"
          />
        ) : null}

        <View style={styles.actions}>
          {foodId ? (
            <Button
              label={t(usualAdd === "done" ? "results.addedToUsual" : "results.addToUsual")}
              symbol={usualAdd === "done" ? "check" : "plus"}
              variant="secondary"
              loading={usualAdd === "busy"}
              disabled={usualAdd === "done"}
              onPress={() => void addToUsualDay()}
              testID="results-add-usual"
            />
          ) : null}
          <Button
            label={t("results.scanAgain")}
            symbol={source === "barcode" ? "barcode" : "camera"}
            variant="secondary"
            onPress={scanAgain}
            testID="results-scan-again"
          />
        </View>

        <AppText variant="caption" color="inkMuted" center style={styles.disclaimer}>
          {t("results.disclaimer")}
        </AppText>
      </Screen>
      <FooterBar variant="attached" row>
        {notThisDish ? (
          <Button
            label={t("results.notThis")}
            variant="secondary"
            onPress={notThisDish}
            style={styles.footerButton}
            testID="results-not-this"
          />
        ) : null}
        <Button
          label={t(save === "done" ? "results.saved" : "results.save")}
          symbol={save === "done" ? "check" : "save"}
          onPress={() => void saveToHistory()}
          loading={save === "busy"}
          disabled={save === "done"}
          haptic
          style={styles.footerButton}
          testID="results-save"
        />
      </FooterBar>
    </View>
  );
}
