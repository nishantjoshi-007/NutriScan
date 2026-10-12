import React, { useState, useEffect, useRef } from "react";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { LinearGradient } from "expo-linear-gradient";
import { File } from "expo-file-system";
import type { NutritionData } from "../types/nutrition";
import type { ScreenProps } from "../types/navigation";
import geminiService from "../services/geminiService";
import { aiErrorMessageKey, isAiError } from "../services/ai/errors";
import searchHistoryService from "../services/searchHistoryService";
import foodLogService from "../services/foodLogService";
import { getCachedImage, generateFoodImage } from "../services/imageGenerationService";
import { useIsOnline } from "../network/NetworkProvider";
import { logger } from "../utils/logger";
import { toLocalDateString } from "../utils/date";
import SafetyBadge from "../components/SafetyBadge";
import MedicalDisclaimer from "../components/MedicalDisclaimer";
import {
  AppText,
  Button,
  Card,
  Chip,
  Divider,
  ErrorState,
  EmptyState,
  FooterBar,
  FOOTER_SPACE,
  LimitRing,
  LoadingState,
  Notice,
  NutrientRow,
  Screen,
  ScreenHeader,
  SectionHeader,
  Spinner,
  useFormatAmount,
  type Unit,
} from "../components/ui";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";
import { CKD_DAILY_LIMITS, percentOfLimit } from "../constants/ckdLimits";
import {
  ACID_LOAD_LABEL_KEYS,
  SAFETY_PRESENTATION,
  acidLoad,
  confidencePercent,
  dialysisFriendly,
  fluidContentPercent,
  nutrientLevel,
  overallSafety,
  type LevelStatus,
  type SafetyStatus,
} from "../utils/safety";

/** Why the analysis is not on screen. `network` errors retry by themselves once the device reconnects. */
interface AnalysisError {
  kind: "network" | "image" | "other";
  title: string;
  message: string;
}

/** Reading the camera file failed before the model was called; shown with its own copy, never as an AI error. */
class ImageProcessingError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ImageProcessingError";
  }
}

/**
 * Normalise a passed analysis (history / recipe / food log). Legacy items may lack whole blocks:
 * missing numeric blocks render as "not available"; a missing renalDiet (or one without a flag)
 * renders as "unknown". Never invent "safe" here. Calories and confidence come from the data only.
 */
const nutritionFromSaved = (saved: Partial<NutritionData>, fallbackName: string): NutritionData => {
  const savedRenalDiet = (saved.renalDiet ?? {}) as Partial<NutritionData["renalDiet"]>;
  return {
    food: saved.food || fallbackName,
    // NaN keeps the type honest for legacy items without calories: it formats as "Not available"
    // and fails the add-to-log completeness guard.
    calories: typeof saved.calories === "number" ? saved.calories : Number.NaN,
    confidence: saved.confidence,
    macros: saved.macros ?? ({} as NutritionData["macros"]),
    vitamins: saved.vitamins ?? ({} as NutritionData["vitamins"]),
    minerals: saved.minerals ?? ({} as NutritionData["minerals"]),
    renalDiet: {
      ...savedRenalDiet,
      primaryConcerns: savedRenalDiet.primaryConcerns ?? [],
    } as NutritionData["renalDiet"],
  };
};

/** Threshold-based level for oxalates / purines. A missing number is unknown, never "low". */
const thresholdLevel = (value: unknown, highAbove: number): LevelStatus => {
  if (typeof value !== "number" || !Number.isFinite(value)) return "unknown";
  return value > highAbove ? "high" : "low";
};

/** Units are pinned in src/services/ai/schemas.ts; the UI must match them exactly. */
const MACRO_ROWS: { key: keyof NutritionData["macros"]; labelKey: string }[] = [
  { key: "protein", labelKey: "results.protein" },
  { key: "carbs", labelKey: "results.carbs" },
  { key: "fat", labelKey: "results.fat" },
  { key: "fiber", labelKey: "results.fiber" },
  { key: "sugar", labelKey: "results.sugar" },
];

