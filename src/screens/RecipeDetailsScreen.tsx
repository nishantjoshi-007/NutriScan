import React, { useEffect, useRef, useState } from "react";
import { Image, StatusBar, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons/static";
import { LinearGradient } from "expo-linear-gradient";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import geminiService from "../services/geminiService";
import { aiErrorMessageKey } from "../services/ai/errors";
import { generateRecipeImage, getCachedImage } from "../services/imageGenerationService";
import { useIsOnline } from "../network/NetworkProvider";
import foodLogService from "../services/foodLogService";
import type { RecipeDetails } from "../types/nutrition";
import type { StoredNutrition } from "../types/searchHistory";
import type { ScreenProps } from "../types/navigation";
import { toLocalDateString } from "../utils/date";
import { logger } from "../utils/logger";
import { kidneyScore, nutrientLevel, overallSafety } from "../utils/safety";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";
import SafetyBadge from "../components/SafetyBadge";
import MedicalDisclaimer from "../components/MedicalDisclaimer";
import {
  AppText,
  Button,
  Card,
  Chip,
  Divider,
  ErrorState,
  FOOTER_SPACE,
  FooterBar,
  IconButton,
  LoadingState,
  Notice,
  NutrientLevelCard,
  Screen,
  ScreenHeader,
  SectionHeader,
  Spinner,
  useFormatAmount,
} from "../components/ui";

const HERO_HEIGHT = 320;
const INGREDIENT_PREVIEW = 4;
/** Two stacked footer buttons need more room than the single-button FOOTER_SPACE. */
const FOOTER_SPACE_TWO_ROWS = FOOTER_SPACE + 56;

type Tab = "ingredients" | "instructions";

const useStyles = makeStyles((t) => ({
  hero: { height: HERO_HEIGHT, backgroundColor: t.colors.surfaceAlt },
  heroImage: { width: "100%", height: "100%" },
  heroPlaceholder: { flex: 1, alignItems: "center", justifyContent: "center" },
  heroTop: { position: "absolute", top: 0, left: 0, right: 0, height: 120 },
  heroBottom: { position: "absolute", bottom: 0, left: 0, right: 0, height: 140 },
  back: { position: "absolute", left: t.spacing.lg },
  heroBadge: { position: "absolute", bottom: t.spacing.xl, left: t.spacing.lg, ...t.shadows.md },
  body: { paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.xl, gap: t.spacing.xl },
  titleBlock: { gap: t.spacing.md },
  stats: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: t.spacing.lg, rowGap: t.spacing.sm },
  stat: { flexDirection: "row", alignItems: "center", gap: t.spacing.xs },
  scorePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.xs,
    borderRadius: t.radii.pill,
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs,
  },
  levelRow: { flexDirection: "row", gap: t.spacing.md },
  calloutRow: { flexDirection: "row", alignItems: "flex-start", gap: t.spacing.md },
  calloutIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: t.colors.surface,
  },
  calloutText: { flex: 1, gap: t.spacing.xs },
  tabs: { flexDirection: "row", gap: t.spacing.sm, marginBottom: t.spacing.md },
  ingredientRow: { flexDirection: "row", alignItems: "center", gap: t.spacing.md, paddingVertical: t.spacing.md },
  ingredientIcon: {
    width: 44,
    height: 44,
    borderRadius: t.radii.sm + 2,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  ingredientText: { flex: 1, gap: t.spacing.xxs },
  step: { flexDirection: "row", gap: t.spacing.md, paddingVertical: t.spacing.sm },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: t.colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: { flex: 1 },
  infoRow: { flexDirection: "row", gap: t.spacing.md },
  infoCard: { flex: 1 },
  infoBody: { gap: t.spacing.sm },
}));

