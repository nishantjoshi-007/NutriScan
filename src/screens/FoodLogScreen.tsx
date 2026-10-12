import React, { useState, useCallback, useMemo, useRef } from "react";
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  RefreshControl,
  Dimensions,
  Platform,
} from "react-native";
import { Text, Spinner } from "@ui-kitten/components";
import { useTranslation } from "react-i18next";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { FoodLogEntry, DailyFoodLog } from "../types/foodLog";
import { StackNavigationProp } from "@react-navigation/stack";
import { RootStackParamList } from "../types/navigation";
import foodLogService from "../services/foodLogService";
import GeminiService from "../services/geminiService";
import { aiErrorMessageKey, isAiError } from "../services/ai/errors";
import AddFoodModal from "../components/AddFoodModal";
import imageGenerationService from "../services/imageGenerationService";
import searchHistoryService from "../services/searchHistoryService";
import { logger } from "../utils/logger";
import { CKD_DAILY_LIMITS, percentOfLimit } from "../constants/ckdLimits";
import MedicalDisclaimer from "../components/MedicalDisclaimer";
import { addDays, fromLocalDateString, toLocalDateString, type LocalDateString } from "../utils/date";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

/** The Monday-to-Sunday week (local day keys) containing `dateKey`. */
const getWeekDates = (dateKey: LocalDateString): LocalDateString[] => {
  const day = fromLocalDateString(dateKey).getDay(); // 0 = Sunday … 6 = Saturday
  const monday = addDays(dateKey, day === 0 ? -6 : 1 - day);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
};

// Helper to categorize meals by time
const getMealType = (timestamp: number): "breakfast" | "lunch" | "dinner" | "snack" => {
  const hours = new Date(timestamp).getHours();
  if (hours >= 5 && hours < 11) return "breakfast";
  if (hours >= 11 && hours < 16) return "lunch";
  if (hours >= 16 && hours < 21) return "dinner";
  return "snack";
};

// Group entries by meal
const groupEntriesByMeal = (entries: FoodLogEntry[]) => {
  const grouped = {
    breakfast: [] as FoodLogEntry[],
    lunch: [] as FoodLogEntry[],
    dinner: [] as FoodLogEntry[],
    snack: [] as FoodLogEntry[],
  };

  entries.forEach((entry) => {
    const mealType = getMealType(entry.timestamp);
    grouped[mealType].push(entry);
  });

  return grouped;
};

type FoodLogNavigationProp = StackNavigationProp<RootStackParamList>;