const HEADLINE_MINERALS: {
  key: "potassium" | "phosphorus" | "sodium";
  levelKey: "potassiumLevel" | "phosphorusLevel" | "sodiumLevel";
  labelKey: string;
  limit: number;
}[] = [
  { key: "potassium", levelKey: "potassiumLevel", labelKey: "results.potassium", limit: CKD_DAILY_LIMITS.potassium },
  {
    key: "phosphorus",
    levelKey: "phosphorusLevel",
    labelKey: "results.phosphorus",
    limit: CKD_DAILY_LIMITS.phosphorus,
  },
  { key: "sodium", levelKey: "sodiumLevel", labelKey: "results.sodium", limit: CKD_DAILY_LIMITS.sodium },
];

const OTHER_MINERAL_ROWS: { key: keyof NutritionData["minerals"]; labelKey: string; unit: Unit }[] = [
  { key: "calcium", labelKey: "results.calcium", unit: "mg" },
  { key: "iron", labelKey: "results.iron", unit: "mg" },
  { key: "magnesium", labelKey: "results.magnesium", unit: "mg" },
  { key: "zinc", labelKey: "results.zinc", unit: "mg" },
  { key: "selenium", labelKey: "results.selenium", unit: "mcg" },
];

const VITAMIN_ROWS: { key: keyof NutritionData["vitamins"]; labelKey: string; unit: Unit }[] = [
  { key: "vitaminA", labelKey: "results.vitaminA", unit: "iu" },
  { key: "vitaminC", labelKey: "results.vitaminC", unit: "mg" },
  { key: "vitaminD", labelKey: "results.vitaminD", unit: "iu" },
  { key: "vitaminE", labelKey: "results.vitaminE", unit: "mg" },
  { key: "vitaminK", labelKey: "results.vitaminK", unit: "mcg" },
  { key: "vitaminB1", labelKey: "results.vitaminB1", unit: "mg" },
  { key: "vitaminB2", labelKey: "results.vitaminB2", unit: "mg" },
  { key: "vitaminB3", labelKey: "results.vitaminB3", unit: "mg" },
  { key: "vitaminB6", labelKey: "results.vitaminB6", unit: "mg" },
  { key: "vitaminB12", labelKey: "results.vitaminB12", unit: "mcg" },
  { key: "folate", labelKey: "results.folate", unit: "mcg" },
];

const LEVEL_TAGS = [
  { key: "potassiumLevel", labelKey: "results.potassium" },
  { key: "phosphorusLevel", labelKey: "results.phosphorus" },
  { key: "sodiumLevel", labelKey: "results.sodium" },
  { key: "proteinLevel", labelKey: "results.protein" },
] as const;

const HERO_HEIGHT = 220;

const useStyles = makeStyles((t) => ({
  scroll: { flex: 1 },
  content: { paddingHorizontal: t.spacing.lg, gap: t.spacing.lg },
  heroImageCard: { height: HERO_HEIGHT },
  heroScrim: { position: "absolute", left: 0, right: 0, bottom: 0, height: HERO_HEIGHT / 2 },
  heroCaption: {
    position: "absolute",
    left: t.spacing.xl,
    right: t.spacing.xl,
    bottom: t.spacing.xl,
    gap: t.spacing.xs,
  },
  heroPlaceholder: { minHeight: 180, alignItems: "center", justifyContent: "center", gap: t.spacing.sm },
  aiBadge: {
    position: "absolute",
    top: t.spacing.lg,
    right: t.spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.xs,
    backgroundColor: t.colors.surface,
    opacity: 0.92,
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs + 2,
    borderRadius: t.radii.pill,
  },
  confidenceBadge: {
    alignSelf: "flex-start",
    backgroundColor: t.colors.accentSoft,
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs + 2,
    borderRadius: t.radii.pill,
  },
  renalTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: t.spacing.sm },
  renalBody: { gap: t.spacing.sm, marginTop: t.spacing.sm },
  levelTags: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.sm, marginTop: t.spacing.xs },
  levelTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.xs,
    backgroundColor: t.colors.surface,
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs,
    borderRadius: t.radii.md,
    borderWidth: 1,
    borderColor: t.colors.border,
  },
  bulletRow: { flexDirection: "row", gap: t.spacing.sm },
  bullet: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
  subBlock: { marginTop: t.spacing.sm, paddingTop: t.spacing.sm, gap: t.spacing.xs },
  portionRow: { flexDirection: "row", alignItems: "center", gap: t.spacing.md },
  ringsRow: { flexDirection: "row", justifyContent: "space-around", gap: t.spacing.md },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: t.spacing.md,
    paddingVertical: t.spacing.md,
    paddingHorizontal: t.spacing.lg,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.sm },
  footerButton: { flex: 1 },
  footerPrimary: { flex: 1.4 },
}));

