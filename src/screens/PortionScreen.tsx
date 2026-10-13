import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import foodTableService, { type Food, type Portion } from "../services/foodTableService";
import { config } from "../config";
import { useActivePerson } from "../hooks/useActivePerson";
import {
  analysePortion,
  atDisplayPrecision,
  appLanguage,
  isEstimateSource,
  numbersSourceOf,
  parseGrams,
  perHundredOf,
  portionLimit,
  sourceKindOf,
  type NumbersSource,
  type PortionLimit,
} from "../utils/dishAnalysis";
import { isUsableAmount } from "../utils/verdict";
import { logger } from "../utils/logger";
import { makeStyles } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  ErrorState,
  FOOTER_SPACE,
  FooterBar,
  Input,
  LoadingState,
  NutrientCard,
  PersonChip,
  Screen,
  ScreenHeader,
  Segmented,
  SourceLine,
  VerdictBlock,
  formatNumber,
} from "../components/ui";
import { ListCard, ListRow, SourceTag, Thumb } from "../components/CheckRows";

type Load = { kind: "loading" } | { kind: "error" } | { kind: "missing" } | { kind: "ready"; food: Food | null };

/** Selected option: a table portion (its index) or typed grams. */
type Choice = { kind: "portion"; index: number } | { kind: "custom" } | null;

/** Segments fit four short labels; anything longer or more becomes a list (portion.html katori rows). */
const MAX_SEGMENTS = 3;
const MAX_SEGMENT_LABEL = 10;

const useStyles = makeStyles((t) => ({
  title: { marginTop: 6 },
  dish: { flexDirection: "row", alignItems: "center", gap: t.spacing.md, marginTop: t.spacing.md },
  dishText: { flex: 1, gap: 6, alignItems: "flex-start" },
  note: { marginTop: t.spacing.sm, marginHorizontal: 2 },
  group: { marginTop: t.spacing.xl },
  label: { marginBottom: t.spacing.sm, marginHorizontal: 2 },
  grams: { flexDirection: "row", alignItems: "flex-end", gap: t.spacing.sm },
  gramsField: { flex: 1 },
  section: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cell: { flexBasis: "47%", flexGrow: 1 },
  verdict: { marginTop: t.spacing.lg },
  limits: { marginTop: t.spacing.md, gap: 4, marginHorizontal: 2 },
  footer: { flexDirection: "row", alignItems: "center", gap: t.spacing.md },
  summary: { flex: 1 },
}));

function initialChoice(portions: Portion[], suggested: number | undefined): { choice: Choice; text: string } {
  if (typeof suggested === "number" && suggested > 0) {
    const index = portions.findIndex((p) => Math.abs(p.grams - suggested) < 0.5);
    if (index >= 0) return { choice: { kind: "portion", index }, text: formatNumber(portions[index].grams) };
    return { choice: { kind: "custom" }, text: String(Math.round(suggested)) };
  }
  // No guess: nothing chosen; the user picks (portion.html "Choose an amount").
  return { choice: null, text: "" };
}

/**
 * Portion picker (portion.html): table portions as segments or rows, typed grams, and a live preview
 * of K / P / Na for the chosen amount with the verdict from verdict.ts. A model reading stays flagged
 * as an unverified estimate; a package label reads as the label's numbers.
 */
