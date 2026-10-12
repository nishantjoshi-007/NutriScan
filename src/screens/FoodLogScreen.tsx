import React, { useState, useCallback, useMemo, useRef } from "react";
import { View, ScrollView, Pressable, Alert, RefreshControl, Platform } from "react-native";
import { useTranslation } from "react-i18next";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { FoodLogEntry, DailyFoodLog } from "../types/foodLog";
import type { ScreenProps } from "../types/navigation";
import type { NutritionData } from "../types/nutrition";
import foodLogService from "../services/foodLogService";
import geminiService from "../services/geminiService";
import { aiErrorMessageKey, isAiError } from "../services/ai/errors";
import AddFoodModal from "../components/AddFoodModal";
import { findAnyCachedImage } from "../services/imageGenerationService";
import searchHistoryService from "../services/searchHistoryService";
import { logger } from "../utils/logger";
import { CKD_DAILY_LIMITS, percentOfLimit } from "../constants/ckdLimits";
import MedicalDisclaimer from "../components/MedicalDisclaimer";
import SafetyBadge from "../components/SafetyBadge";
import { overallSafety } from "../utils/safety";
import { addDays, fromLocalDateString, toLocalDateString, type LocalDateString } from "../utils/date";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { HIT_TARGET } from "../theme/tokens";
import {
  AppText,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FAB,
  FOOTER_SPACE,
  IconButton,
  LimitBar,
  LoadingState,
  Notice,
  Screen,
  ScreenHeader,
  SectionHeader,
  Spinner,
  useFormatAmount,
  type Unit,
} from "../components/ui";

/** The Monday-to-Sunday week (local day keys) containing `dateKey`. */
const getWeekDates = (dateKey: LocalDateString): LocalDateString[] => {
  const day = fromLocalDateString(dateKey).getDay(); // 0 = Sunday … 6 = Saturday
  const monday = addDays(dateKey, day === 0 ? -6 : 1 - day);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
};

/** BCP-47 tag for `Date#toLocale*String` from the i18n language. */
const localeTag = (language: string | undefined): string => (language?.startsWith("gu") ? "gu-IN" : "en-US");

type MealType = "breakfast" | "lunch" | "dinner" | "snack";

// Helper to categorize meals by time
const getMealType = (timestamp: number): MealType => {
  const hours = new Date(timestamp).getHours();
  if (hours >= 5 && hours < 11) return "breakfast";
  if (hours >= 11 && hours < 16) return "lunch";
  if (hours >= 16 && hours < 21) return "dinner";
  return "snack";
};

// Group entries by meal
const groupEntriesByMeal = (entries: FoodLogEntry[]): Record<MealType, FoodLogEntry[]> => {
  const grouped: Record<MealType, FoodLogEntry[]> = { breakfast: [], lunch: [], dinner: [], snack: [] };
  entries.forEach((entry) => {
    grouped[getMealType(entry.timestamp)].push(entry);
  });
  return grouped;
};

const MEAL_SECTIONS: { type: MealType; labelKey: string }[] = [
  { type: "breakfast", labelKey: "foodLog.breakfast" },
  { type: "lunch", labelKey: "foodLog.lunch" },
  { type: "dinner", labelKey: "foodLog.dinner" },
  { type: "snack", labelKey: "foodLog.snacks" },
];

const useStyles = makeStyles((t) => ({
  scroll: { flex: 1 },
  fill: { flex: 1 },
  content: { paddingHorizontal: t.spacing.lg, gap: t.spacing.xxl },
  stack: { gap: t.spacing.xxl },
  /* Previous day stays visible (dimmed, untouchable) while the next one loads: no blink. */
  switching: { opacity: 0.5 },
  datePickerDoneRow: { flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: t.spacing.lg },
  weekNavigator: { paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.lg, gap: t.spacing.md },
  monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  weekRow: { flexDirection: "row", justifyContent: "space-between" },
  dayColumn: { alignItems: "center", gap: t.spacing.xs, minWidth: HIT_TARGET, minHeight: HIT_TARGET },
  dayNumber: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "transparent",
  },
  dayNumberToday: { borderColor: t.colors.accent },
  dayNumberActive: { backgroundColor: t.colors.accent, borderColor: t.colors.accent, ...t.shadows.sm },
  summaryBars: { gap: t.spacing.lg },
  mealHeader: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, marginBottom: t.spacing.md },
  mealHeaderTitle: { flex: 1, marginBottom: 0 },
  mealList: { gap: t.spacing.sm + 2 },
  entryRow: { flexDirection: "row", alignItems: "center", gap: t.spacing.md },
  entryIcon: {
    width: 48,
    height: 48,
    borderRadius: t.radii.md,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  entryInfo: { flex: 1, gap: t.spacing.xxs },
  entryMeta: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: t.spacing.xs + 2 },
  entryCalories: { alignItems: "flex-end" },
}));

