import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import geminiService from "../services/geminiService";
import { aiErrorMessageKey } from "../services/ai/errors";
import { useIsOnline } from "../network/NetworkProvider";
import type { ModelEstimate } from "../types/analysis";
import type { RecipeDetails } from "../types/nutrition";
import type { ScreenProps } from "../types/navigation";
import { logger } from "../utils/logger";
import { isUsableAmount, servingVerdict, type Amount } from "../utils/verdict";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  Card,
  ErrorState,
  FOOTER_SPACE,
  FooterBar,
  Icon,
  LanguageToggle,
  Notice,
  NutrientCard,
  Screen,
  ScreenHeader,
  Skeleton,
  SourceLine,
  VerdictBlock,
  formatNumber,
} from "../components/ui";

export const SERVINGS_MIN = 1;
export const SERVINGS_MAX = 12;
const DEFAULT_SERVINGS = 4;
/** A servings change waits this long for the next tap before asking the model again. */
export const SERVINGS_DEBOUNCE_MS = 700;

function clampServings(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_SERVINGS;
  return Math.min(SERVINGS_MAX, Math.max(SERVINGS_MIN, Math.round(value)));
}

/** Per-serving amount → per 100 g. Null when either the amount or the serving weight is unusable. */
function per100(perServing: Amount, servingGrams: number): number | null {
  return isUsableAmount(perServing) ? (perServing * 100) / servingGrams : null;
}

/**
 * What "Check a serving" hands to Results: one serving as an unverified model estimate.
 *
 * The recipe gives amounts for ONE serving of `nutritionPerServing.weight` grams; ModelEstimate
 * carries per-100 g values, so every amount is converted as `perServing × 100 / servingGrams`
 * (unrounded, so Results scaling back by `grams` returns the per-serving amount exactly). An amount
 * that is missing, negative or not finite stays null; it is never replaced by 0. Without a usable
 * serving weight nothing can be converted and the function returns null (the button is disabled).
 */
export function recipeServingEstimate(details: RecipeDetails): { grams: number; modelEstimate: ModelEstimate } | null {
  const n = details.nutritionPerServing;
  const grams = n?.weight;
  if (!isUsableAmount(grams) || grams === 0) return null;
  return {
    grams,
    modelEstimate: {
      dishName: details.name,
      per100g: {
        kcal: per100(n.calories, grams),
        protein_g: per100(n.macros?.protein, grams),
        carbs_g: per100(n.macros?.carbs, grams),
        fat_g: per100(n.macros?.fat, grams),
        potassium_mg: per100(n.minerals?.potassium, grams),
        phosphorus_mg: per100(n.minerals?.phosphorus, grams),
        sodium_mg: per100(n.minerals?.sodium, grams),
        calcium_mg: per100(n.minerals?.calcium, grams),
        magnesium_mg: per100(n.minerals?.magnesium, grams),
      },
      ingredients: (details.ingredients ?? []).map((i) => i.name).filter(Boolean),
      portionGrams: grams,
    },
  };
}

/** Whole mg as the cards show them (bands are taken at the same precision); unusable stays as is. */
function wholeMg(value: Amount): Amount {
  return isUsableAmount(value) ? Math.round(value) : value;
}

type Loaded = { key: string; kind: "ok"; details: RecipeDetails } | { key: string; kind: "error"; errorKey: string };

