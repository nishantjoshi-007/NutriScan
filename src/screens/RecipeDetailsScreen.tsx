import React, { useState, useEffect } from "react";
import {
  StyleSheet,
  ScrollView,
  Alert,
  View,
  TouchableOpacity,
  Dimensions,
  Image,
  StatusBar,
  ActivityIndicator,
} from "react-native";
import { Layout, Text, Spinner } from "@ui-kitten/components";
import { useTranslation } from "react-i18next";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import GeminiService from "../services/geminiService";
import { aiErrorMessageKey } from "../services/ai/errors";
import { RecipeDetails } from "../types/nutrition";
import type { StoredNutrition } from "../types/searchHistory";
import foodLogService from "../services/foodLogService";
import { toLocalDateString } from "../utils/date";
import { RecipeDetailsScreenProps } from "../types/navigation";
import imageGenerationService from "../services/imageGenerationService";
import { logger } from "../utils/logger";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LEVEL_PRESENTATION, kidneyScore, nutrientLevel, overallSafety } from "../utils/safety";
import SafetyBadge from "../components/SafetyBadge";
import MedicalDisclaimer from "../components/MedicalDisclaimer";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const HERO_HEIGHT = 320;

export default function RecipeDetailsScreen({ navigation, route }: RecipeDetailsScreenProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { recipeName, servings, imageUrl: passedImageUrl } = route.params;
  const [recipeDetails, setRecipeDetails] = useState<RecipeDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"ingredients" | "instructions">("ingredients");
  const [showAllIngredients, setShowAllIngredients] = useState(false);
  const [recipeImage, setRecipeImage] = useState<string | null>(passedImageUrl || null);
  const [isGeneratingImage, setIsGeneratingImage] = useState(!passedImageUrl);
  const [addingToLog, setAddingToLog] = useState(false);

  const [fetchAttempt, setFetchAttempt] = useState(0);

  // Fetch on mount, when the recipe changes, and on retry. State is only set after the await
  // and only if this effect is still current (no setState synchronously inside the effect, no
  // stale response overwriting a newer one).
  useEffect(() => {
    let cancelled = false;
    const fetchRecipeDetails = async () => {
      try {
        const details = await GeminiService.getRecipeDetails(recipeName, servings);
        if (cancelled) return;
        logger.debug("Fetched recipe details for:", recipeName);
        setRecipeDetails(details);
        setError(null);
      } catch (error) {
        if (cancelled) return;
        logger.error("Error fetching recipe details:", error);
        const message = t(aiErrorMessageKey(error));
        Alert.alert(t("common.error"), message, [{ text: t("common.ok") }]);
        setError(message);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    fetchRecipeDetails();
    return () => {
      cancelled = true;
    };
  }, [recipeName, servings, fetchAttempt, t]);

  const retryFetch = () => {
    setIsLoading(true);
    setError(null);
    setFetchAttempt((n) => n + 1);
  };

  // Generate AI image for recipe only if not already provided
  useEffect(() => {
    const generateOrLoadImage = async () => {
      // Use passed image if available
      if (passedImageUrl) {
        setRecipeImage(passedImageUrl);
        setIsGeneratingImage(false);
        return;
      }

      setIsGeneratingImage(true);
      try {
        // Check cache first (recipe images use "hero" style internally)
        const cachedImage = await imageGenerationService.getCachedImage(recipeName, "list");
        if (cachedImage) {
          setRecipeImage(cachedImage);
        } else {
          // Generate new image
          const generatedImage = await imageGenerationService.generateRecipeImage(recipeName);
          if (generatedImage) {
            setRecipeImage(generatedImage);
          }
        }
      } catch {
        logger.debug("Failed to generate image for recipe");
      } finally {
        setIsGeneratingImage(false);
      }
    };
    generateOrLoadImage();
  }, [recipeName, passedImageUrl]);

  // Grams for ONE serving as returned by the model. Never invent a weight (the old code used 100 g).
  const servingWeight = recipeDetails?.nutritionPerServing?.weight;
  const hasServingWeight = typeof servingWeight === "number" && Number.isFinite(servingWeight) && servingWeight > 0;

  const viewNutritionAnalysis = () => {
    if (!recipeDetails || !hasServingWeight) return;

    navigation.navigate("Results", {
      imageUri: "",
      weight: servingWeight,
      calories: recipeDetails.nutritionPerServing.calories,
      searchText: `Recipe: ${recipeDetails.name}`,
      nutritionData: recipeDetails.nutritionPerServing,
      summary: {
        macros: recipeDetails.nutritionPerServing.macros,
        vitamins: [],
        minerals: [],
        warnings: recipeDetails.nutritionPerServing.renalDiet.warnings || [],
        tips: recipeDetails.renalModifications || [],
      },
      // Pass the recipe image to avoid regenerating
      generatedImageUrl: recipeImage || undefined,
    });
  };

  const handleAddToLog = async () => {
    if (!recipeDetails || !hasServingWeight || addingToLog) return;
    const nutrition = recipeDetails.nutritionPerServing;
    // Never write unknown values into the daily totals.
    const { potassium, phosphorus, sodium } = nutrition.minerals ?? {};
    const { calories } = nutrition;
    if (![calories, potassium, phosphorus, sodium].every((v) => typeof v === "number" && Number.isFinite(v))) {
      Alert.alert(t("common.error"), t("foodLog.incompleteNutrition"));
      return;
    }
    const customNutritionData: StoredNutrition = {
      macros: nutrition.macros,
      vitamins: nutrition.vitamins,
      minerals: nutrition.minerals,
      renalDiet: nutrition.renalDiet,
    };

    try {
      setAddingToLog(true);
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
      Alert.alert(t("common.success"), t("foodLog.addedSuccess", { food: recipeDetails.name }), [
        { text: t("common.ok") },
      ]);
    } catch (error) {
      logger.error("Failed to add recipe to log:", error);
      Alert.alert(t("common.error"), t("recipeDetails.failedToAddToLog"));
    } finally {
      setAddingToLog(false);
    }
  };

  if (isLoading) {
    return (
      <Layout style={styles.container}>
        <View style={styles.loadingContainer}>
          <Spinner size="giant" status="success" />
          <Text style={styles.loadingText}>{t("recipeDetails.loadingRecipe")}</Text>
          <Text style={styles.loadingSubtext}>{t("recipeDetails.loadingSubtext")}</Text>
        </View>
      </Layout>
    );
  }

  if (error || !recipeDetails) {
    return (
      <Layout style={styles.container}>
        <View style={styles.errorContainer}>
          <View style={styles.errorIconContainer}>
            <Ionicons name="alert-circle-outline" size={64} color="#9CA3AF" />
          </View>
          <Text style={styles.errorTitle}>{t("recipeDetails.loadingFailed")}</Text>
          <Text style={styles.errorText}>{error || t("recipeDetails.tryAgain")}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={retryFetch}>
            <Ionicons name="refresh" size={20} color="#FFFFFF" />
            <Text style={styles.retryButtonText}>{t("recipeDetails.retry")}</Text>
          </TouchableOpacity>
        </View>
      </Layout>
    );
  }

  // Never defaults to "safe": a missing or malformed renalDiet is shown as "unknown".
  const safetyStatus = overallSafety(recipeDetails.nutritionPerServing?.renalDiet);
  const score = kidneyScore(recipeDetails.kidneyFriendlyScore);
  const nutrition = recipeDetails.nutritionPerServing;
  const mineralCards = [
    { symbol: "K", level: nutrientLevel(nutrition.renalDiet, "potassiumLevel"), value: nutrition.minerals?.potassium },
    {
      symbol: "P",
      level: nutrientLevel(nutrition.renalDiet, "phosphorusLevel"),
      value: nutrition.minerals?.phosphorus,
    },
    { symbol: "Na", level: nutrientLevel(nutrition.renalDiet, "sodiumLevel"), value: nutrition.minerals?.sodium },
  ] as const;
  const displayedIngredients = showAllIngredients ? recipeDetails.ingredients : recipeDetails.ingredients.slice(0, 4);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Hero Image Section */}
        <View style={styles.heroContainer}>
          {recipeImage ? (
            <Image source={{ uri: recipeImage }} style={styles.heroImage} />
          ) : (
            <View style={[styles.heroImage, styles.heroPlaceholder]}>
              {isGeneratingImage ? (
                <ActivityIndicator size="large" color="#4CAF50" />
              ) : (
                <Ionicons name="restaurant" size={64} color="#9CA3AF" />
              )}
            </View>
          )}

          {/* Top Gradient Overlay */}
          <LinearGradient colors={["rgba(0,0,0,0.6)", "transparent"]} style={styles.topGradient} />

          {/* Bottom Gradient Overlay */}
          <LinearGradient colors={["transparent", "rgba(246,247,246,0.9)", "#F6F7F6"]} style={styles.bottomGradient} />

          {/* Back Button */}
          <TouchableOpacity
            style={[styles.backButton, { top: insets.top + 8 }]}
            onPress={() => navigation.goBack()}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          {/* Safety Badge: shown for every status, including caution, avoid and unknown */}
          <SafetyBadge status={safetyStatus} style={styles.safetyBadge} testID="recipe-safety-badge" />
        </View>

        {/* Main Content */}
        <View style={styles.contentContainer}>
          {/* Title & Quick Stats */}
          <View style={styles.titleSection}>
            <Text style={styles.recipeTitle}>{recipeDetails.name}</Text>
            <View style={styles.quickStats}>
              <View style={styles.statItem}>
                <Ionicons name="time-outline" size={18} color="#6B7280" />
                <Text style={styles.statText}>{recipeDetails.totalTime}</Text>
              </View>
              <View style={styles.statItem}>
                <Ionicons name="restaurant-outline" size={18} color="#6B7280" />
                <Text style={styles.statText}>
                  {recipeDetails.servings} {t("recipeDetails.servings")}
                </Text>
              </View>
              <View style={styles.statItem}>
                <Ionicons name="scale-outline" size={18} color="#6B7280" />
                <Text style={styles.statText} testID="recipe-serving-weight">
                  {hasServingWeight
                    ? `${servingWeight} ${t("weight.grams")} ${t("weight.perServing")}`
                    : t("safety.notAvailable")}
                </Text>
              </View>
              <View style={[styles.kidneyScoreItem, score === null && styles.kidneyScoreItemUnknown]}>
                <Ionicons
                  name={score === null ? "help-circle" : "fitness"}
                  size={18}
                  color={score === null ? "#6B7280" : "#4CAF50"}
                />
                <Text style={[styles.kidneyScoreText, score === null && styles.kidneyScoreTextUnknown]}>
                  {score === null ? t("safety.scoreUnknown") : `${score}/10`}
                </Text>
              </View>
            </View>
          </View>

          {/* Renal Safety Cards: level colour always paired with icon + text */}
          <View style={styles.safetyCardsContainer}>
            {mineralCards.map(({ symbol, level, value }) => (
              <View key={symbol} style={styles.safetyCard}>
                <View style={[styles.mineralBadge, { backgroundColor: LEVEL_PRESENTATION[level].bgColor }]}>
                  <Text style={[styles.mineralSymbol, { color: LEVEL_PRESENTATION[level].color }]}>{symbol}</Text>
                </View>
                <SafetyBadge kind="level" status={level} variant="inline" size="sm" style={styles.mineralLevel} />
                <Text style={styles.mineralValue}>
                  {typeof value === "number" ? `${value}mg` : t("safety.notAvailable")}
                </Text>
              </View>
            ))}
          </View>

          {/* Medical disclaimer: once, next to the safety overview */}
          <MedicalDisclaimer style={styles.disclaimer} />

          {/* Renal Modifications Box */}
          {recipeDetails.renalModifications && recipeDetails.renalModifications.length > 0 && (
            <View style={styles.modificationsBox}>
              <View style={styles.modificationsHeader}>
                <View style={styles.modificationsIcon}>
                  <MaterialCommunityIcons name="medical-bag" size={20} color="#4CAF50" />
                </View>
                <View style={styles.modificationsTextContainer}>
                  <Text style={styles.modificationsTitle}>{t("recipeDetails.renalModifications")}</Text>
                  <Text style={styles.modificationsDescription}>{recipeDetails.renalModifications.join(" ")}</Text>
                </View>
              </View>
            </View>
          )}

          {/* Tabbed Content */}
          <View style={styles.tabContainer}>
            <View style={styles.tabHeader}>
              <TouchableOpacity
                style={[styles.tab, activeTab === "ingredients" && styles.activeTab]}
                onPress={() => setActiveTab("ingredients")}
              >
                <Text style={[styles.tabText, activeTab === "ingredients" && styles.activeTabText]}>
                  {t("recipeDetails.ingredients")}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tab, activeTab === "instructions" && styles.activeTab]}
                onPress={() => setActiveTab("instructions")}
              >
                <Text style={[styles.tabText, activeTab === "instructions" && styles.activeTabText]}>
                  {t("recipeDetails.instructions")}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Tab Content */}
            {activeTab === "ingredients" ? (
              <View style={styles.tabContent}>
                {displayedIngredients.map((ingredient, index) => (
                  <View key={index} style={styles.ingredientItem}>
                    <View style={styles.ingredientInfo}>
                      <View style={styles.ingredientImagePlaceholder}>
                        <MaterialCommunityIcons name="food-variant" size={20} color="#9CA3AF" />
                      </View>
                      <View style={styles.ingredientText}>
                        <Text style={styles.ingredientName}>{ingredient.name}</Text>
                        <Text style={styles.ingredientAmount}>
                          {ingredient.amount}
                          {ingredient.notes ? ` • ${ingredient.notes}` : ""}
                        </Text>
                      </View>
                    </View>
                    <Ionicons name="checkmark-circle-outline" size={24} color="#D1D5DB" />
                  </View>
                ))}

                {recipeDetails.ingredients.length > 4 && (
                  <TouchableOpacity
                    style={styles.seeAllButton}
                    onPress={() => setShowAllIngredients(!showAllIngredients)}
                  >
                    <Text style={styles.seeAllText}>
                      {showAllIngredients ? t("recipeDetails.showLess") : t("recipeDetails.seeAllIngredients")}
                    </Text>
                    <Ionicons name={showAllIngredients ? "chevron-up" : "chevron-down"} size={16} color="#4CAF50" />
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <View style={styles.tabContent}>
                {recipeDetails.instructions.map((instruction, index) => (
                  <View key={index} style={styles.instructionItem}>
                    <View style={styles.stepNumber}>
                      <Text style={styles.stepNumberText}>{index + 1}</Text>
                    </View>
                    <Text style={styles.instructionText}>{instruction}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Storage & Tips Row */}
          <View style={styles.infoCardsRow}>
            {/* Storage Card */}
            {recipeDetails.storage && (
              <View style={styles.infoCard}>
                <View style={styles.infoCardIconContainer}>
                  <MaterialCommunityIcons name="fridge-outline" size={20} color="#4CAF50" />
                </View>
                <Text style={styles.infoCardTitle}>{t("recipeDetails.storage")}</Text>
                <Text style={styles.infoCardText}>{recipeDetails.storage}</Text>
              </View>
            )}

            {/* Cooking Tips Card */}
            {recipeDetails.tips && recipeDetails.tips.length > 0 && (
              <View style={styles.infoCard}>
                <View style={styles.infoCardIconContainer}>
                  <MaterialCommunityIcons name="lightbulb-outline" size={20} color="#4CAF50" />
                </View>
                <Text style={styles.infoCardTitle}>{t("recipeDetails.dietitianTip")}</Text>
                <Text style={styles.infoCardText}>{recipeDetails.tips[0]}</Text>
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {/* Sticky Footer */}
      <View style={[styles.stickyFooter, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.addToLogButton, (!hasServingWeight || addingToLog) && styles.buttonDisabled]}
          onPress={() => {
            void handleAddToLog();
          }}
          disabled={!hasServingWeight || addingToLog}
          activeOpacity={0.9}
          testID="recipe-add-to-log"
        >
          {addingToLog ? (
            <ActivityIndicator size="small" color="#4CAF50" />
          ) : (
            <Ionicons name="add-circle-outline" size={22} color="#4CAF50" />
          )}
          <Text style={styles.addToLogButtonText}>{t("recipeDetails.addToLog")}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.analyzeButton, !hasServingWeight && styles.buttonDisabled]}
          onPress={viewNutritionAnalysis}
          disabled={!hasServingWeight}
          activeOpacity={0.9}
          testID="recipe-analyze-nutrition"
        >
          <MaterialCommunityIcons name="chart-box-outline" size={22} color="#FFFFFF" />
          <Text style={styles.analyzeButtonText}>{t("recipeDetails.analyzeNutrition")}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F6F7F6",
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 160,
  },

  // Loading & Error States
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 18,
    fontWeight: "600",
    color: "#111811",
  },
  loadingSubtext: {
    marginTop: 8,
    fontSize: 14,
    color: "#6B7280",
    textAlign: "center",
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  errorIconContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 20,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 8,
  },
  errorText: {
    fontSize: 14,
    color: "#6B7280",
    textAlign: "center",
    marginBottom: 24,
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#4CAF50",
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
    gap: 8,
  },
  retryButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },

  // Hero Section
  heroContainer: {
    width: SCREEN_WIDTH,
    height: HERO_HEIGHT,
    position: "relative",
  },
  heroImage: {
    width: "100%",
    height: "100%",
    backgroundColor: "#E5E7EB",
  },
  heroPlaceholder: {
    justifyContent: "center",
    alignItems: "center",
  },
  topGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 100,
  },
  bottomGradient: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 120,
  },
  backButton: {
    position: "absolute",
    top: 8,
    left: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  safetyBadge: {
    position: "absolute",
    bottom: 24,
    left: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },

  // Content
  contentContainer: {
    paddingHorizontal: 16,
    marginTop: -16,
  },

  // Title Section
  titleSection: {
    marginBottom: 20,
  },
  recipeTitle: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#111811",
    lineHeight: 34,
    marginBottom: 12,
  },
  quickStats: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  statItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  statText: {
    fontSize: 14,
    color: "#6B7280",
    fontWeight: "500",
  },
  statTextBold: {
    fontSize: 14,
    color: "#111811",
    fontWeight: "600",
  },
  kidneyScoreItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(76, 175, 80, 0.1)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  kidneyScoreText: {
    fontSize: 14,
    color: "#4CAF50",
    fontWeight: "bold",
  },
  kidneyScoreItemUnknown: {
    backgroundColor: "#F3F4F6",
  },
  kidneyScoreTextUnknown: {
    color: "#6B7280",
  },

  // Safety Cards
  safetyCardsContainer: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 20,
  },
  safetyCard: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 14,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  mineralBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  mineralSymbol: {
    fontSize: 14,
    fontWeight: "bold",
  },
  mineralLevel: {
    alignSelf: "center",
    marginBottom: 4,
  },
  mineralValue: {
    fontSize: 12,
    color: "#6B7280",
  },

  // Modifications Box
  modificationsBox: {
    backgroundColor: "#ECFDF5",
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "#D1FAE5",
  },
  modificationsHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  modificationsIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(76, 175, 80, 0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  modificationsTextContainer: {
    flex: 1,
  },
  modificationsTitle: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#065F46",
    marginBottom: 4,
  },
  modificationsDescription: {
    fontSize: 14,
    color: "#047857",
    lineHeight: 20,
  },

  // Tabs
  tabContainer: {
    marginBottom: 20,
  },
  tabHeader: {
    flexDirection: "row",
    backgroundColor: "rgba(226, 232, 240, 0.5)",
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  activeTab: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  tabText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#6B7280",
  },
  activeTabText: {
    color: "#111811",
  },
  tabContent: {
    gap: 12,
  },

  // Ingredients
  ingredientItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  ingredientInfo: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    gap: 12,
  },
  ingredientImagePlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
  },
  ingredientText: {
    flex: 1,
  },
  ingredientName: {
    fontSize: 15,
    fontWeight: "600",
    color: "#111811",
    marginBottom: 2,
  },
  ingredientAmount: {
    fontSize: 13,
    color: "#6B7280",
  },
  seeAllButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    gap: 4,
  },
  seeAllText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#4CAF50",
  },

  // Instructions
  instructionItem: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 4,
  },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#4CAF50",
    justifyContent: "center",
    alignItems: "center",
  },
  stepNumberText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "bold",
  },
  instructionText: {
    flex: 1,
    fontSize: 15,
    color: "#374151",
    lineHeight: 22,
  },

  // Info Cards Row (Storage & Tips)
  infoCardsRow: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 20,
  },
  infoCard: {
    flex: 1,
    backgroundColor: "#ECFDF5",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#D1FAE5",
  },
  infoCardIconContainer: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(76, 175, 80, 0.2)",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 10,
  },
  infoCardTitle: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#065F46",
    marginBottom: 6,
  },
  infoCardText: {
    fontSize: 13,
    color: "#047857",
    lineHeight: 18,
  },

  // Disclaimer
  disclaimer: {
    marginBottom: 20,
  },

  // Sticky Footer
  stickyFooter: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(246, 247, 246, 0.95)",
    paddingHorizontal: 16,
    paddingVertical: 16,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
  },
  addToLogButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#4CAF50",
    paddingVertical: 14,
    borderRadius: 16,
    gap: 8,
    marginBottom: 10,
  },
  addToLogButtonText: {
    color: "#4CAF50",
    fontSize: 16,
    fontWeight: "bold",
  },
  buttonDisabled: {
    opacity: 0.5,
    shadowOpacity: 0,
    elevation: 0,
  },
  analyzeButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#4CAF50",
    paddingVertical: 16,
    borderRadius: 16,
    gap: 8,
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  analyzeButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "bold",
  },
});
