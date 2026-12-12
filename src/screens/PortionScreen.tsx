import { useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import type { LookupEstimate } from "../types/analysis";
import foodTableService, { type Portion } from "../services/foodTableService";
import { config } from "../config";
import { useLoad } from "../hooks/useLoad";
import {
  analysePortion,
  atDisplayPrecision,
  formLineKeyOf,
  isEstimateSource,
  localNames,
  lookupSourceKeysOf,
  numbersSourceOf,
  parseGrams,
  perHundredOf,
  portionLabelOf,
  portionLimit,
  sourceTagOf,
  type NumbersSource,
  type PortionLimit,
} from "../utils/dishAnalysis";
import { isUsableAmount, phosphateAdditiveFlag, type AdditiveFlag } from "../utils/verdict";
import { estimatedKeys, isEstimatedSource, sourceTagKeyOf, type Per100gKey } from "../utils/nutrientSources";
import { makeStyles } from "../theme/ThemeProvider";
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
  Input,
  ListRow,
  LoadingState,
  Notice,
  NutrientCard,
  Screen,
  ScreenHeader,
  Segmented,
  SourceLine,
  SourceTag,
  Thumb,
  VerdictBlock,
  formatNumber,
  useAppLanguage,
} from "../components/ui";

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
  web: { marginTop: t.spacing.sm },
  formNotice: { marginTop: t.spacing.md },
  group: { marginTop: t.spacing.xl },
  label: { marginBottom: t.spacing.sm, marginHorizontal: 2 },
  grams: { flexDirection: "row", alignItems: "flex-end", gap: t.spacing.sm },
  gramsField: { flex: 1 },
  section: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cell: { flexBasis: "47%", flexGrow: 1 },
  verdict: { marginTop: t.spacing.lg },
  limits: { marginTop: t.spacing.md, gap: 4, marginHorizontal: 2 },
  notice: { marginTop: 14 },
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
 * as an unverified estimate; a package label reads as the label's numbers, and a label value that was
 * estimated (D-060: from OFF or the AI, `modelEstimate.per100gSources`) reads "≈" with its source.
 *
 * A typed "Ask AI" answer (`aiLookup`, D-061) brings one estimate per form of the food (dry, cooked,
 * as eaten). 100 g dry has about three times the minerals of 100 g cooked, so unless the typed text
 * named the form (`aiLookup.preselected`), the user picks: until then no number, no verdict and no
 * result. That holds for a lone dry or cooked estimate too: it is offered, never assumed. Switching
 * the form recalculates the preview from that form's per-100 g values, like changing the weight does.
 */
