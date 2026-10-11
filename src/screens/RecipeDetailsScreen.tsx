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
import { RecipeDetails } from "../types/nutrition";
import { RecipeDetailsScreenProps } from "../types/navigation";
import imageGenerationService from "../services/imageGenerationService";
import { logger } from "../utils/logger";
import { useSafeAreaInsets } from "react-native-safe-area-context";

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

  useEffect(() => {
    fetchRecipeDetails();
  }, [recipeName, servings]);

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
      } catch (error) {
        logger.debug("Failed to generate image for recipe");
      } finally {
        setIsGeneratingImage(false);
      }
    };
    generateOrLoadImage();
  }, [recipeName, passedImageUrl]);

  const fetchRecipeDetails = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const details = await GeminiService.getRecipeDetails(recipeName, servings);
      logger.debug("Fetched recipe details:", details);
      setRecipeDetails(details);
    } catch (error) {
      logger.error("Error fetching recipe details:", error);
      Alert.alert("Recipe Error", "Failed to fetch recipe details. Please try again.", [{ text: "OK" }]);
      setError(t("recipeDetails.loadingFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  const viewNutritionAnalysis = () => {
    if (!recipeDetails) return;

    navigation.navigate("Results", {
      imageUri: "",
      weight: 100,
      calories: recipeDetails.nutritionPerServing.calories,
      confidence: 1,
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

  const getSafetyInfo = () => {
    if (!recipeDetails) return { isSafe: true, label: "Safe" };
    const flag = recipeDetails.nutritionPerServing.renalDiet.overallSafetyFlag || "safe";
    if (flag === "safe") return { isSafe: true, label: t("recipeDetails.renalSafe") };
    if (flag === "caution") return { isSafe: false, label: t("recipeDetails.useCaution") };
    return { isSafe: false, label: t("recipeDetails.avoid") };
  };

  const getLevelLabel = (level: "low" | "moderate" | "high") => {
    if (level === "low") return t("recipeDetails.low");
    if (level === "moderate") return t("recipeDetails.moderate");
    return t("recipeDetails.high");
  };

  const getLevelColor = (level: "low" | "moderate" | "high") => {
    if (level === "low") return "#22C55E";
    if (level === "moderate") return "#F59E0B";
    return "#EF4444";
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
          <TouchableOpacity style={styles.retryButton} onPress={fetchRecipeDetails}>
            <Ionicons name="refresh" size={20} color="#FFFFFF" />
            <Text style={styles.retryButtonText}>{t("recipeDetails.retry")}</Text>
          </TouchableOpacity>
        </View>
      </Layout>
    );
  }

  const safetyInfo = getSafetyInfo();
  const nutrition = recipeDetails.nutritionPerServing;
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

          {/* Safety Badge */}
          {safetyInfo.isSafe && (
            <View style={styles.safetyBadge}>
              <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
              <Text style={styles.safetyBadgeText}>{safetyInfo.label}</Text>
            </View>
          )}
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
              <View style={styles.kidneyScoreItem}>
                <Ionicons name="fitness" size={18} color="#4CAF50" />
                <Text style={styles.kidneyScoreText}>{recipeDetails.kidneyFriendlyScore || 8}/10</Text>
              </View>
            </View>
          </View>

          {/* Renal Safety Cards */}
          <View style={styles.safetyCardsContainer}>
            {/* Potassium */}
            <View style={styles.safetyCard}>
              <View
                style={[
                  styles.mineralBadge,
                  { backgroundColor: getLevelColor(nutrition.renalDiet.potassiumLevel) + "20" },
                ]}
              >
                <Text style={[styles.mineralSymbol, { color: getLevelColor(nutrition.renalDiet.potassiumLevel) }]}>
                  K
                </Text>
              </View>
              <Text style={styles.mineralLevel}>{getLevelLabel(nutrition.renalDiet.potassiumLevel)}</Text>
              <Text style={styles.mineralValue}>{nutrition.minerals.potassium}mg</Text>
            </View>

            {/* Phosphorus */}
            <View style={styles.safetyCard}>
              <View
                style={[
                  styles.mineralBadge,
                  { backgroundColor: getLevelColor(nutrition.renalDiet.phosphorusLevel) + "20" },
                ]}
              >
                <Text style={[styles.mineralSymbol, { color: getLevelColor(nutrition.renalDiet.phosphorusLevel) }]}>
                  P
                </Text>
              </View>
              <Text style={styles.mineralLevel}>{getLevelLabel(nutrition.renalDiet.phosphorusLevel)}</Text>
              <Text style={styles.mineralValue}>{nutrition.minerals.phosphorus}mg</Text>
            </View>

            {/* Sodium */}
            <View style={styles.safetyCard}>
              <View
                style={[
                  styles.mineralBadge,
                  { backgroundColor: getLevelColor(nutrition.renalDiet.sodiumLevel) + "20" },
                ]}
              >
                <Text style={[styles.mineralSymbol, { color: getLevelColor(nutrition.renalDiet.sodiumLevel) }]}>
                  Na
                </Text>
              </View>
              <Text style={styles.mineralLevel}>{getLevelLabel(nutrition.renalDiet.sodiumLevel)}</Text>
              <Text style={styles.mineralValue}>{nutrition.minerals.sodium}mg</Text>
            </View>
          </View>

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

          {/* Disclaimer */}
          <Text style={styles.disclaimer}>{t("recipeDetails.disclaimer")}</Text>
        </View>
      </ScrollView>

      {/* Sticky Footer */}
      <View style={[styles.stickyFooter, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity style={styles.analyzeButton} onPress={viewNutritionAnalysis} activeOpacity={0.9}>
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
    paddingBottom: 100,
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
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#4CAF50",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 6,
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 4,
  },
  safetyBadgeText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "bold",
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
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 2,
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
    fontSize: 12,
    color: "#9CA3AF",
    textAlign: "center",
    lineHeight: 18,
    paddingHorizontal: 16,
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