export default function ResultsScreen({ navigation, route }: ScreenProps<"Results">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const fmt = useFormatAmount();
  const insets = useSafeAreaInsets();
  const online = useIsOnline();
  const {
    source,
    weight,
    imageUri,
    searchText,
    nutritionData: passedNutritionData,
    foodName,
    historyId,
    generatedImageUrl: passedGeneratedImageUrl,
  } = route.params;

  // Camera and text runs call the model; everything else arrives fully formed (no loading state, no
  // effect needed). A non-analysable source with no data is an explicit empty state, never a call.
  const canAnalyze = source === "camera" || source === "text";
  const [nutritionData, setNutritionData] = useState<NutritionData | null>(() =>
    passedNutritionData
      ? nutritionFromSaved(passedNutritionData, foodName || searchText || t("results.previousAnalysis"))
      : null
  );
  // Offline at mount: no model call, the network error shows at once and the reconnect effect retries.
  const needsAnalysis = !passedNutritionData && canAnalyze;
  const [isLoading, setIsLoading] = useState(needsAnalysis && online);
  const [error, setError] = useState<AnalysisError | null>(() =>
    needsAnalysis && !online
      ? { kind: "network", title: t("results.analysisFailed"), message: t("ai.errors.network") }
      : null
  );
  const [historySaveFailed, setHistorySaveFailed] = useState(false);
  const [addingToLog, setAddingToLog] = useState(false);
  const [addedToLog, setAddedToLog] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const [generatedImage, setGeneratedImage] = useState<string | null>(passedGeneratedImageUrl || null);
  // Anything without a photo or a stored generated image gets a hero image; that load starts as soon as
  // nutrition data exists, so the spinner is on from the start.
  const needsHeroImage = !imageUri && !passedGeneratedImageUrl;
  const [isGeneratingImage, setIsGeneratingImage] = useState(needsHeroImage);

  // Analysis and image generation outlive a quick back-press; state updates after unmount are skipped
  // (persisting to history still completes). The add-to-log ref blocks a second tap before re-render.
  const isMountedRef = useRef(true);
  const addToLogInFlightRef = useRef(false);
  // True while the network error is on screen; the reconnect effect consumes it (never read in render).
  const networkErrorRef = useRef(needsAnalysis && !online);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  /** The model's clean name is the history name; the raw search text is kept separately. */
  const saveToHistory = async (data: NutritionData): Promise<string | null> => {
    try {
      return await searchHistoryService.saveSearch({
        imageUri: imageUri || data.imageUrl || "",
        generatedImageUrl: passedGeneratedImageUrl || undefined,
        weight,
        foodName: data.food,
        calories: data.calories,
        confidence: data.confidence,
        searchText: searchText || undefined,
        searchType: source === "camera" ? "food_scan" : "text_search",
        nutritionData: {
          macros: data.macros,
          vitamins: data.vitamins,
          minerals: data.minerals,
          renalDiet: data.renalDiet,
        },
      });
    } catch (error) {
      logger.error("Failed to save search to history:", error);
      return null;
    }
  };

  /**
   * Hero image when there is no photo. Runs after the history item exists so the image can be linked
   * to it: `id` is the passed `historyId` for stored items or the id returned by `saveToHistory`.
   */
  const loadHeroImage = async (food: string, id: string | null) => {
    if (!needsHeroImage) return;

    let imageUrl: string | null = null;
    try {
      imageUrl = await getCachedImage(food, "hero");
      if (!imageUrl) imageUrl = await generateFoodImage(food, "hero");
    } catch (error) {
      logger.warn("Failed to load hero image:", error);
    }
    if (isMountedRef.current) {
      setGeneratedImage(imageUrl);
      setIsGeneratingImage(false);
    }
    if (!imageUrl) return;

    // Sequential writes to the same storage key; never run these concurrently.
    try {
      await searchHistoryService.updateImageForSameFood(food, imageUrl);
      if (id) await searchHistoryService.updateGeneratedImageUrl(id, imageUrl);
    } catch (error) {
      logger.warn("Failed to link hero image to history:", error);
    }
  };

  const convertImageToBase64 = async (uri: string | undefined): Promise<string> => {
    try {
      if (!uri) {
        throw new Error("No image URI provided");
      }

      const file = new File(uri);

      // Size only, never the payload: a large photo is slow to upload but still analysable.
      if (file.exists && file.size > 4 * 1024 * 1024) {
        logger.warn("Large image selected for analysis (bytes):", file.size);
      }

      return await file.base64();
    } catch (error) {
      logger.error("Error converting image to base64:", error);
      // analyzeFood turns this into the image-processing error state.
      throw new ImageProcessingError(t("results.imageProcessingErrorMessage"), { cause: error });
    }
  };

  // Callers own the loading / error reset: on mount both already hold their initial values, and a
  // synchronous setState here would run inside the mount effect (react-hooks/set-state-in-effect).
  const analyzeFood = async () => {
    let result: NutritionData;
    try {
      if (source === "text") {
        result = await geminiService.analyzeFoodFromText(searchText ?? "", weight, "g");
      } else {
        const base64Image = await convertImageToBase64(imageUri);
        result = await geminiService.analyzeFood(base64Image, weight);
      }
    } catch (error) {
      logger.error("Error analyzing food:", error);
      if (!isMountedRef.current) return;
      if (error instanceof ImageProcessingError) {
        setError({ kind: "image", title: t("results.imageProcessingError"), message: error.message });
      } else {
        const kind = isAiError(error) && error.kind === "network" ? "network" : "other";
        networkErrorRef.current = kind === "network";
        setError({ kind, title: t("results.analysisFailed"), message: t(aiErrorMessageKey(error)) });
      }
      setIsLoading(false);
      return;
    }

    if (isMountedRef.current) {
      setNutritionData(result);
      setIsLoading(false);
    }

    // Persist even if the user has already left; only the UI updates are skipped. A failed write is
    // not silent: the result stays on screen with a warning that it is not in the history.
    const savedId = await saveToHistory(result);
    if (!isMountedRef.current) return;
    if (savedId === null) setHistorySaveFailed(true);
    await loadHeroImage(result.food, savedId);
  };

  const retryAnalysis = () => {
    networkErrorRef.current = false;
    setError(null);
    setIsLoading(true);
    analyzeFood();
  };

  // Mount-only: a passed item needs at most its hero image; otherwise run the analysis. Offline at
  // mount already shows the network error (the ref is set), so nothing is requested until reconnect.
  useEffect(() => {
    if (nutritionData) {
      loadHeroImage(nutritionData.food, historyId ?? null);
    } else if (canAnalyze && !networkErrorRef.current) {
      analyzeFood();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally once per screen instance
  }, []);

  // Reconnect: retry once when the device comes back online while the network error is showing. A
  // retry that fails again does not change `online`, so this can never loop; the button still works.
  useEffect(() => {
    if (!online || !networkErrorRef.current) return;
    retryAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the online transition triggers this
  }, [online]);

  const handleAddToLog = async () => {
    if (!nutritionData || addingToLog || addedToLog || addToLogInFlightRef.current) return;
    setLogError(null);
    // Never write unknown values into the daily totals: a legacy or partial item has no minerals.
    const { potassium, phosphorus, sodium } = nutritionData.minerals ?? {};
    const { calories } = nutritionData;
    if (![calories, potassium, phosphorus, sodium].every((v) => typeof v === "number" && Number.isFinite(v))) {
      setLogError(t("foodLog.incompleteNutrition"));
      return;
    }

    addToLogInFlightRef.current = true;
    setAddingToLog(true);
    try {
      await foodLogService.addFoodEntry({
        date: toLocalDateString(),
        foodName: nutritionData.food,
        weight,
        calories: nutritionData.calories,
        potassium: nutritionData.minerals.potassium,
        phosphorus: nutritionData.minerals.phosphorus,
        sodium: nutritionData.minerals.sodium,
      });

      // The button relabels to "Added" and disables; that is the whole confirmation.
      if (isMountedRef.current) setAddedToLog(true);
    } catch (error) {
      logger.error("Failed to add to log:", error);
      if (isMountedRef.current) setLogError(t("foodLog.failedToAddEntry"));
    } finally {
      addToLogInFlightRef.current = false;
      if (isMountedRef.current) setAddingToLog(false);
    }
  };

  const scanAnother = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: "Home" }],
    });
  };

  const goBack = () => {
    navigation.goBack();
  };

  if (isLoading) {
    return (
      <Screen scroll={false}>
        <ScreenHeader title={t("results.title")} onBack={goBack} />
        <LoadingState title={t("results.analyzingFood")} subtitle={t("results.analyzingSubtitle")} />
      </Screen>
    );
  }

  if (error) {
    return (
      <Screen scroll={false}>
        <ScreenHeader title={t("results.title")} onBack={goBack} />
        <ErrorState title={error.title} message={error.message} onRetry={retryAnalysis} onBack={goBack} />
      </Screen>
    );
  }

  if (!nutritionData) {
    return (
      <Screen scroll={false}>
        <ScreenHeader title={t("results.title")} onBack={goBack} />
        <EmptyState icon="nutrition-outline" title={t("results.noNutritionData")} />
      </Screen>
    );
  }

  const renalDiet = nutritionData.renalDiet;
  const safetyStatus = overallSafety(renalDiet);
  const safetyPresentation = SAFETY_PRESENTATION[safetyStatus];
  const safetyTone = toneColors(theme, safetyPresentation.tone);
  const confidencePct = confidencePercent(nutritionData.confidence);
  const acidLoadStatus = acidLoad(renalDiet);
  const dialysisStatus = dialysisFriendly(renalDiet);
  const dialysisKey = dialysisStatus === null ? "unknown" : dialysisStatus ? "yes" : "no";
  const dialysisSafety: SafetyStatus = dialysisStatus === null ? "unknown" : dialysisStatus ? "safe" : "caution";
  const fluidPct = fluidContentPercent(renalDiet.kidneySpecificInfo?.fluidContent);
  const primaryConcern = renalDiet.primaryConcerns?.[0];
  const recommendationLead = renalDiet.recommendation?.split(".")[0];
  const heroUri = imageUri || generatedImage;
  const heroIcon = source === "camera" ? "camera" : "sparkles";
  const additional = renalDiet.additionalMinerals;
  const kidneyInfo = renalDiet.kidneySpecificInfo;
  const antioxidants = renalDiet.antioxidants;

  return (
    <Screen scroll={false}>
      <ScreenHeader title={t("results.title")} onBack={goBack} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + FOOTER_SPACE + theme.spacing.lg }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero: the photo, the generated image, or a placeholder card while one is produced */}
        {heroUri ? (
          <Card padding="none" style={styles.heroImageCard}>
            <Image source={{ uri: heroUri }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
            <LinearGradient colors={["transparent", theme.colors.overlayStrong]} style={styles.heroScrim} />
            <View style={styles.aiBadge}>
              <Ionicons name={heroIcon} size={12} color={theme.colors.accent} />
              <AppText variant="tiny">{t("camera.aiScanner")}</AppText>
            </View>
            <View style={styles.heroCaption}>
              <AppText variant="title" color="inkInverse" numberOfLines={2}>
                {nutritionData.food}
              </AppText>
              <AppText variant="label" color="inkInverse">
                {fmt(weight, "g")}
              </AppText>
            </View>
          </Card>
        ) : (
          <Card tone="accent" style={styles.heroPlaceholder}>
            <View style={styles.aiBadge}>
              <Ionicons name={heroIcon} size={12} color={theme.colors.accent} />
              <AppText variant="tiny">{t("camera.aiScanner")}</AppText>
            </View>
            {isGeneratingImage ? <Spinner /> : <Ionicons name="restaurant" size={48} color={theme.colors.inkMuted} />}
            <AppText variant="title" center numberOfLines={2}>
              {nutritionData.food}
            </AppText>
            <AppText variant="label" color="inkSecondary">
              {fmt(weight, "g")}
            </AppText>
          </Card>
        )}

        {/* Confidence: only when the model actually scored this result */}
        {confidencePct !== null && (
          <View style={styles.confidenceBadge} accessibilityRole="text">
            <AppText variant="tiny" color="accentInk">
              {t("safety.confidence", { percent: confidencePct })}
            </AppText>
          </View>
        )}

        <MedicalDisclaimer />

        {historySaveFailed && (
          <Notice tone="warning" message={t("results.notSavedToHistory")} testID="results-history-warning" />
        )}

        {/* Renal diet assessment */}
        <Card tone={safetyPresentation.tone}>
          <View style={styles.renalTop}>
            <AppText variant="tiny" colorValue={safetyTone.ink} style={{ flex: 1 }}>
              {t("results.renalDiet")}
            </AppText>
            <SafetyBadge status={safetyStatus} variant="pill" size="sm" />
          </View>
          <View style={styles.renalBody}>
            <AppText variant="heading">
              {primaryConcern || recommendationLead || t(safetyPresentation.labelKey)}
            </AppText>
            {safetyStatus === "unknown" && (
              <AppText variant="caption" color="inkSecondary">
                {t("safety.unknownHint")}
              </AppText>
            )}
            {!!renalDiet.recommendation && (
              <AppText variant="caption" color="inkSecondary">
                {renalDiet.recommendation}
              </AppText>
            )}

            <View style={styles.levelTags}>
              {LEVEL_TAGS.map(({ key, labelKey }) => (
                <View key={key} style={styles.levelTag}>
                  <AppText variant="tiny" color="inkSecondary">
                    {t(labelKey)}
                  </AppText>
                  <SafetyBadge kind="level" status={nutrientLevel(renalDiet, key)} variant="inline" size="sm" />
                </View>
              ))}
            </View>

            {renalDiet.warnings && renalDiet.warnings.length > 0 && (
              <View style={styles.subBlock}>
                <Divider />
                <AppText variant="label" colorValue={safetyTone.ink}>
                  {t("results.warnings")}
                </AppText>
                {renalDiet.warnings.map((warning, index) => (
                  <View key={index} style={styles.bulletRow}>
                    <View style={[styles.bullet, { backgroundColor: safetyTone.fg }]} />
                    <AppText variant="caption" style={{ flex: 1 }}>
                      {warning}
                    </AppText>
                  </View>
                ))}
              </View>
            )}

            {!!renalDiet.modifications && (
              <View style={styles.subBlock}>
                <Divider />
                <AppText variant="label">{t("results.modifications")}</AppText>
                <AppText variant="caption" color="inkSecondary">
                  {renalDiet.modifications}
                </AppText>
              </View>
            )}
          </View>
        </Card>

        {/* Recommended portion */}
        {typeof renalDiet.recommendedPortionGrams === "number" && (
          <Card tone="warning">
            <View style={styles.portionRow}>
              <Ionicons name="scale-outline" size={28} color={theme.colors.warningInk} />
              <View style={{ flex: 1 }}>
                <AppText variant="tiny" color="warning">
                  {t("results.recommendedPortion")}
                </AppText>
                <AppText variant="title" colorValue={theme.colors.warningInk}>
                  {fmt(renalDiet.recommendedPortionGrams, "g")}
                </AppText>
                <AppText variant="tiny" colorValue={theme.colors.warningInk}>
                  {t("results.maxDailyAmount")}
                </AppText>
              </View>
            </View>
          </Card>
        )}

        {/* Daily limits: share of the CKD allowance; unknown values show an empty ring, never 0 % */}
        <View>
          <SectionHeader title={t("results.dailyLimits")} icon="pie-chart" />
          <Card>
            <View style={styles.ringsRow}>
              {HEADLINE_MINERALS.map(({ key, labelKey, limit }) => (
                <LimitRing
                  key={key}
                  label={t(labelKey)}
                  value={nutritionData.minerals?.[key]}
                  percent={percentOfLimit(nutritionData.minerals?.[key], limit)}
                  testID={`results-ring-${key}`}
                />
              ))}
            </View>
          </Card>
        </View>

        {/* Macronutrients */}
        <View>
          <SectionHeader title={t("results.macronutrients")} icon="analytics" />
          <Card padding="none">
            <NutrientRow label={t("results.calories")} value={nutritionData.calories} unit="kcal" />
            {MACRO_ROWS.map(({ key, labelKey }, index) => (
              <NutrientRow
                key={key}
                label={t(labelKey)}
                value={nutritionData.macros?.[key]}
                unit="g"
                last={index === MACRO_ROWS.length - 1}
              />
            ))}
          </Card>
        </View>

        {/* Minerals: K / P / Na first with their renal level, then the rest */}
        <View>
          <SectionHeader title={t("results.minerals")} icon="diamond" />
          <Card padding="none">
            {HEADLINE_MINERALS.map(({ key, levelKey, labelKey }) => (
              <NutrientRow
                key={key}
                label={t(labelKey)}
                value={nutritionData.minerals?.[key]}
                unit="mg"
                level={nutrientLevel(renalDiet, levelKey)}
              />
            ))}
            {OTHER_MINERAL_ROWS.map(({ key, labelKey, unit }, index) => (
              <NutrientRow
                key={key}
                label={t(labelKey)}
                value={nutritionData.minerals?.[key]}
                unit={unit}
                last={!additional && index === OTHER_MINERAL_ROWS.length - 1}
              />
            ))}
            {additional && (
              <>
                <NutrientRow
                  label={t("results.oxalates")}
                  value={additional.oxalates}
                  unit="mg"
                  level={thresholdLevel(additional.oxalates, 50)}
                />
                <NutrientRow
                  label={t("results.purines")}
                  value={additional.purines}
                  unit="mg"
                  level={thresholdLevel(additional.purines, 100)}
                />
                <NutrientRow label={t("results.chloride")} value={additional.chloride} unit="mg" />
                <NutrientRow label={t("results.sulfur")} value={additional.sulfur} unit="mg" last />
              </>
            )}
          </Card>
        </View>

        {/* Kidney-specific information */}
        {kidneyInfo && (
          <View>
            <SectionHeader title={t("results.kidneySpecificInfo")} icon="fitness" />
            <Card padding="none">
              <View style={styles.infoRow}>
                <AppText variant="body" color="inkSecondary" style={{ flex: 1 }}>
                  {t("results.acidLoad")}
                </AppText>
                <SafetyBadge
                  kind="level"
                  status={acidLoadStatus}
                  variant="inline"
                  size="sm"
                  label={t(ACID_LOAD_LABEL_KEYS[acidLoadStatus])}
                />
              </View>
              <Divider />
              <View style={styles.infoRow}>
                <AppText variant="body" color="inkSecondary" style={{ flex: 1 }}>
                  {t("results.dialysisFriendly")}
                </AppText>
                <SafetyBadge
                  status={dialysisSafety}
                  variant="inline"
                  size="sm"
                  label={t(`safety.dialysis.${dialysisKey}`)}
                />
              </View>
              <Divider />
              <View style={styles.infoRow}>
                <AppText variant="body" color="inkSecondary" style={{ flex: 1 }}>
                  {t("results.fluidContent")}
                </AppText>
                <Ionicons name="water" size={18} color={theme.colors.info} />
                <AppText variant="bodyStrong">{fmt(fluidPct, "percent")}</AppText>
              </View>
              {!!kidneyInfo.ckdStageRecommendations && (
                <>
                  <Divider />
                  <View style={{ padding: theme.spacing.lg, gap: theme.spacing.xs }}>
                    <AppText variant="label" color="accentInk">
                      {t("results.ckdRecommendations")}
                    </AppText>
                    <AppText variant="caption" color="inkSecondary">
                      {kidneyInfo.ckdStageRecommendations}
                    </AppText>
                  </View>
                </>
              )}
            </Card>
          </View>
        )}

        {/* Antioxidants */}
        {antioxidants?.hasAntioxidants && (
          <View>
            <SectionHeader title={t("results.antioxidants")} icon="shield-checkmark" />
            <Card style={{ gap: theme.spacing.md }}>
              {antioxidants.types && antioxidants.types.length > 0 && (
                <View style={{ gap: theme.spacing.sm }}>
                  <AppText variant="label">{t("results.typesPresent")}</AppText>
                  <View style={styles.chips}>
                    {antioxidants.types.map((type, index) => (
                      <Chip key={`${type}-${index}`} label={type} size="sm" />
                    ))}
                  </View>
                </View>
              )}
              {antioxidants.kidneyBenefits && antioxidants.kidneyBenefits.length > 0 && (
                <View style={{ gap: theme.spacing.xs }}>
                  <AppText variant="label">{t("results.kidneyBenefits")}</AppText>
                  {antioxidants.kidneyBenefits.map((benefit, index) => (
                    <View key={index} style={styles.bulletRow}>
                      <View style={[styles.bullet, { backgroundColor: theme.colors.success }]} />
                      <AppText variant="caption" color="inkSecondary" style={{ flex: 1 }}>
                        {benefit}
                      </AppText>
                    </View>
                  ))}
                </View>
              )}
            </Card>
          </View>
        )}

        {/* Vitamins: one row each, units per schema */}
        <View>
          <SectionHeader title={t("results.vitamins")} icon="medical" />
          <Card padding="none">
            {VITAMIN_ROWS.map(({ key, labelKey, unit }, index) => (
              <NutrientRow
                key={key}
                label={t(labelKey)}
                value={nutritionData.vitamins?.[key]}
                unit={unit}
                last={index === VITAMIN_ROWS.length - 1}
              />
            ))}
          </Card>
        </View>

        {logError && <Notice tone="danger" message={logError} testID="results-log-error" />}
      </ScrollView>

      <FooterBar row variant="attached">
        <Button
          label={t("results.scanAnother")}
          icon="scan"
          variant="secondary"
          onPress={scanAnother}
          style={styles.footerButton}
        />
        <Button
          testID="results-add-to-log"
          label={addedToLog ? t("common.added") : t("recipeDetails.addToLog")}
          icon={addedToLog ? "checkmark-circle" : "add-circle"}
          onPress={handleAddToLog}
          loading={addingToLog}
          disabled={addingToLog || addedToLog}
          style={styles.footerPrimary}
        />
      </FooterBar>
    </Screen>
  );
}