export default function PortionScreen({ navigation, route }: ScreenProps<"Portion">) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { foodId, dishName, photoUri, modelEstimate, aiLookup, source, barcode } = route.params;
  const language = useAppLanguage();
  const maxGrams = config.app.maxWeight;

  // A model or label reading has no table row: nothing to read.
  const { state: load, reload } = useLoad(() => foodTableService.getById(foodId as string), [foodId], {
    failure: "Portion sizes did not load",
    skip: foodId ? undefined : { data: null },
  });
  // What the user picked; until then the amount comes from the suggestion (initialChoice).
  const [picked, setPicked] = useState<{ choice: Choice; text: string } | null>(null);
  const [gramsError, setGramsError] = useState<string | null>(null);
  // Typed "Ask AI": which form's estimate is in use. Null until the user picks, unless the lookup preselected one.
  const [pickedForm, setPickedForm] = useState<number | null>(aiLookup?.preselected ?? null);

  const goBack = () => navigation.goBack();
  const header = <ScreenHeader onBack={goBack} />;

  if (load.status === "loading") {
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
  if (load.status === "error" || (load.data === null && foodId)) {
    const missing = load.status === "ready";
    return (
      <Screen header={header} scroll={false} testID="portion-error">
        <ErrorState
          message={t(missing ? "portion.missing" : "portion.errorSizes", { dish: dishName })}
          onRetry={missing ? undefined : reload}
          onBack={goBack}
        />
      </Screen>
    );
  }

  const food = load.data;
  const portions = food?.portions ?? [];
  // ---- Typed "Ask AI": the estimate of the chosen form ----
  const forms: LookupEstimate[] = aiLookup?.estimates ?? [];
  const chosenForm = pickedForm !== null ? (forms[pickedForm] ?? null) : null;
  // The form is asked when there is a choice, and when the lookup did not start on one: a lone dry or
  // cooked estimate is confirmed by the user, not assumed.
  const askForm = forms.length > 1 || (forms.length === 1 && aiLookup?.preselected === null);
  /** The form is still to be picked: nothing is worked out, and no form's numbers stand in. */
  const formPending = !!aiLookup && chosenForm === null;
  /** The model's numbers in use: the chosen form's on the "Ask AI" path, else the photo or label reading. */
  const estimateInUse = aiLookup ? (chosenForm ?? undefined) : modelEstimate;
  // The prefilled amount follows the chosen form's portion guess until the user sets one (`picked`).
  const suggestedGrams = aiLookup ? (chosenForm?.portionGrams ?? undefined) : route.params.suggestedGrams;
  const { choice, text: gramsText } = picked ?? initialChoice(portions, suggestedGrams);
  const setChoice = (next: Choice) => setPicked({ choice: next, text: gramsText });
  const numbers: NumbersSource = numbersSourceOf({ food, source });
  const estimate = isEstimateSource(numbers);
  const perHundred = perHundredOf(food, estimateInUse);
  const name = localNames(food ?? { nameEn: dishName, nameGu: aiLookup?.dishNameGu ?? null }, language).name;
  const portionLabel = (p: Portion) => portionLabelOf(p, language);

  const grams =
    choice?.kind === "portion"
      ? (portions[choice.index]?.grams ?? null)
      : choice
        ? parseGrams(gramsText, maxGrams)
        : null;
  /** The amount to work with: none while the form is still to be picked. */
  const usableGrams = formPending ? null : grams;
  const analysis = usableGrams !== null ? analysePortion(perHundred, usableGrams) : null;

  const choosePortion = (index: number) => {
    setPicked({ choice: { kind: "portion", index }, text: formatNumber(portions[index].grams) });
    setGramsError(null);
  };
  const changeGrams = (text: string) => {
    setPicked({ choice: { kind: "custom" }, text });
    if (gramsError && parseGrams(text, maxGrams) !== null) setGramsError(null);
  };
  const useGrams = () => {
    const value = parseGrams(gramsText, maxGrams);
    setChoice({ kind: "custom" });
    setGramsError(value === null ? t("portion.gramsError", { max: formatNumber(maxGrams) }) : null);
  };

  const showResult = () => {
    if (usableGrams === null) return;
    navigation.navigate("Results", {
      source,
      weight: usableGrams,
      grams: usableGrams,
      foodId: food ? food.id : null,
      modelEstimate: food ? undefined : estimateInUse,
      photoUri,
      foodName: food ? undefined : dishName,
      ...(barcode ? { barcode } : {}),
      // A fresh "Ask AI" answer: Results shows its sources and Google's chip; neither is stored.
      ...(aiLookup
        ? {
            foodNameGu: aiLookup.dishNameGu ?? null,
            webSources: aiLookup.sources,
            searchSuggestionHtml: aiLookup.searchSuggestionHtml,
          }
        : route.params.webSources || route.params.searchSuggestionHtml
          ? {
              // A barcode whose gap estimate searched the web (D-062): the same two, not stored either.
              webSources: route.params.webSources,
              searchSuggestionHtml: route.params.searchSuggestionHtml,
            }
          : {}),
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

  const numbersTag = sourceTagOf(numbers);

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

  const basisKey = numbers === "label" ? "label" : estimate ? "estimate" : "verified";
  // Per-value sources: only a barcode label carries them (D-060).
  const valueSources = numbers === "label" ? modelEstimate?.per100gSources : undefined;
  const mixedCount = estimatedKeys(valueSources).length;
  const cardEstimate = (key: Per100gKey) => estimate || isEstimatedSource(valueSources?.[key]);

  // The "stays low / medium up to" lines come from K, P and Na per 100 g: "≈" (spoken "about") when
  // any of them is an estimate, like the cards.
  const limitEstimated = (["potassium_mg", "phosphorus_mg", "sodium_mg"] as const).some(cardEstimate);
  const limitText = (limit: PortionLimit, spoken = false) => {
    if (limit.kind !== "grams") return t(`portion.limit.${limit.kind}`);
    const value = formatNumber(limit.grams);
    const unit = t("common.units.g");
    if (!limitEstimated) return `${value} ${unit}`;
    return spoken ? t("kit.nutrient.about", { value, unit }) : `${APPROX}${value} ${unit}`;
  };
  const lowLimit = portionLimit(perHundred, "low");
  const mediumLimit = portionLimit(perHundred, "medium");

  // A package label's phosphate additives, as on Results: shown here when phosphorus is an estimate,
  // since the estimate may leave out what the additives add.
  const additive: AdditiveFlag =
    numbers === "label" ? phosphateAdditiveFlag(modelEstimate?.ingredients ?? null) : "unknown";
  const phosphorusEstimated = numbers === "label" && isEstimatedSource(valueSources?.phosphorus_mg);
  const cardTag = (key: Per100gKey) => {
    const tagKey = sourceTagKeyOf(valueSources?.[key]);
    return tagKey ? t(tagKey) : undefined;
  };
  const basisText =
    basisKey === "label" && mixedCount > 0 ? t("results.basis.labelMixed") : t(`results.basis.${basisKey}`);

  // ---- Typed "Ask AI": where the numbers come from, and which form they describe ----
  // One basis for the whole answer, so the line shows before a form is picked.
  const lookupSource = lookupSourceKeysOf(aiLookup?.basis);
  // Without the switch, a line says which form the numbers describe.
  const formLineKey = askForm ? null : formLineKeyOf(chosenForm);
  const formOptions = forms.map((form, index) => ({
    value: String(index),
    label: t(`portion.form.${form.state}`),
  }));

  return (
    <View style={{ flex: 1 }}>
      <Screen header={header} bottomSpace={FOOTER_SPACE + 16} testID="portion-ready">
        <AppText variant="dishName" accessibilityRole="header" style={styles.title}>
          {t("portion.howMuch")}
        </AppText>
        <View style={styles.dish}>
          {photoUri ? <Thumb uri={photoUri} testID="photo-thumb" /> : null}
          <View style={styles.dishText}>
            <AppText variant="personName">{name}</AppText>
            <SourceTag kind={numbersTag.kind} label={t(numbersTag.key)} />
          </View>
        </View>
        {aiLookup ? (
          <AppText variant="bodySmall" color="inkMuted" style={styles.note} testID="portion-typed">
            {t("confirm.youTyped", { query: aiLookup.query })}
          </AppText>
        ) : null}
        {numbers === "model" ? (
          <SourceLine
            kind="estimate"
            text={lookupSource?.text ? t(lookupSource.text) : undefined}
            note={t(lookupSource?.note ?? "portion.estimateNote")}
            testID="portion-source"
          />
        ) : numbers === "label" ? (
          <SourceLine
            kind="label"
            text={mixedCount > 0 ? t("kit.source.labelMixed", { count: mixedCount }) : undefined}
            testID="portion-source"
          />
        ) : null}
        <WebSources
          sources={aiLookup ? aiLookup.sources : route.params.webSources}
          searchSuggestionHtml={aiLookup ? aiLookup.searchSuggestionHtml : route.params.searchSuggestionHtml}
          testIDPrefix="portion"
          style={styles.web}
        />
        {formLineKey ? (
          <AppText variant="bodySmall" color="inkSecondary" style={styles.note} testID="portion-form-line">
            {t(formLineKey)}
          </AppText>
        ) : null}
        {guessLine ? (
          <AppText variant="bodySmall" color="inkMuted" style={styles.note} testID="portion-guess">
            {guessLine}
          </AppText>
        ) : null}
        {portions.length === 0 && !aiLookup ? (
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
              <Card padding="none">
                {portions.map((p, i) => (
                  <ListRow
                    key={`${p.labelEn}-${i}`}
                    divided={i > 0}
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
              </Card>
            )}
          </View>
        ) : null}

        {askForm ? (
          <View style={styles.group}>
            <AppText variant="label" color="inkSecondary" style={styles.label}>
              {t("portion.whichForm")}
            </AppText>
            <Segmented
              accessibilityLabel={t("portion.whichForm")}
              value={pickedForm !== null ? String(pickedForm) : null}
              onChange={(value) => setPickedForm(Number(value))}
              options={formOptions}
              testID="portion-form"
            />
            {formPending ? (
              <Notice
                tone={forms.length > 1 ? "info" : "warning"}
                message={t(forms.length > 1 ? "portion.chooseForm" : "portion.confirmForm")}
                style={styles.formNotice}
                testID="portion-choose-form"
              />
            ) : null}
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
                  estimate={cardEstimate(`${n}_mg`)}
                  sourceTag={cardTag(`${n}_mg`)}
                  style={styles.cell}
                  testID={`portion-${n}`}
                />
              ))}
              <NutrientCard
                label={t("results.protein")}
                value={atDisplayPrecision(analysis.nutrients.protein_g, "g")}
                unit="g"
                estimate={cardEstimate("protein_g")}
                sourceTag={cardTag("protein_g")}
                style={styles.cell}
                testID="portion-protein"
              />
            </View>
            {phosphorusEstimated ? (
              <PhosphateNotices
                additive={additive}
                phosphorusEstimated={phosphorusEstimated}
                testIDPrefix="portion"
                style={styles.notice}
              />
            ) : null}
            <VerdictBlock
              band={analysis.verdict.overall}
              drivers={analysis.verdict.drivers}
              basis={basisText}
              basisKind={basisKey}
              style={styles.verdict}
              testID="portion-verdict"
            />
            <View style={styles.limits} testID="portion-limits">
              <AppText
                variant="bodySmall"
                color="inkSecondary"
                accessibilityLabel={t("portion.stayLow", { amount: limitText(lowLimit, true) })}
                testID="portion-stay-low"
              >
                {t("portion.stayLow", { amount: limitText(lowLimit) })}
              </AppText>
              <AppText
                variant="bodySmall"
                color="inkSecondary"
                accessibilityLabel={t("portion.stayMedium", { amount: limitText(mediumLimit, true) })}
                testID="portion-stay-medium"
              >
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
        <Button
          label={t("portion.showResult")}
          onPress={showResult}
          disabled={usableGrams === null}
          testID="portion-show"
        />
      </FooterBar>
    </View>
  );
}