export default function RecipeDetailsScreen({ navigation, route }: ScreenProps<"RecipeDetails">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const fmt = useFormatAmount();
  const online = useIsOnline();
  const { recipeName, servings, imageUrl: passedImageUrl } = route.params;
  const [recipeDetails, setRecipeDetails] = useState<RecipeDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  /** i18n key of the error shown by ErrorState; translated at render so the effect does not depend on `t`. */
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [fetchAttempt, setFetchAttempt] = useState(0);
  const [activeTab, setActiveTab] = useState<Tab>("ingredients");
  const [showAllIngredients, setShowAllIngredients] = useState(false);
  /** undefined = still resolving; null = no image could be produced. */
  const [generatedImage, setGeneratedImage] = useState<string | null | undefined>(undefined);
  const [addingToLog, setAddingToLog] = useState(false);
  const [addedToLog, setAddedToLog] = useState(false);
  /** Why the last add-to-log did not happen; shown inline above the footer, cleared on the next tap. */
  const [logError, setLogError] = useState<string | null>(null);
  /** Set while offline so that one reconnect retries a network failure exactly once. */
  const wasOfflineRef = useRef(false);

  // Fetch while `isLoading` (mount, recipe change, retry). Offline, the model is not called at all:
  // the network error is shown straight away. State is only set after an await and only if this
  // effect is still current (no setState synchronously inside the effect, no stale response
  // overwriting a newer one). Reconnecting while loaded does not refetch (`isLoading` is false).
  useEffect(() => {
    if (!isLoading) return;
    let cancelled = false;
    const fetchRecipeDetails = async () => {
      if (!online) {
        await Promise.resolve();
        if (cancelled) return;
        setErrorKey("ai.errors.network");
        setIsLoading(false);
        return;
      }
      try {
        const details = await geminiService.getRecipeDetails(recipeName, servings);
        if (cancelled) return;
        logger.debug("Fetched recipe details for:", recipeName);
        setRecipeDetails(details);
        setErrorKey(null);
      } catch (error) {
        if (cancelled) return;
        logger.error("Error fetching recipe details:", error);
        setErrorKey(aiErrorMessageKey(error));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void fetchRecipeDetails();
    return () => {
      cancelled = true;
    };
  }, [recipeName, servings, fetchAttempt, isLoading, online]);

  // Auto-retry once when the device comes back online with the network error showing.
  useEffect(() => {
    if (!online) {
      wasOfflineRef.current = true;
      return;
    }
    if (errorKey !== "ai.errors.network" || !wasOfflineRef.current) return;
    wasOfflineRef.current = false;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setIsLoading(true);
      setErrorKey(null);
      setAddedToLog(false);
      setFetchAttempt((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [online, errorKey]);

  const retryFetch = () => {
    setIsLoading(true);
    setErrorKey(null);
    setAddedToLog(false);
    setFetchAttempt((n) => n + 1);
  };

  // Resolve a hero image only when the list did not pass one: disk cache first, then generation.
  // Offline, only the cache is read and a miss stays unresolved so generation runs on reconnect.
  useEffect(() => {
    if (passedImageUrl) return;
    let cancelled = false;
    const loadImage = async () => {
      let uri: string | null = null;
      try {
        uri = await getCachedImage(recipeName, "list");
        if (!uri && online) uri = await generateRecipeImage(recipeName);
      } catch {
        logger.debug("Failed to generate image for recipe");
      }
      if (cancelled) return;
      if (!uri && !online) return;
      setGeneratedImage(uri);
    };
    void loadImage();
    return () => {
      cancelled = true;
    };
  }, [recipeName, passedImageUrl, online]);

  const recipeImage = passedImageUrl ?? generatedImage ?? null;
  const isGeneratingImage = online && !passedImageUrl && generatedImage === undefined;

  // Grams for ONE serving as returned by the model. Never invent a weight (the old code used 100 g).
  const servingWeight = recipeDetails?.nutritionPerServing?.weight;
  const hasServingWeight = typeof servingWeight === "number" && Number.isFinite(servingWeight) && servingWeight > 0;

  const viewNutritionAnalysis = () => {
    if (!recipeDetails || !hasServingWeight) return;
    navigation.navigate("Results", {
      source: "recipe",
      weight: servingWeight,
      searchText: recipeDetails.name,
      foodName: recipeDetails.name,
      nutritionData: { ...recipeDetails.nutritionPerServing, food: recipeDetails.name },
      // Pass the recipe image to avoid regenerating
      generatedImageUrl: recipeImage ?? undefined,
    });
  };

  const handleAddToLog = async () => {
    if (!recipeDetails || !hasServingWeight || addingToLog || addedToLog) return;
    setLogError(null);
    const nutrition = recipeDetails.nutritionPerServing;
    // Never write unknown values into the daily totals.
    const { potassium, phosphorus, sodium } = nutrition.minerals ?? {};
    const { calories } = nutrition;
    if (![calories, potassium, phosphorus, sodium].every((v) => typeof v === "number" && Number.isFinite(v))) {
      setLogError(t("foodLog.incompleteNutrition"));
      return;
    }
    const customNutritionData: StoredNutrition = {
      macros: nutrition.macros,
      vitamins: nutrition.vitamins,
      minerals: nutrition.minerals,
      renalDiet: nutrition.renalDiet,
    };

    setAddingToLog(true);
    try {
      await foodLogService.addFoodEntry({
        date: toLocalDateString(),
        foodName: recipeDetails.name,
        weight: servingWeight,
        calories,
        potassium,
        phosphorus,
        sodium,
        customNutritionData,
      });
      setAddedToLog(true);
    } catch (error) {
      logger.error("Failed to add recipe to log:", error);
      setLogError(t("recipeDetails.failedToAddToLog"));
    } finally {
      setAddingToLog(false);
    }
  };

  // Loading and error both keep a header with a back chevron: there is always a way out.
  if (isLoading) {
    return (
      <Screen scroll={false}>
        <ScreenHeader title={t("recipeDetails.title")} onBack={() => navigation.goBack()} />
        <LoadingState title={t("recipeDetails.loadingRecipe")} subtitle={t("recipeDetails.loadingSubtext")} />
      </Screen>
    );
  }

  if (errorKey || !recipeDetails) {
    return (
      <Screen scroll={false}>
        <ScreenHeader title={t("recipeDetails.title")} onBack={() => navigation.goBack()} />
        <ErrorState
          message={errorKey ? t(errorKey) : t("recipeDetails.tryAgain")}
          onRetry={retryFetch}
          onBack={() => navigation.goBack()}
          testID="recipe-error"
        />
      </Screen>
    );
  }

  // Never defaults to "safe": a missing or malformed renalDiet is shown as "unknown".
  const nutrition = recipeDetails.nutritionPerServing;
  const safetyStatus = overallSafety(nutrition?.renalDiet);
  const score = kidneyScore(recipeDetails.kidneyFriendlyScore);
  const scoreTone = toneColors(theme, score === null ? "neutral" : "accent");
  const mineralCards = [
    {
      symbol: "K",
      name: t("results.potassium"),
      level: nutrientLevel(nutrition?.renalDiet, "potassiumLevel"),
      value: nutrition?.minerals?.potassium,
    },
    {
      symbol: "P",
      name: t("results.phosphorus"),
      level: nutrientLevel(nutrition?.renalDiet, "phosphorusLevel"),
      value: nutrition?.minerals?.phosphorus,
    },
    {
      symbol: "Na",
      name: t("results.sodium"),
      level: nutrientLevel(nutrition?.renalDiet, "sodiumLevel"),
      value: nutrition?.minerals?.sodium,
    },
  ] as const;
  const ingredients = recipeDetails.ingredients ?? [];
  const instructions = recipeDetails.instructions ?? [];
  const displayedIngredients = showAllIngredients ? ingredients : ingredients.slice(0, INGREDIENT_PREVIEW);
  const modifications = recipeDetails.renalModifications ?? [];
  const tips = recipeDetails.tips ?? [];
  const accentTone = toneColors(theme, "accent");

  return (
    <>
      <StatusBar barStyle="light-content" />
      <Screen
        safeTop={false}
        offlineBanner="inset"
        bottomSpace={FOOTER_SPACE_TWO_ROWS}
        contentStyle={{ paddingHorizontal: 0 }}
      >
        <View style={styles.hero}>
          {recipeImage ? (
            <Image
              source={{ uri: recipeImage }}
              style={styles.heroImage}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
              accessibilityLabel={recipeDetails.name}
            />
          ) : (
            <View style={styles.heroPlaceholder}>
              {isGeneratingImage ? <Spinner /> : <Ionicons name="restaurant" size={64} color={theme.colors.inkMuted} />}
            </View>
          )}
          <LinearGradient colors={[theme.colors.overlayStrong, "transparent"]} style={styles.heroTop} />
          <LinearGradient colors={["transparent", theme.colors.overlay]} style={styles.heroBottom} />
          <IconButton
            icon="arrow-back"
            variant="overlay"
            accessibilityLabel={t("common.back")}
            onPress={() => navigation.goBack()}
            style={[styles.back, { top: insets.top + theme.spacing.sm }]}
          />
          {/* Shown for every status, including caution, avoid and unknown */}
          <SafetyBadge status={safetyStatus} style={styles.heroBadge} testID="recipe-safety-badge" />
        </View>

        <View style={styles.body}>
          <View style={styles.titleBlock}>
            <AppText variant="title">{recipeDetails.name}</AppText>
            <View style={styles.stats}>
              {recipeDetails.totalTime ? (
                <View style={styles.stat}>
                  <Ionicons name="time-outline" size={18} color={theme.colors.inkSecondary} />
                  <AppText variant="caption" color="inkSecondary">
                    {recipeDetails.totalTime}
                  </AppText>
                </View>
              ) : null}
              <View style={styles.stat}>
                <Ionicons name="restaurant-outline" size={18} color={theme.colors.inkSecondary} />
                <AppText variant="caption" color="inkSecondary">
                  {recipeDetails.servings} {t("recipeDetails.servings")}
                </AppText>
              </View>
              <View style={styles.stat}>
                <Ionicons name="scale-outline" size={18} color={theme.colors.inkSecondary} />
                <AppText variant="caption" color="inkSecondary" testID="recipe-serving-weight">
                  {hasServingWeight
                    ? `${fmt(servingWeight, "g")} ${t("common.units.perServing")}`
                    : t("safety.notAvailable")}
                </AppText>
              </View>
              <View
                style={[styles.scorePill, { backgroundColor: scoreTone.bg }]}
                accessibilityRole="text"
                accessibilityLabel={`${t("recipeDetails.kidneyScore")}: ${
                  score === null ? t("safety.scoreUnknown") : t("recipeDetails.scoreOutOfTen", { score })
                }`}
              >
                <Ionicons name={score === null ? "help-circle" : "fitness"} size={16} color={scoreTone.fg} />
                <AppText variant="tiny" colorValue={scoreTone.ink}>
                  {score === null ? t("safety.scoreUnknown") : t("recipeDetails.scoreOutOfTen", { score })}
                </AppText>
              </View>
            </View>
          </View>

          {/* K / P / Na: level colour always paired with icon + text */}
          <View style={styles.levelRow}>
            {mineralCards.map((card) => (
              <NutrientLevelCard
                key={card.symbol}
                symbol={card.symbol}
                name={card.name}
                value={card.value}
                level={card.level}
                testID={`recipe-level-${card.symbol}`}
              />
            ))}
          </View>

          {/* Medical disclaimer: once, next to the safety overview */}
          <MedicalDisclaimer />

          {modifications.length > 0 ? (
            <Card tone="accent">
              <View style={styles.calloutRow}>
                <View style={styles.calloutIcon}>
                  <MaterialCommunityIcons name="medical-bag" size={20} color={accentTone.fg} />
                </View>
                <View style={styles.calloutText}>
                  <AppText variant="label" colorValue={accentTone.ink}>
                    {t("recipeDetails.renalModifications")}
                  </AppText>
                  <AppText variant="caption" colorValue={accentTone.ink}>
                    {modifications.join(" ")}
                  </AppText>
                </View>
              </View>
            </Card>
          ) : null}

          <View>
            <View style={styles.tabs}>
              {(["ingredients", "instructions"] as const).map((tab) => (
                <Chip
                  key={tab}
                  label={t(`recipeDetails.${tab}`)}
                  selected={activeTab === tab}
                  onPress={() => setActiveTab(tab)}
                  testID={`recipe-tab-${tab}`}
                />
              ))}
            </View>

            {activeTab === "ingredients" ? (
              <Card padding="sm">
                {displayedIngredients.map((ingredient, index) => (
                  <React.Fragment key={`${ingredient.name}-${index}`}>
                    {index > 0 ? <Divider /> : null}
                    <View style={styles.ingredientRow}>
                      <View style={styles.ingredientIcon}>
                        <MaterialCommunityIcons name="food-variant" size={20} color={theme.colors.inkMuted} />
                      </View>
                      <View style={styles.ingredientText}>
                        <AppText variant="bodyStrong">{ingredient.name}</AppText>
                        <AppText variant="caption" color="inkSecondary">
                          {ingredient.amount}
                          {ingredient.notes ? ` • ${ingredient.notes}` : ""}
                        </AppText>
                      </View>
                    </View>
                  </React.Fragment>
                ))}
                {ingredients.length > INGREDIENT_PREVIEW ? (
                  <Button
                    variant="ghost"
                    icon={showAllIngredients ? "chevron-up" : "chevron-down"}
                    label={showAllIngredients ? t("recipeDetails.showLess") : t("recipeDetails.seeAllIngredients")}
                    onPress={() => setShowAllIngredients((v) => !v)}
                  />
                ) : null}
              </Card>
            ) : (
              <Card>
                {instructions.map((instruction, index) => (
                  <View key={index} style={styles.step}>
                    <View style={styles.stepNumber}>
                      <AppText variant="tiny" colorValue={theme.colors.onAccent}>
                        {index + 1}
                      </AppText>
                    </View>
                    <AppText variant="body" color="inkSecondary" style={styles.stepText}>
                      {instruction}
                    </AppText>
                  </View>
                ))}
              </Card>
            )}
          </View>

          {recipeDetails.storage || tips.length > 0 ? (
            <View style={styles.infoRow}>
              {recipeDetails.storage ? (
                <Card tone="accent" style={styles.infoCard}>
                  <View style={styles.infoBody}>
                    <SectionHeader title={t("recipeDetails.storage")} icon="snow-outline" style={{ marginBottom: 0 }} />
                    <AppText variant="caption" colorValue={accentTone.ink}>
                      {recipeDetails.storage}
                    </AppText>
                  </View>
                </Card>
              ) : null}
              {tips.length > 0 ? (
                <Card tone="accent" style={styles.infoCard}>
                  <View style={styles.infoBody}>
                    <SectionHeader
                      title={t("recipeDetails.dietitianTip")}
                      icon="bulb-outline"
                      style={{ marginBottom: 0 }}
                    />
                    <AppText variant="caption" colorValue={accentTone.ink}>
                      {tips[0]}
                    </AppText>
                  </View>
                </Card>
              ) : null}
            </View>
          ) : null}

          {logError ? <Notice tone="danger" message={logError} testID="recipe-log-error" /> : null}
        </View>
      </Screen>

      <FooterBar variant="attached">
        <Button
          variant="secondary"
          icon="analytics-outline"
          label={t("recipeDetails.viewDetailedNutrition")}
          onPress={viewNutritionAnalysis}
          disabled={!hasServingWeight}
          testID="recipe-analyze-nutrition"
        />
        <Button
          size="lg"
          icon={addedToLog ? "checkmark-circle" : "add-circle-outline"}
          label={addedToLog ? t("common.added") : t("recipeDetails.addToLog")}
          onPress={() => void handleAddToLog()}
          disabled={!hasServingWeight || addedToLog}
          loading={addingToLog}
          testID="recipe-add-to-log"
        />
      </FooterBar>
    </>
  );
}