export default function PortionScreen({ navigation, route }: ScreenProps<"Portion">) {
  const { t, i18n } = useTranslation();
  const styles = useStyles();
  const { foodId, dishName, photoUri, suggestedGrams, modelEstimate, source } = route.params;
  const language = appLanguage(i18n.resolvedLanguage ?? i18n.language);
  const { state: personState } = useActivePerson();
  const maxGrams = config.app.maxWeight;

  const [load, setLoad] = useState<Load>(foodId ? { kind: "loading" } : { kind: "ready", food: null });
  const [attempt, setAttempt] = useState(0);
  const initial = initialChoice([], foodId ? undefined : suggestedGrams);
  const [choice, setChoice] = useState<Choice>(initial.choice);
  const [gramsText, setGramsText] = useState(initial.text);
  const [gramsError, setGramsError] = useState<string | null>(null);

  useEffect(() => {
    if (!foodId) return;
    let cancelled = false;
    const run = async () => {
      try {
        const food = await foodTableService.getById(foodId);
        if (cancelled) return;
        if (!food) {
          setLoad({ kind: "missing" });
          return;
        }
        const first = initialChoice(food.portions, suggestedGrams ?? undefined);
        setChoice(first.choice);
        setGramsText(first.text);
        setLoad({ kind: "ready", food });
      } catch (error) {
        logger.warn("Portion sizes did not load", error instanceof Error ? error.message : "unknown");
        if (!cancelled) setLoad({ kind: "error" });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
    // `attempt` re-runs after Try again.
  }, [foodId, attempt, suggestedGrams]);

  const goBack = () => navigation.goBack();
  const person = personState.status === "ready" ? personState.person : null;
  const header = (
    <ScreenHeader
      onBack={goBack}
      action={
        person ? (
          <PersonChip name={person.name} onPress={() => navigation.navigate("PersonSwitcher")} testID="person-chip" />
        ) : undefined
      }
    />
  );

  if (load.kind === "loading") {
    return (
      <Screen header={header} testID="portion-loading">
        <AppText variant="dishName" accessibilityRole="header" style={styles.title}>
          {t("portion.howMuch")}
        </AppText>
        <View style={styles.group}>
          <LoadingState skeleton="lines" title={t("portion.loading")} />
        </View>
      </Screen>
    );
  }
  if (load.kind === "error" || load.kind === "missing") {
    return (
      <Screen header={header} scroll={false} testID="portion-error">
        <ErrorState
          message={t(load.kind === "missing" ? "portion.missing" : "portion.errorSizes", { dish: dishName })}
          onRetry={
            load.kind === "error"
              ? () => {
                  setLoad({ kind: "loading" });
                  setAttempt((n) => n + 1);
                }
              : undefined
          }
          onBack={goBack}
        />
      </Screen>
    );
  }

  const food = load.food;
  const portions = food?.portions ?? [];
  const numbers: NumbersSource = numbersSourceOf({ food, source });
  const estimate = isEstimateSource(numbers);
  const perHundred = perHundredOf(food, modelEstimate);
  const name = food ? (language === "gu" && food.nameGu ? food.nameGu : food.nameEn) : dishName;
  const portionLabel = (p: Portion) => (language === "gu" && p.labelGu ? p.labelGu : p.labelEn);

  const grams =
    choice?.kind === "portion"
      ? (portions[choice.index]?.grams ?? null)
      : choice
        ? parseGrams(gramsText, maxGrams)
        : null;
  const analysis = grams !== null ? analysePortion(perHundred, grams) : null;

  const choosePortion = (index: number) => {
    setChoice({ kind: "portion", index });
    setGramsText(formatNumber(portions[index].grams));
    setGramsError(null);
  };
  const changeGrams = (text: string) => {
    setGramsText(text);
    setChoice({ kind: "custom" });
    if (gramsError && parseGrams(text, maxGrams) !== null) setGramsError(null);
  };
  const useGrams = () => {
    const value = parseGrams(gramsText, maxGrams);
    setChoice({ kind: "custom" });
    setGramsError(value === null ? t("portion.gramsError", { max: formatNumber(maxGrams) }) : null);
  };

  const showResult = () => {
    if (grams === null) return;
    navigation.navigate("Results", {
      source,
      weight: grams,
      grams,
      foodId: food ? food.id : null,
      modelEstimate: food ? undefined : modelEstimate,
      photoUri,
      foodName: food ? undefined : dishName,
    });
  };

  // Where the prefilled amount came from: the model's guess, or the package label's serving. A label
  // without a serving size gives values per 100 g; nothing is prefilled and no serving is claimed.
  const labelPortion = modelEstimate?.portionGrams;
  const labelServingGrams =
    numbers === "label" && isUsableAmount(labelPortion) && labelPortion > 0 ? labelPortion : null;
  const guessLine =
    numbers === "label"
      ? labelServingGrams !== null
        ? t("portion.labelServing", { grams: formatNumber(labelServingGrams) })
        : t("portion.labelPerHundred")
      : typeof suggestedGrams === "number" && suggestedGrams > 0 && (source === "camera" || source === "text")
        ? t("portion.guessGrams", { grams: formatNumber(suggestedGrams) })
        : null;

  const guessIsAi = guessLine !== null && numbers !== "label";

  const numbersTag =
    numbers === "reference"
      ? t("confirm.tagTable")
      : numbers === "household"
        ? t("confirm.tagHouse")
        : numbers === "uncurated"
          ? t("confirm.tagUncurated")
          : numbers === "label"
            ? t("kit.source.label")
            : t("confirm.tagAi");

  const useSegments =
    portions.length > 0 &&
    portions.length <= MAX_SEGMENTS &&
    portions.every((p) => portionLabel(p).length <= MAX_SEGMENT_LABEL);
  const segmentValue = choice?.kind === "portion" ? String(choice.index) : choice?.kind === "custom" ? "custom" : null;

  const summaryTitle =
    choice?.kind === "portion"
      ? portionLabel(portions[choice.index])
      : choice?.kind === "custom"
        ? t("portion.byWeight")
        : t("portion.choose");
  const summarySub = grams !== null ? `${formatNumber(grams)} ${t("common.units.g")}` : "";

  const limitText = (limit: PortionLimit) =>
    limit.kind === "grams" ? `${formatNumber(limit.grams)} ${t("common.units.g")}` : t(`portion.limit.${limit.kind}`);
  const lowLimit = portionLimit(perHundred, "low");
  const mediumLimit = portionLimit(perHundred, "medium");

  const basisKey = numbers === "label" ? "label" : estimate ? "estimate" : "verified";

  return (
    <View style={{ flex: 1 }}>
      <Screen header={header} bottomSpace={FOOTER_SPACE + 16} testID="portion-ready">
        <AppText variant="dishName" accessibilityRole="header" style={styles.title}>
          {t("portion.howMuch")}
        </AppText>
        <View style={styles.dish}>
          {photoUri ? <Thumb uri={photoUri} /> : null}
          <View style={styles.dishText}>
            <AppText variant="personName">{name}</AppText>
            <SourceTag kind={sourceKindOf(numbers)} label={numbersTag} />
          </View>
        </View>
        {numbers === "model" ? (
          <SourceLine kind="estimate" note={t("portion.estimateNote")} testID="portion-source" />
        ) : numbers === "label" ? (
          <SourceLine kind="label" testID="portion-source" />
        ) : null}
        {guessLine ? (
          <AppText variant="bodySmall" color="inkMuted" style={styles.note} testID="portion-guess">
            {guessLine}
          </AppText>
        ) : null}
        {portions.length === 0 ? (
          <AppText variant="bodySmall" color="inkMuted" style={styles.note}>
            {t("portion.noSizes", { dish: name })}
          </AppText>
        ) : null}

        {portions.length > 0 ? (
          <View style={styles.group}>
            <AppText variant="label" color="inkSecondary" style={styles.label}>
              {t("portion.portion")}
            </AppText>
            {useSegments ? (
              <Segmented
                tall
                accessibilityLabel={t("portion.portion")}
                value={segmentValue}
                onChange={(v) => (v === "custom" ? setChoice({ kind: "custom" }) : choosePortion(Number(v)))}
                options={[
                  ...portions.map((p, i) => ({
                    value: String(i),
                    label: portionLabel(p),
                    sublabel: `${formatNumber(p.grams)} ${t("common.units.g")}`,
                    accessibilityLabel: `${portionLabel(p)}, ${formatNumber(p.grams)} ${t("common.units.g")}`,
                  })),
                  { value: "custom", label: t("portion.grams"), sublabel: t("portion.typeBelow") },
                ]}
                testID="portion-segments"
              />
            ) : (
              <ListCard>
                {portions.map((p, i) => (
                  <ListRow
                    key={`${p.labelEn}-${i}`}
                    first={i === 0}
                    title={portionLabel(p)}
                    radio={{ checked: choice?.kind === "portion" && choice.index === i }}
                    onPress={() => choosePortion(i)}
                    side={
                      <AppText variant="label" color="inkSecondary">
                        {`${formatNumber(p.grams)} ${t("common.units.g")}`}
                      </AppText>
                    }
                    accessibilityLabel={`${portionLabel(p)}, ${formatNumber(p.grams)} ${t("common.units.g")}`}
                    testID={`portion-row-${i}`}
                  />
                ))}
              </ListCard>
            )}
          </View>
        ) : null}

        <View style={[styles.group, styles.grams]}>
          <Input
            label={t("portion.enterGrams")}
            value={gramsText}
            onChangeText={changeGrams}
            onSubmitEditing={useGrams}
            keyboardType="decimal-pad"
            returnKeyType="done"
            maxLength={7}
            error={gramsError}
            right={
              <AppText variant="label" color="inkMuted">
                {t("common.units.g")}
              </AppText>
            }
            containerStyle={styles.gramsField}
            testID="portion-grams"
          />
          <Button label={t("portion.use")} variant="secondary" onPress={useGrams} testID="portion-use" />
        </View>

        {analysis ? (
          <View testID="portion-preview">
            <AppText variant="section" accessibilityRole="header" style={styles.section}>
              {t(estimate ? "portion.inGramsAbout" : "portion.inGrams", { grams: formatNumber(analysis.grams) })}
            </AppText>
            <View style={styles.grid}>
              {(["potassium", "phosphorus", "sodium"] as const).map((n) => (
                <NutrientCard
                  key={n}
                  label={t(`results.${n}`)}
                  value={atDisplayPrecision(analysis.nutrients[`${n}_mg`], "mg")}
                  unit="mg"
                  band={analysis.verdict.bands[n]}
                  estimate={estimate}
                  style={styles.cell}
                  testID={`portion-${n}`}
                />
              ))}
              <NutrientCard
                label={t("results.protein")}
                value={atDisplayPrecision(analysis.nutrients.protein_g, "g")}
                unit="g"
                estimate={estimate}
                style={styles.cell}
                testID="portion-protein"
              />
            </View>
            <VerdictBlock
              band={analysis.verdict.overall}
              drivers={analysis.verdict.drivers}
              basis={t(`results.basis.${basisKey}`)}
              basisKind={basisKey}
              style={styles.verdict}
              testID="portion-verdict"
            />
            <View style={styles.limits} testID="portion-limits">
              <AppText variant="bodySmall" color="inkSecondary">
                {t("portion.stayLow", { amount: limitText(lowLimit) })}
              </AppText>
              <AppText variant="bodySmall" color="inkSecondary">
                {t("portion.stayMedium", { amount: limitText(mediumLimit) })}
              </AppText>
            </View>
          </View>
        ) : null}
      </Screen>
      <FooterBar variant="attached" style={styles.footer}>
        <View style={styles.summary} accessible accessibilityLiveRegion="polite">
          <AppText variant="tileTitle" numberOfLines={1}>
            {summaryTitle}
          </AppText>
          {summarySub ? (
            <AppText variant="caption" color="inkMuted">
              {guessIsAi && choice?.kind !== "portion" && grams === suggestedGrams
                ? `${summarySub} · ${t("portion.aiGuess")}`
                : summarySub}
            </AppText>
          ) : null}
        </View>
        <Button label={t("portion.showResult")} onPress={showResult} disabled={grams === null} testID="portion-show" />
      </FooterBar>
    </View>
  );
}