export default function FoodLogScreen({ navigation }: ScreenProps<"FoodLog">) {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const fmt = useFormatAmount();
  const locale = localeTag(i18n.language);
  // All dates are device-local YYYY-MM-DD keys (src/utils/date); never toISOString().
  const [selectedDate, setSelectedDate] = useState<LocalDateString>(() => toLocalDateString());
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const [dailyLog, setDailyLog] = useState<DailyFoodLog | null>(null);
  // A failed read shows an error with retry, never an empty day: zero totals would be wrong (D-037).
  const [loadError, setLoadError] = useState(false);
  // True while another day loads behind the current content; the first load has no content yet.
  const [switching, setSwitching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [analyzingFood, setAnalyzingFood] = useState(false);
  const [addModalVisible, setAddModalVisible] = useState(false);
  // Translated failure of the last add, shown inside the still-open modal.
  const [addError, setAddError] = useState<string | null>(null);
  // Name of the last food added; drives the success notice until the next date change or add.
  const [addedFood, setAddedFood] = useState<string | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  // Monotonic request id: a slow load for an earlier date must not overwrite a newer selection.
  const loadRequestRef = useRef(0);

  const loadFoodLogForDate = useCallback(async (date: LocalDateString) => {
    const requestId = ++loadRequestRef.current;
    const isCurrent = () => requestId === loadRequestRef.current;
    try {
      const log = await foodLogService.getFoodLogForDate(date);
      if (isCurrent()) {
        setDailyLog(log);
        setLoadError(false);
      }
    } catch (error) {
      logger.error("Failed to load food log:", error);
      if (isCurrent()) {
        // Drop whatever day was showing so stale totals can never be read as this day's.
        setDailyLog(null);
        setLoadError(true);
      }
    } finally {
      if (isCurrent()) {
        setSwitching(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadFoodLogForDate(selectedDate);
    }, [selectedDate, loadFoodLogForDate])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadFoodLogForDate(selectedDate);
  };

  const handleRetryLoad = () => {
    setLoadError(false);
    setSwitching(true);
    loadFoodLogForDate(selectedDate);
  };

  const handleDateSelect = (date: LocalDateString) => {
    if (date === selectedDate) return;
    setSelectedDate(date);
    setLoadError(false);
    setSwitching(true);
    setAddedFood(null);
  };

  const handleDatePickerChange = (event: DateTimePickerEvent, date?: Date) => {
    setShowDatePicker(Platform.OS === "ios");
    if (date) handleDateSelect(toLocalDateString(date));
  };

  const handleGoBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  // Week navigation keeps the same weekday, so the selected day (and its log) moves with the strip.
  const handlePrevWeek = () => handleDateSelect(addDays(selectedDate, -7));
  const handleNextWeek = () => handleDateSelect(addDays(selectedDate, 7));

  const closeAddModal = () => {
    setAddModalVisible(false);
    setAddError(null);
  };

  const handleAddFood = async (foodDescription: string, amount: number, unit: string) => {
    if (analyzingFood) return;
    const date = selectedDate;
    setAddError(null);
    setAddedFood(null);
    try {
      setAnalyzingFood(true);

      // The model converts the user's unit (ml, cup, piece, …) to grams; no local conversion table.
      const nutritionData = await geminiService.analyzeFoodFromText(foodDescription, amount, unit);
      const grams = nutritionData.weight;
      if (typeof grams !== "number" || !Number.isFinite(grams) || grams <= 0) {
        setAddError(t("ai.errors.invalid_response"));
        return;
      }
      const foodName = nutritionData.food?.trim() || foodDescription;

      const entry: Omit<FoodLogEntry, "id" | "timestamp"> = {
        date,
        foodName,
        weight: grams,
        calories: nutritionData.calories,
        potassium: nutritionData.minerals.potassium,
        phosphorus: nutritionData.minerals.phosphorus,
        sodium: nutritionData.minerals.sodium,
        // Keep the full analysis so tapping the entry can open it in Results.
        customNutritionData: {
          macros: nutritionData.macros,
          vitamins: nutritionData.vitamins,
          minerals: nutritionData.minerals,
          renalDiet: nutritionData.renalDiet,
        },
      };

      await foodLogService.addFoodEntry(entry);
      // Success: close the sheet and confirm inline on the log; failures stay inside the sheet.
      closeAddModal();
      setAddedFood(foodName);
      await loadFoodLogForDate(date);
    } catch (error) {
      logger.error("Failed to add food:", error);
      setAddError(t(isAiError(error) ? aiErrorMessageKey(error) : "foodLog.failedToAddEntry"));
    } finally {
      setAnalyzingFood(false);
    }
  };

  const handleEntryPress = async (entry: FoodLogEntry) => {
    try {
      const stored = await foodLogService.getFullNutritionData(entry);
      if (!stored) {
        Alert.alert(t("common.error"), t("foodLog.failedToLoadNutrition"));
        return;
      }
      // Try to find a cached image for this food (from any style or history)
      const cachedImage =
        (await findAnyCachedImage(entry.foodName)) ??
        (await searchHistoryService.findGeneratedImageForFood(entry.foodName));

      const nutritionData: NutritionData = {
        ...stored,
        food: entry.foodName,
        calories: entry.calories,
        weight: entry.weight,
      };
      navigation.navigate("Results", {
        source: "foodLog",
        weight: entry.weight,
        searchText: entry.foodName,
        foodName: entry.foodName,
        nutritionData,
        generatedImageUrl: cachedImage ?? undefined,
      });
    } catch (error) {
      logger.error("Failed to get nutrition data:", error);
      Alert.alert(t("common.error"), t("foodLog.failedToLoadNutrition"));
    }
  };

  const handleEntryDelete = (entryId: string, foodName: string) => {
    Alert.alert(t("foodLog.deleteEntry"), t("foodLog.deleteFromLog", { food: foodName }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: async () => {
          try {
            await foodLogService.deleteFoodEntry(entryId);
            await loadFoodLogForDate(selectedDate);
          } catch (error) {
            logger.error("Failed to delete entry:", error);
            Alert.alert(t("common.error"), t("foodLog.failedToDeleteEntry"));
          }
        },
      },
    ]);
  };

  const formatMonthYear = (dateKey: LocalDateString) =>
    fromLocalDateString(dateKey).toLocaleDateString(locale, { month: "long", year: "numeric" });
  const formatWeekday = (dateKey: LocalDateString) =>
    fromLocalDateString(dateKey).toLocaleDateString(locale, { weekday: "narrow" });
  const formatTime = (timestamp: number) =>
    new Date(timestamp).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", hour12: true });

  const today = toLocalDateString();
  const isToday = (dateKey: LocalDateString) => dateKey === today;
  const isSelected = (dateKey: LocalDateString) => dateKey === selectedDate;

  const totals = dailyLog?.totalNutrients || { calories: 0, potassium: 0, phosphorus: 0, sodium: 0 };
  const entries = dailyLog?.entries ?? [];
  const groupedEntries = groupEntriesByMeal(entries);

  /** One array drives the summary; labels are i18n keys, so nothing compares translated text. */
  const summaryRows: { key: string; labelKey: string; value: number; limit: number; unit: Unit }[] = [
    {
      key: "calories",
      labelKey: "foodLog.summaryCalories",
      value: totals.calories,
      limit: CKD_DAILY_LIMITS.calories,
      unit: "kcal",
    },
    {
      key: "potassium",
      labelKey: "results.potassium",
      value: totals.potassium,
      limit: CKD_DAILY_LIMITS.potassium,
      unit: "mg",
    },
    {
      key: "phosphorus",
      labelKey: "results.phosphorus",
      value: totals.phosphorus,
      limit: CKD_DAILY_LIMITS.phosphorus,
      unit: "mg",
    },
    { key: "sodium", labelKey: "results.sodium", value: totals.sodium, limit: CKD_DAILY_LIMITS.sodium, unit: "mg" },
  ];

  const renderEntry = (entry: FoodLogEntry) => (
    <Card
      key={entry.id}
      padding="sm"
      onPress={() => handleEntryPress(entry)}
      accessibilityLabel={entry.foodName}
      testID={`food-log-entry-${entry.id}`}
    >
      <View style={styles.entryRow}>
        <View style={styles.entryIcon}>
          <Ionicons name="restaurant-outline" size={22} color={theme.colors.inkMuted} />
        </View>
        <View style={styles.entryInfo}>
          <AppText variant="bodyStrong" numberOfLines={1}>
            {entry.foodName}
          </AppText>
          <View style={styles.entryMeta}>
            {/* Renal safety only from the stored assessment; missing data shows "Not assessed", never "safe". */}
            <SafetyBadge
              status={overallSafety(entry.customNutritionData?.renalDiet)}
              variant="dot"
              size="sm"
              testID={`food-log-entry-safety-${entry.id}`}
            />
            <AppText variant="tiny" color="inkMuted">
              {formatTime(entry.timestamp)}
            </AppText>
            <AppText variant="tiny" color="inkMuted">
              •
            </AppText>
            <AppText variant="tiny" color="inkMuted">
              {fmt(entry.weight, "g", 0)}
            </AppText>
          </View>
        </View>
        <View style={styles.entryCalories}>
          <AppText variant="bodyStrong">{fmt(entry.calories, "kcal", 0)}</AppText>
        </View>
        <IconButton
          icon="close"
          size={18}
          color={theme.colors.inkMuted}
          accessibilityLabel={t("common.delete")}
          onPress={() => handleEntryDelete(entry.id, entry.foodName)}
          testID={`food-log-entry-delete-${entry.id}`}
        />
      </View>
    </Card>
  );

  const renderMealSection = ({ type, labelKey }: (typeof MEAL_SECTIONS)[number]) => {
    const mealEntries = groupedEntries[type];
    // Snacks only appear once something is logged outside the three main meals.
    if (type === "snack" && mealEntries.length === 0) return null;
    const title = t(labelKey);
    const totalCalories = mealEntries.reduce((sum, e) => sum + e.calories, 0);

    return (
      <View key={type}>
        <View style={styles.mealHeader}>
          <SectionHeader title={title} style={styles.mealHeaderTitle} />
          {mealEntries.length > 0 ? (
            <AppText variant="label" color="inkSecondary">
              {fmt(totalCalories, "kcal", 0)}
            </AppText>
          ) : null}
        </View>
        {mealEntries.length > 0 ? (
          <View style={styles.mealList}>{mealEntries.map(renderEntry)}</View>
        ) : (
          <Card padding="sm">
            <EmptyState
              inline
              icon="restaurant-outline"
              title={t("foodLog.noMealLogged", { meal: title.toLowerCase() })}
              action={{ label: t("foodLog.scanYourMeal"), onPress: () => setAddModalVisible(true) }}
            />
          </Card>
        )}
      </View>
    );
  };

  return (
    <Screen scroll={false}>
      <ScreenHeader
        title={t("foodLog.title")}
        onBack={handleGoBack}
        rightIcon={{ icon: "calendar-outline", label: t("foodLog.selectDate"), onPress: () => setShowDatePicker(true) }}
      />

      {showDatePicker && (
        <View>
          <DateTimePicker
            value={fromLocalDateString(selectedDate)}
            mode="date"
            display={Platform.OS === "ios" ? "spinner" : "default"}
            onChange={handleDatePickerChange}
          />
          {Platform.OS === "ios" && (
            <View style={styles.datePickerDoneRow}>
              <Button label={t("common.done")} variant="ghost" onPress={() => setShowDatePicker(false)} />
            </View>
          )}
        </View>
      )}

      {/* Week strip */}
      <View style={styles.weekNavigator}>
        <View style={styles.monthRow}>
          <IconButton
            icon="chevron-back"
            size={20}
            accessibilityLabel={t("foodLog.previousWeek")}
            onPress={handlePrevWeek}
            testID="food-log-prev-week"
          />
          <AppText variant="subheading">{formatMonthYear(weekDates[3])}</AppText>
          <IconButton
            icon="chevron-forward"
            size={20}
            accessibilityLabel={t("foodLog.nextWeek")}
            onPress={handleNextWeek}
            testID="food-log-next-week"
          />
        </View>
        <View style={styles.weekRow}>
          {weekDates.map((date) => {
            const selected = isSelected(date);
            return (
              <Pressable
                key={date}
                style={styles.dayColumn}
                onPress={() => handleDateSelect(date)}
                testID={`food-log-day-${date}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={fromLocalDateString(date).toLocaleDateString(locale, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })}
              >
                <AppText variant="tiny" color={selected ? "accentInk" : "inkSecondary"}>
                  {formatWeekday(date)}
                </AppText>
                <View
                  style={[styles.dayNumber, isToday(date) && styles.dayNumberToday, selected && styles.dayNumberActive]}
                >
                  <AppText
                    variant={selected ? "label" : "caption"}
                    colorValue={selected ? theme.colors.onAccent : theme.colors.ink}
                  >
                    {String(fromLocalDateString(date).getDate())}
                  </AppText>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      {loadError ? (
        <View style={styles.fill} testID="food-log-error">
          <ErrorState message={t("foodLog.loadFailed")} onRetry={handleRetryLoad} />
        </View>
      ) : dailyLog === null ? (
        <LoadingState inline title={t("foodLog.loadingFoodLogs")} testID="food-log-loading" />
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + FOOTER_SPACE }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[theme.colors.accent]}
              tintColor={theme.colors.accent}
            />
          }
        >
          {addedFood ? (
            <Notice tone="success" message={t("foodLog.addedSuccess", { food: addedFood })} testID="food-log-added" />
          ) : null}

          <View
            style={[styles.stack, switching && styles.switching]}
            pointerEvents={switching ? "none" : "auto"}
            testID="food-log-content"
          >
            {/* Daily summary */}
            <View>
              <SectionHeader
                title={t("foodLog.dailySummary")}
                action={switching ? <Spinner size="small" /> : undefined}
              />
              <Card>
                <View style={styles.summaryBars}>
                  {summaryRows.map((row) => (
                    <LimitBar
                      key={row.key}
                      label={t(row.labelKey)}
                      value={row.value}
                      limit={row.limit}
                      percent={percentOfLimit(row.value, row.limit)}
                      unit={row.unit}
                      testID={`food-log-summary-${row.key}`}
                    />
                  ))}
                </View>
              </Card>
              <MedicalDisclaimer variant="compact" />
            </View>

            {entries.length === 0 ? (
              <EmptyState
                icon="restaurant-outline"
                title={t("foodLog.noFoodLoggedYet")}
                subtitle={t("foodLog.startLoggingMessage")}
                action={{ label: t("foodLog.addYourFirstFood"), onPress: () => setAddModalVisible(true), icon: "add" }}
                testID="food-log-empty"
              />
            ) : (
              MEAL_SECTIONS.map(renderMealSection)
            )}
          </View>
        </ScrollView>
      )}

      <FAB
        accessibilityLabel={t("foodLog.addFoodEntry")}
        onPress={() => setAddModalVisible(true)}
        testID="food-log-add"
      />

      <AddFoodModal
        visible={addModalVisible}
        onClose={closeAddModal}
        onSubmit={handleAddFood}
        loading={analyzingFood}
        error={addError}
      />

      {analyzingFood && (
        <LoadingState overlay title={t("foodLog.analyzingFood")} subtitle={t("foodLog.gettingNutritionInfo")} />
      )}
    </Screen>
  );
}