export default function FoodLogScreen() {
  const navigation = useNavigation<FoodLogNavigationProp>();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // All dates are device-local YYYY-MM-DD keys (src/utils/date); never toISOString().
  const [selectedDate, setSelectedDate] = useState<LocalDateString>(() => toLocalDateString());
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const [dailyLog, setDailyLog] = useState<DailyFoodLog | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [analyzingFood, setAnalyzingFood] = useState(false);
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  // Monotonic request id: a slow load for an earlier date must not overwrite a newer selection.
  const loadRequestRef = useRef(0);

  const loadFoodLogForDate = useCallback(async (date: LocalDateString) => {
    const requestId = ++loadRequestRef.current;
    const isCurrent = () => requestId === loadRequestRef.current;
    try {
      const log = await foodLogService.getFoodLogForDate(date);
      if (isCurrent()) setDailyLog(log);
    } catch (error) {
      logger.error("Failed to load food log:", error);
    } finally {
      if (isCurrent()) {
        setLoading(false);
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

  const handleDateSelect = (date: LocalDateString) => {
    if (date === selectedDate) return;
    setSelectedDate(date);
    setLoading(true);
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

  const handleAddFood = async (foodDescription: string, amount: number, unit: string) => {
    if (analyzingFood) return;
    const date = selectedDate;
    try {
      setAnalyzingFood(true);

      // The model converts the user's unit (ml, cup, piece, …) to grams; no local conversion table.
      const nutritionData = await GeminiService.analyzeFoodFromText(foodDescription, amount, unit);
      const grams = nutritionData.weight;
      if (typeof grams !== "number" || !Number.isFinite(grams) || grams <= 0) {
        Alert.alert(t("common.error"), t("ai.errors.invalid_response"));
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
      setAddModalVisible(false);
      await loadFoodLogForDate(date);
      Alert.alert(t("common.success"), t("foodLog.addedSuccess", { food: foodName }));
    } catch (error) {
      logger.error("Failed to add food:", error);
      Alert.alert(t("common.error"), t(isAiError(error) ? aiErrorMessageKey(error) : "foodLog.failedToAddEntry"));
    } finally {
      setAnalyzingFood(false);
    }
  };

  const handleEntryPress = async (entry: FoodLogEntry) => {
    try {
      const fullNutritionData = await foodLogService.getFullNutritionData(entry);
      if (fullNutritionData) {
        // Try to find a cached image for this food (from any style or history)
        let cachedImage = await imageGenerationService.findAnyCachedImage(entry.foodName);
        if (!cachedImage) {
          // Check search history for a generated image
          cachedImage = await searchHistoryService.findGeneratedImageForFood(entry.foodName);
        }

        navigation.navigate("Results", {
          imageUri: "",
          calories: entry.calories,
          weight: entry.weight,
          summary: {
            macros: fullNutritionData.macros,
            vitamins: [],
            minerals: [],
            warnings: fullNutritionData.renalDiet.warnings,
            tips: [fullNutritionData.renalDiet.modifications],
          },
          nutritionData: fullNutritionData,
          searchText: entry.foodName,
          generatedImageUrl: cachedImage || undefined,
        });
      }
    } catch (error) {
      logger.error("Failed to get nutrition data:", error);
      Alert.alert(t("common.error"), t("foodLog.failedToLoadNutrition"));
    }
  };

  const handleEntryDelete = (entryId: string, foodName: string) => {
    Alert.alert(t("foodLog.deleteEntry"), t("foodLog.deleteFromLog", { food: foodName }), [
      { text: t("home.cancel"), style: "cancel" },
      {
        text: t("home.delete"),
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

  const formatMonthYear = (dateKey: LocalDateString) => {
    return fromLocalDateString(dateKey).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  };

  const today = toLocalDateString();
  const isToday = (dateKey: LocalDateString) => dateKey === today;
  const isSelected = (dateKey: LocalDateString) => dateKey === selectedDate;

  const dayNames = ["M", "T", "W", "T", "F", "S", "S"];

  const totals = dailyLog?.totalNutrients || { calories: 0, potassium: 0, phosphorus: 0, sodium: 0 };
  const groupedEntries = dailyLog
    ? groupEntriesByMeal(dailyLog.entries)
    : { breakfast: [], lunch: [], dinner: [], snack: [] };

  const renderSummaryCard = (
    label: string,
    value: number,
    limit: number,
    unit: string,
    icon: string,
    color: string
  ) => {
    const percent = percentOfLimit(value, limit);
    return (
      <View style={styles.summaryCard}>
        <View style={styles.summaryCardHeader}>
          <Text style={styles.summaryLabel}>{label}</Text>
          <Ionicons name={icon as any} size={18} color={color} />
        </View>
        <View style={styles.summaryValueRow}>
          <Text style={[styles.summaryValue, { color: label === "Potassium" ? "#F97316" : "#111811" }]}>
            {percent === null ? t("safety.notAvailable") : value.toLocaleString()}
          </Text>
          <Text style={styles.summaryLimit}>/ {limit.toLocaleString()}</Text>
        </View>
        <Text style={[styles.summaryUnit, { color: label === "Calories" ? "#4CAF50" : "#607D62" }]}>{unit}</Text>
        <View style={styles.progressBarBg}>
          {percent !== null && <View style={[styles.progressBar, { width: `${percent}%`, backgroundColor: color }]} />}
        </View>
      </View>
    );
  };

  const renderMealSection = (title: string, entries: FoodLogEntry[], totalCalories: number) => {
    const hasMeals = entries.length > 0;

    return (
      <View style={styles.mealSection}>
        <View style={styles.mealHeader}>
          <Text style={styles.mealTitle}>{title}</Text>
          {hasMeals && <Text style={styles.mealCalories}>{totalCalories} kcal</Text>}
        </View>

        {hasMeals ? (
          entries.map((entry) => (
            <TouchableOpacity
              key={entry.id}
              style={styles.foodCard}
              onPress={() => handleEntryPress(entry)}
              activeOpacity={0.8}
            >
              <View style={styles.foodImageContainer}>
                <View style={styles.foodImagePlaceholder}>
                  <Ionicons name="restaurant-outline" size={24} color="#9CA3AF" />
                </View>
              </View>
              <View style={styles.foodInfo}>
                <Text style={styles.foodName} numberOfLines={1}>
                  {entry.foodName}
                </Text>
                <View style={styles.foodMeta}>
                  {entry.phosphorus < 100 && (
                    <View style={styles.tagLowPhos}>
                      <Text style={styles.tagLowPhosText}>{t("foodLog.lowPhos")}</Text>
                    </View>
                  )}
                  {entry.potassium < 200 && entry.phosphorus < 150 && (
                    <View style={styles.tagSafe}>
                      <Text style={styles.tagSafeText}>{t("foodLog.safe")}</Text>
                    </View>
                  )}
                  <Text style={styles.foodTime}>
                    {new Date(entry.timestamp).toLocaleTimeString("en-US", {
                      hour: "numeric",
                      minute: "2-digit",
                      hour12: true,
                    })}
                  </Text>
                  <Text style={styles.foodDot}>•</Text>
                  <Text style={styles.foodWeight}>{entry.weight}g</Text>
                </View>
              </View>
              <View style={styles.foodCaloriesContainer}>
                <Text style={styles.foodCalories}>{entry.calories}</Text>
                <Text style={styles.foodCaloriesUnit}>kcal</Text>
              </View>
              <TouchableOpacity style={styles.deleteBtn} onPress={() => handleEntryDelete(entry.id, entry.foodName)}>
                <Ionicons name="close" size={16} color="#9CA3AF" />
              </TouchableOpacity>
            </TouchableOpacity>
          ))
        ) : (
          <View style={styles.emptyMealCard}>
            <View style={styles.emptyMealIcon}>
              <Ionicons name="restaurant-outline" size={24} color="#9CA3AF" />
            </View>
            <View>
              <Text style={styles.emptyMealText}>{t("foodLog.noMealLogged", { meal: title.toLowerCase() })}</Text>
              <TouchableOpacity onPress={() => setAddModalVisible(true)}>
                <Text style={styles.emptyMealAction}>{t("foodLog.scanYourMeal")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    );
  };

  if (loading && !refreshing) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.headerBtn} onPress={handleGoBack}>
            <Ionicons name="chevron-back" size={24} color="#111811" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t("foodLog.title")}</Text>
          <View style={styles.headerSpacer} />
        </View>
        <View style={styles.loadingContent}>
          <Spinner size="large" status="success" />
          <Text style={styles.loadingText}>{t("foodLog.loadingFoodLogs")}</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerBtn} onPress={handleGoBack}>
          <Ionicons name="chevron-back" size={24} color="#111811" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t("foodLog.title")}</Text>
        <TouchableOpacity style={styles.headerBtn} onPress={() => setShowDatePicker(true)}>
          <Ionicons name="calendar-outline" size={24} color="#111811" />
        </TouchableOpacity>
      </View>

      {/* Date Picker */}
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
              <TouchableOpacity onPress={() => setShowDatePicker(false)} style={styles.datePickerDoneBtn}>
                <Text style={styles.datePickerDoneText}>{t("common.done")}</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {/* Week Navigator */}
      <View style={styles.weekNavigator}>
        <View style={styles.monthRow}>
          <TouchableOpacity style={styles.navArrow} onPress={handlePrevWeek} testID="food-log-prev-week">
            <Ionicons name="chevron-back" size={20} color="#111811" />
          </TouchableOpacity>
          <Text style={styles.monthText}>{formatMonthYear(weekDates[3])}</Text>
          <TouchableOpacity style={styles.navArrow} onPress={handleNextWeek} testID="food-log-next-week">
            <Ionicons name="chevron-forward" size={20} color="#111811" />
          </TouchableOpacity>
        </View>
        <View style={styles.weekRow}>
          {weekDates.map((date, index) => (
            <TouchableOpacity
              key={date}
              style={styles.dayColumn}
              onPress={() => handleDateSelect(date)}
              testID={`food-log-day-${date}`}
              accessibilityState={{ selected: isSelected(date) }}
            >
              <Text style={[styles.dayName, isSelected(date) && styles.dayNameActive]}>{dayNames[index]}</Text>
              <View
                style={[
                  styles.dayNumber,
                  isToday(date) && !isSelected(date) && styles.dayNumberToday,
                  isSelected(date) && styles.dayNumberActive,
                ]}
              >
                <Text style={[styles.dayNumberText, isSelected(date) && styles.dayNumberTextActive]}>
                  {fromLocalDateString(date).getDate()}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={["#4CAF50"]} />}
      >
        {/* Daily Summary */}
        <View style={styles.summarySection}>
          <Text style={styles.sectionTitle}>{t("foodLog.dailySummary")}</Text>
          <View style={styles.summaryGrid}>
            {renderSummaryCard(
              t("results.calories"),
              totals.calories,
              CKD_DAILY_LIMITS.calories,
              t("foodLog.kcal"),
              "flame-outline",
              "#4CAF50"
            )}
            {renderSummaryCard(
              t("results.potassium"),
              totals.potassium,
              CKD_DAILY_LIMITS.potassium,
              t("foodLog.milligrams"),
              "heart-outline",
              "#F97316"
            )}
            {renderSummaryCard(
              t("results.phosphorus"),
              totals.phosphorus,
              CKD_DAILY_LIMITS.phosphorus,
              t("foodLog.milligrams"),
              "water-outline",
              "#4CAF50"
            )}
            {renderSummaryCard(
              t("results.sodium"),
              totals.sodium,
              CKD_DAILY_LIMITS.sodium,
              t("foodLog.milligrams"),
              "ellipse-outline",
              "#4CAF50"
            )}
          </View>
          <MedicalDisclaimer variant="compact" />
        </View>

        {/* Meal Sections */}
        {renderMealSection(
          t("foodLog.breakfast"),
          groupedEntries.breakfast,
          groupedEntries.breakfast.reduce((sum, e) => sum + e.calories, 0)
        )}
        {renderMealSection(
          t("foodLog.lunch"),
          groupedEntries.lunch,
          groupedEntries.lunch.reduce((sum, e) => sum + e.calories, 0)
        )}
        {renderMealSection(
          t("foodLog.dinner"),
          groupedEntries.dinner,
          groupedEntries.dinner.reduce((sum, e) => sum + e.calories, 0)
        )}
        {groupedEntries.snack.length > 0 &&
          renderMealSection(
            t("foodLog.snacks"),
            groupedEntries.snack,
            groupedEntries.snack.reduce((sum, e) => sum + e.calories, 0)
          )}

        <View style={styles.bottomPadding} />
      </ScrollView>

      {/* Floating Action Button */}
      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + 72 }]}
        onPress={() => setAddModalVisible(true)}
        activeOpacity={0.9}
      >
        <Ionicons name="add" size={28} color="#FFFFFF" />
      </TouchableOpacity>

      {/* Add Food Modal */}
      <AddFoodModal
        visible={addModalVisible}
        onClose={() => setAddModalVisible(false)}
        onSubmit={handleAddFood}
        loading={analyzingFood}
      />

      {/* Analyzing Overlay */}
      {analyzingFood && (
        <View style={styles.analyzingOverlay}>
          <View style={styles.analyzingContent}>
            <Spinner size="large" status="success" />
            <Text style={styles.analyzingText}>{t("foodLog.analyzingFood")}</Text>
            <Text style={styles.analyzingSubtext}>{t("foodLog.gettingNutritionInfo")}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F6F7F6",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F6F7F6",
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: "#607D62",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: "#F6F7F6",
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  headerSpacer: {
    width: 40,
  },
  loadingContent: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#111811",
  },
  headerAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#4CAF50",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "rgba(76, 175, 80, 0.3)",
  },
  avatarText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "bold",
  },
  weekNavigator: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    backgroundColor: "#F6F7F6",
  },
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
    paddingHorizontal: 8,
  },
  navArrow: {
    padding: 4,
  },
  monthText: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
  },
  weekRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  dayColumn: {
    alignItems: "center",
    gap: 8,
  },
  dayName: {
    fontSize: 12,
    fontWeight: "500",
    color: "#607D62",
  },
  dayNameActive: {
    color: "#4CAF50",
    fontWeight: "bold",
  },
  dayNumber: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
  },
  dayNumberToday: {
    borderWidth: 1.5,
    borderColor: "#4CAF50",
  },
  dayNumberActive: {
    backgroundColor: "#4CAF50",
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  dayNumberText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#111811",
  },
  dayNumberTextActive: {
    color: "#FFFFFF",
    fontWeight: "bold",
  },
  scrollView: {
    flex: 1,
    paddingHorizontal: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  summarySection: {
    marginBottom: 24,
  },
  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  summaryCard: {
    width: (SCREEN_WIDTH - 44) / 2,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.05)",
  },
  summaryCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  summaryLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: "#607D62",
  },
  summaryValueRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
  },
  summaryValue: {
    fontSize: 24,
    fontWeight: "bold",
  },
  summaryLimit: {
    fontSize: 12,
    color: "#9CA3AF",
  },
  summaryUnit: {
    fontSize: 12,
    fontWeight: "500",
    marginTop: 2,
  },
  progressBarBg: {
    height: 6,
    backgroundColor: "#F3F4F6",
    borderRadius: 3,
    marginTop: 8,
    overflow: "hidden",
  },
  progressBar: {
    height: "100%",
    borderRadius: 3,
  },
  mealSection: {
    marginBottom: 20,
  },
  mealHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  mealTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
  },
  mealCalories: {
    fontSize: 14,
    fontWeight: "500",
    color: "#607D62",
  },
  foodCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.05)",
  },
  foodImageContainer: {
    marginRight: 12,
  },
  foodImagePlaceholder: {
    width: 56,
    height: 56,
    borderRadius: 12,
    backgroundColor: "#FEF3C7",
    justifyContent: "center",
    alignItems: "center",
  },
  foodInfo: {
    flex: 1,
  },
  foodName: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 4,
  },
  foodMeta: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  tagLowPhos: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  tagLowPhosText: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#15803D",
    letterSpacing: 0.5,
  },
  tagSafe: {
    backgroundColor: "rgba(76, 175, 80, 0.2)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  tagSafeText: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#4CAF50",
    letterSpacing: 0.5,
  },
  foodTime: {
    fontSize: 12,
    color: "#9CA3AF",
  },
  foodDot: {
    fontSize: 12,
    color: "#9CA3AF",
  },
  foodWeight: {
    fontSize: 12,
    color: "#9CA3AF",
  },
  foodCaloriesContainer: {
    alignItems: "flex-end",
    marginRight: 8,
  },
  foodCalories: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#111811",
  },
  foodCaloriesUnit: {
    fontSize: 10,
    color: "#9CA3AF",
  },
  deleteBtn: {
    padding: 4,
  },
  emptyMealCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(0,0,0,0.1)",
    gap: 16,
  },
  emptyMealIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
  },
  emptyMealText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#607D62",
  },
  emptyMealAction: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#4CAF50",
    marginTop: 4,
  },
  bottomPadding: {
    height: 20,
  },
  datePickerDoneRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  datePickerDoneBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  datePickerDoneText: {
    color: "#4CAF50",
    fontWeight: "600",
    fontSize: 16,
  },
  fab: {
    position: "absolute",
    bottom: 72,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#4CAF50",
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
  analyzingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.7)",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 1000,
  },
  analyzingContent: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 32,
    alignItems: "center",
  },
  analyzingText: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
    marginTop: 16,
  },
  analyzingSubtext: {
    fontSize: 14,
    color: "#607D62",
    marginTop: 8,
  },
});