const useStyles = makeStyles((t) => ({
  header: { paddingHorizontal: 0 },
  dishName: { marginTop: t.spacing.sm },
  meta: { marginTop: 6 },
  stepper: { flexDirection: "row", alignItems: "center", gap: t.spacing.md, marginTop: 14 },
  stepperValue: { minWidth: 92, textAlign: "center" },
  notice: { marginTop: t.spacing.md },
  verdict: { marginTop: 14 },
  secH: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  secSub: { marginTop: -4, marginBottom: t.spacing.md, marginHorizontal: 2 },
  grid: { gap: 10 },
  gridRow: { flexDirection: "row", gap: 10 },
  listCard: { paddingVertical: 2, paddingHorizontal: 14 },
  ingRow: { flexDirection: "row", gap: t.spacing.md, paddingVertical: t.spacing.md },
  rowLine: { borderTopWidth: 1, borderTopColor: t.colors.border },
  ingQty: { width: 92 },
  ingName: { flex: 1 },
  step: { flexDirection: "row", gap: t.spacing.md, alignItems: "flex-start" },
  steps: { gap: t.spacing.lg, paddingHorizontal: 2 },
  stepN: {
    width: 36,
    height: 36,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: { flex: 1, paddingTop: 5 },
  change: { flexDirection: "row", gap: 10, alignItems: "flex-start", paddingVertical: t.spacing.md },
  changeIcon: { marginTop: 2 },
  ai: { marginTop: 14, gap: t.spacing.sm },
  aiNote: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  loading: { marginTop: t.spacing.xl, gap: 10 },
  disclaimer: { marginTop: t.spacing.xl, marginHorizontal: t.spacing.sm },
}));

export default function RecipeDetailsScreen({ navigation, route }: ScreenProps<"RecipeDetails">) {
  const { t } = useTranslation();
  const styles = useStyles();
  const online = useIsOnline();
  const { recipeName } = route.params;
  const [servings, setServings] = useState(() => clampServings(route.params.servings));
  /** True after a stepper tap: the next request waits SERVINGS_DEBOUNCE_MS for more taps. */
  const [debounced, setDebounced] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const wasOfflineRef = useRef(!online);

  const key = `${servings}:${attempt}`;
  const current = loaded?.key === key ? loaded : null;

  // One model call per (servings, attempt). Offline nothing is asked: the screen says so and the
  // request runs by itself when the connection returns (D-036). State is only set after a timer or
  // an await, and only while this request is still the current one.
  useEffect(() => {
    if (!online || loaded?.key === key) return;
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        try {
          const details = await geminiService.getRecipeDetails(recipeName, servings);
          if (cancelled) return;
          setLoaded({ key, kind: "ok", details });
        } catch (error) {
          if (cancelled) return;
          logger.error("Recipe details failed:", error);
          setLoaded({ key, kind: "error", errorKey: aiErrorMessageKey(error) });
        }
      },
      debounced ? SERVINGS_DEBOUNCE_MS : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [recipeName, servings, key, online, debounced, loaded?.key]);

  // A network failure retries once when the device comes back online (D-036).
  useEffect(() => {
    if (!online) {
      wasOfflineRef.current = true;
      return;
    }
    if (!wasOfflineRef.current) return;
    wasOfflineRef.current = false;
    if (loaded?.kind !== "error" || loaded.errorKey !== "ai.errors.network") return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setDebounced(false);
      setAttempt((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [online, loaded]);

  const changeServings = (delta: number) => {
    const next = clampServings(servings + delta);
    if (next === servings) return;
    setDebounced(true);
    setServings(next);
  };

  const retry = () => {
    setDebounced(false);
    setAttempt((n) => n + 1);
  };

  const goBack = () => navigation.goBack();

  const details = current?.kind === "ok" ? current.details : null;
  const estimate = details ? recipeServingEstimate(details) : null;

  const checkServing = () => {
    if (!details || !estimate) return;
    navigation.navigate("Results", {
      source: "recipe",
      foodId: null,
      grams: estimate.grams,
      weight: estimate.grams,
      modelEstimate: estimate.modelEstimate,
      foodName: details.name,
    });
  };

  const meta = details ? [details.cuisineType?.trim(), details.totalTime?.trim()].filter(Boolean).join(" · ") : "";

  const stepper = (
    <View style={styles.stepper}>
      <Button
        label="−"
        variant="secondary"
        size="sm"
        onPress={() => changeServings(-1)}
        disabled={!online || servings <= SERVINGS_MIN}
        accessibilityLabel={t("recipeDetails.fewer")}
        testID="servings-minus"
      />
      <AppText variant="tileTitle" style={styles.stepperValue} accessibilityLiveRegion="polite" testID="servings-value">
        {t("recipeDetails.serves", { count: servings })}
      </AppText>
      <Button
        label="+"
        variant="secondary"
        size="sm"
        onPress={() => changeServings(1)}
        disabled={!online || servings >= SERVINGS_MAX}
        accessibilityLabel={t("recipeDetails.more")}
        testID="servings-plus"
      />
    </View>
  );

  let body: React.ReactNode;
  if (!current && !online) {
    body = <ErrorState message={t("recipeDetails.offline")} onBack={goBack} testID="recipe-offline" />;
  } else if (!current) {
    body = (
      <View style={styles.loading} testID="recipe-loading">
        <AppText variant="bodySmall" color="inkMuted" accessibilityLiveRegion="polite">
          {attempt === 0 && !debounced ? t("recipeDetails.writing") : t("recipeDetails.rewriting", { count: servings })}
        </AppText>
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.loading}>
          <Skeleton height={44} radius={10} />
          <Skeleton width="62%" height={22} />
          <View style={styles.gridRow}>
            <Skeleton width="48%" height={120} radius={22} />
            <Skeleton width="48%" height={120} radius={22} />
          </View>
          <Skeleton width="92%" />
          <Skeleton width="78%" />
        </View>
      </View>
    );
  } else if (current.kind === "error") {
    body = (
      <ErrorState
        title={t("recipeDetails.error")}
        message={t(current.errorKey)}
        onRetry={retry}
        onBack={goBack}
        testID="recipe-error"
      />
    );
  } else {
    body = <RecipeBody details={current.details} servings={servings} />;
  }

  return (
    <>
      <Screen bottomSpace={details ? FOOTER_SPACE : 0}>
        <ScreenHeader onBack={goBack} action={<LanguageToggle />} style={styles.header} />
        <AppText variant="dishName" accessibilityRole="header" style={styles.dishName}>
          {details?.name ?? recipeName}
        </AppText>
        {meta ? (
          <AppText variant="tileTitle" color="inkSecondary" style={styles.meta}>
            {meta}
          </AppText>
        ) : null}
        {stepper}
        {!online ? (
          <Notice tone="warning" message={t("common.offlineAction")} style={styles.notice} testID="servings-offline" />
        ) : null}
        {body}
        {details && !estimate ? (
          <Notice
            tone="warning"
            message={t("recipeDetails.noWeight")}
            style={styles.notice}
            testID="recipe-no-weight"
          />
        ) : null}
        {details ? (
          <AppText variant="caption" color="inkMuted" center style={styles.disclaimer}>
            {t("recipeDetails.disclaimer")}
          </AppText>
        ) : null}
      </Screen>
      {details ? (
        <FooterBar variant="attached">
          <Button
            label={t("recipeDetails.check")}
            onPress={checkServing}
            disabled={!estimate}
            fullWidth
            testID="recipe-check-serving"
          />
        </FooterBar>
      ) : null}
    </>
  );
}

/** Everything under the stepper once the recipe is in. */
function RecipeBody({ details, servings }: { details: RecipeDetails; servings: number }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const n = details.nutritionPerServing;
  const verdict = servingVerdict({
    potassium_mg: n?.minerals?.potassium,
    phosphorus_mg: n?.minerals?.phosphorus,
    sodium_mg: n?.minerals?.sodium,
  });
  const count = Number.isFinite(details.servings) && details.servings > 0 ? details.servings : servings;
  const grams = n?.weight;
  const ingredients = (details.ingredients ?? []).filter((i) => i?.name);
  const steps = (details.instructions ?? []).filter(Boolean);
  const changes = (details.renalModifications ?? []).filter(Boolean);
  const tips = (details.tips ?? []).filter(Boolean);
  const storage = details.storage?.trim();

  return (
    <View>
      <SourceLine kind="estimate" note={t("recipeDetails.sourceNote")} testID="recipe-source" />
      <VerdictBlock
        band={verdict.overall}
        drivers={verdict.drivers}
        text={t(`recipeDetails.verdict.${verdict.overall}`)}
        basis={t("recipeDetails.basis")}
        basisKind="estimate"
        style={styles.verdict}
        testID={`recipe-verdict-${verdict.overall}`}
      />

      <AppText variant="section" accessibilityRole="header" style={styles.secH}>
        {t("recipeDetails.perServing")}
      </AppText>
      <AppText variant="bodySmall" color="inkMuted" style={styles.secSub}>
        {isUsableAmount(grams) && grams > 0
          ? t("recipeDetails.perSub", { count, grams: formatNumber(Math.round(grams)) })
          : t("recipeDetails.perSubNoWeight", { count })}
      </AppText>
      <View style={styles.grid}>
        <View style={styles.gridRow}>
          <NutrientCard
            label={t("recipeDetails.potassium")}
            value={wholeMg(n?.minerals?.potassium)}
            unit="mg"
            band={verdict.bands.potassium}
            estimate
            testID="recipe-nutrient-potassium"
          />
          <NutrientCard
            label={t("recipeDetails.phosphorus")}
            value={wholeMg(n?.minerals?.phosphorus)}
            unit="mg"
            band={verdict.bands.phosphorus}
            estimate
            testID="recipe-nutrient-phosphorus"
          />
        </View>
        <View style={styles.gridRow}>
          <NutrientCard
            label={t("recipeDetails.sodium")}
            value={wholeMg(n?.minerals?.sodium)}
            unit="mg"
            band={verdict.bands.sodium}
            estimate
            testID="recipe-nutrient-sodium"
          />
          {/* Protein has no published per-serving bands (D-041), so no level row. */}
          <NutrientCard
            label={t("recipeDetails.protein")}
            value={n?.macros?.protein}
            unit="g"
            estimate
            testID="recipe-nutrient-protein"
          />
        </View>
      </View>

      {ingredients.length > 0 ? (
        <>
          <AppText variant="section" accessibilityRole="header" style={styles.secH}>
            {t("recipeDetails.ingredients")}
          </AppText>
          <AppText variant="bodySmall" color="inkMuted" style={styles.secSub}>
            {t("recipeDetails.ingredientsFor", { count })}
          </AppText>
          <Card padding="none" style={styles.listCard}>
            {ingredients.map((ing, i) => (
              <View
                key={`${ing.name}-${i}`}
                style={[styles.ingRow, i > 0 && styles.rowLine]}
                accessible
                accessibilityLabel={[ing.amount, ing.name, ing.notes].filter(Boolean).join(", ")}
              >
                <AppText variant="label" color="inkSecondary" style={styles.ingQty}>
                  {ing.amount}
                </AppText>
                <View style={styles.ingName}>
                  <AppText variant="bodyLarge">{ing.name}</AppText>
                  {ing.notes ? (
                    <AppText variant="caption" color="inkMuted">
                      {ing.notes}
                    </AppText>
                  ) : null}
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {steps.length > 0 ? (
        <>
          <AppText variant="section" accessibilityRole="header" style={styles.secH}>
            {t("recipeDetails.steps")}
          </AppText>
          <View style={styles.steps}>
            {steps.map((step, i) => (
              <View
                key={i}
                style={styles.step}
                accessible
                accessibilityLabel={`${t("recipeDetails.stepLabel", { n: i + 1 })}. ${step}`}
              >
                <View style={styles.stepN}>
                  <AppText variant="subheading" latin>
                    {i + 1}
                  </AppText>
                </View>
                <AppText variant="bodyLarge" style={styles.stepText}>
                  {step}
                </AppText>
              </View>
            ))}
          </View>
        </>
      ) : null}

      {changes.length > 0 ? (
        <>
          <AppText variant="section" accessibilityRole="header" style={styles.secH}>
            {t("recipeDetails.changes")}
          </AppText>
          <Card padding="none" style={styles.listCard}>
            {changes.map((change, i) => (
              <View key={i} style={[styles.change, i > 0 && styles.rowLine]}>
                <Icon name="check" size={22} color={theme.colors.accentInk} style={styles.changeIcon} />
                <AppText variant="bodyLarge" style={styles.ingName}>
                  {change}
                </AppText>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {storage || tips.length > 0 ? (
        <Card padding="lg" style={styles.ai} testID="recipe-tips">
          <AppText variant="section" accessibilityRole="header">
            {t("recipeDetails.tips")}
          </AppText>
          {storage ? <AppText variant="bodyLarge">{storage}</AppText> : null}
          {tips.map((tip, i) => (
            <AppText key={i} variant="bodyLarge">
              {tip}
            </AppText>
          ))}
          <View style={styles.aiNote}>
            <Icon name="pen" size={16} color={theme.colors.inkMuted} />
            <AppText variant="caption" color="inkMuted">
              {t("recipeDetails.aiWritten")}
            </AppText>
          </View>
        </Card>
      ) : null}
    </View>
  );
}
