import React, { useState, useEffect, useRef } from "react";
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
  Image,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Text } from "@ui-kitten/components";
import { useTranslation } from "react-i18next";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import gemini from "../services/geminiService";
import { aiErrorMessageKey } from "../services/ai/errors";
import { RecipeSearchResult } from "../types/nutrition";
import { RecipeSearchScreenNavigationProp } from "../types/navigation";
import imageGenerationService from "../services/imageGenerationService";
import { logger } from "../utils/logger";
import { LEVEL_PRESENTATION, normalizeLevel } from "../utils/safety";
import SafetyBadge from "../components/SafetyBadge";

export default function RecipeSearchScreen() {
  const navigation = useNavigation<RecipeSearchScreenNavigationProp>();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [searchQuery, setSearchQuery] = useState("");
  const [recipes, setRecipes] = useState<RecipeSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState<string | null>(null);
  // Session-only favourites keyed by recipe name (indices shift between searches); cleared per search.
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [recipeImages, setRecipeImages] = useState<Map<string, string>>(new Map());
  const [loadingImages, setLoadingImages] = useState<Set<string>>(new Set());
  // Monotonic id so a slower earlier response cannot overwrite a newer one.
  const searchRequestIdRef = useRef(0);

  // Generate images for recipes when they change
  useEffect(() => {
    const generateImages = async () => {
      for (const recipe of recipes) {
        if (!recipeImages.has(recipe.name) && !loadingImages.has(recipe.name)) {
          // Mark as loading
          setLoadingImages((prev) => new Set(prev).add(recipe.name));

          try {
            const imageUri = await imageGenerationService.generateFoodImage(recipe.name, "list");
            if (imageUri) {
              setRecipeImages((prev) => new Map(prev).set(recipe.name, imageUri));
            }
          } catch (error) {
            logger.debug("Failed to generate image for recipe:", recipe.name);
          } finally {
            setLoadingImages((prev) => {
              const newSet = new Set(prev);
              newSet.delete(recipe.name);
              return newSet;
            });
          }
        }
      }
    };
    if (recipes.length > 0) {
      generateImages();
    }
  }, [recipes]);

  // Helper to get recipe image - returns null if not available
  const getRecipeImage = (recipe: RecipeSearchResult): string | null => {
    return recipeImages.get(recipe.name) || null;
  };

  // Check if image is loading for a recipe
  const isImageLoading = (recipe: RecipeSearchResult): boolean => {
    return loadingImages.has(recipe.name);
  };

  const quickSearchSuggestions = [
    "Gujarati dishes",
    "Low sodium Indian",
    "Kidney-friendly snacks",
    "Diabetic recipes",
    "Low potassium meals",
    "Mediterranean diet",
    "South Indian breakfast",
    "Punjabi vegetarian",
  ];

  const searchRecipes = async (query?: string) => {
    const searchTerm = query || searchQuery;
    if (!searchTerm.trim()) {
      Alert.alert(t("recipeSearch.missingQuery"), t("recipeSearch.enterSearchQuery"));
      return;
    }

    const requestId = ++searchRequestIdRef.current;
    setIsSearching(true);
    setFavorites(new Set());

    try {
      const results = await gemini.searchRenalFriendlyRecipes(searchTerm.trim());
      if (requestId !== searchRequestIdRef.current) return; // a newer search has started
      setRecipes(results);
    } catch (error) {
      if (requestId !== searchRequestIdRef.current) return;
      logger.error("Error searching recipes:", error);
      Alert.alert(t("recipeSearch.searchFailed"), t(aiErrorMessageKey(error)));
    } finally {
      if (requestId === searchRequestIdRef.current) setIsSearching(false);
    }
  };

  const handleFilterPress = (filter: string) => {
    if (isSearching) return;
    if (selectedFilter === filter) {
      setSelectedFilter(null);
      setSearchQuery("");
    } else {
      setSelectedFilter(filter);
      setSearchQuery(filter);
      searchRecipes(filter);
    }
  };

  const toggleFavorite = (recipeName: string) => {
    setFavorites((prev) => {
      const newFavorites = new Set(prev);
      if (newFavorites.has(recipeName)) {
        newFavorites.delete(recipeName);
      } else {
        newFavorites.add(recipeName);
      }
      return newFavorites;
    });
  };

  const openRecipeDetails = (recipe: RecipeSearchResult) => {
    // Pass the already generated image to avoid regenerating
    const existingImage = recipeImages.get(recipe.name);
    navigation.navigate("RecipeDetails", {
      recipeName: recipe.name,
      servings: recipe.servings,
      imageUrl: existingImage || undefined,
    });
  };

  const getBadgeStyle = (renalFriendliness: string) => {
    switch (renalFriendliness) {
      case "excellent":
        return { bg: "#DCFCE7", text: "#166534", label: t("recipeSearch.excellentChoice") };
      case "good":
        return { bg: "#FEF3C7", text: "#92400E", label: t("recipeSearch.moderation") };
      case "fair":
        return { bg: "#FEE2E2", text: "#991B1B", label: t("recipeSearch.limitIntake") };
      default:
        return { bg: "#E5E7EB", text: "#374151", label: t("recipeSearch.unknown") };
    }
  };

  // Levels come from the model as low | moderate | high (older responses said "medium").
  // normalizeLevel maps anything else to "unknown" so a missing value is never shown as low.
  const getNutrientLevel = (level: unknown) => {
    const status = normalizeLevel(level);
    return { status, color: LEVEL_PRESENTATION[status].color, label: t(LEVEL_PRESENTATION[status].labelKey) };
  };

  const handleGoBack = () => {
    navigation.goBack();
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={handleGoBack}>
            <Ionicons name="chevron-back" size={24} color="#111811" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t("recipeSearch.findRecipes")}</Text>
          <View style={styles.headerSpacer} />
        </View>

        {/* Search Bar */}
        <View style={styles.searchContainer}>
          <View style={styles.searchInputContainer}>
            <Ionicons name="search" size={20} color="#9CA3AF" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder={t("recipeSearch.searchInputPlaceholder")}
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={() => searchRecipes()}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")} style={styles.clearButton}>
                <Ionicons name="close-circle" size={20} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Filter Chips */}
        <View style={styles.filtersContainer}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersScroll}>
            {quickSearchSuggestions.map((filter, index) => (
              <TouchableOpacity
                key={index}
                style={[
                  styles.filterChip,
                  selectedFilter === filter && styles.filterChipActive,
                  isSearching && styles.filterChipDisabled,
                ]}
                onPress={() => handleFilterPress(filter)}
                disabled={isSearching}
              >
                <Text style={[styles.filterChipText, selectedFilter === filter && styles.filterChipTextActive]}>
                  {filter}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Content */}
        <ScrollView
          style={styles.content}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.contentContainer}
          keyboardShouldPersistTaps="handled"
        >
          {isSearching ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#4CAF50" />
              <Text style={styles.loadingText}>{t("recipeSearch.findingRecipes")}</Text>
            </View>
          ) : recipes.length > 0 ? (
            <>
              <Text style={styles.resultsCount}>{t("recipeSearch.recipesFound", { count: recipes.length })}</Text>
              {recipes.map((recipe, index) => {
                const badge = getBadgeStyle(recipe.renalFriendliness);
                const potassium = getNutrientLevel(recipe.estimatedNutrition.potassium);
                const phosphorus = getNutrientLevel(recipe.estimatedNutrition.phosphorus);
                const sodium = getNutrientLevel(recipe.estimatedNutrition.sodium);

                return (
                  <TouchableOpacity
                    key={index}
                    style={styles.recipeCard}
                    onPress={() => openRecipeDetails(recipe)}
                    activeOpacity={0.9}
                  >
                    {/* Recipe Image */}
                    <View style={styles.imageContainer}>
                      {getRecipeImage(recipe) ? (
                        <Image
                          source={{ uri: getRecipeImage(recipe)! }}
                          style={styles.recipeImage}
                          resizeMode="cover"
                        />
                      ) : isImageLoading(recipe) ? (
                        <View style={[styles.recipeImage, styles.imagePlaceholder]}>
                          <ActivityIndicator size="large" color="#4CAF50" />
                        </View>
                      ) : (
                        <View style={[styles.recipeImage, styles.imagePlaceholder]}>
                          <Ionicons name="restaurant" size={48} color="#9CA3AF" />
                        </View>
                      )}
                      {/* Favorite Button */}
                      <TouchableOpacity
                        style={styles.favoriteButton}
                        onPress={() => toggleFavorite(recipe.name)}
                        testID={`favorite-${index}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: favorites.has(recipe.name) }}
                      >
                        <Ionicons
                          name={favorites.has(recipe.name) ? "heart" : "heart-outline"}
                          size={22}
                          color={favorites.has(recipe.name) ? "#EF4444" : "#FFFFFF"}
                        />
                      </TouchableOpacity>
                      {/* Cooking Time */}
                      <View style={styles.cookingTimeBadge}>
                        <Ionicons name="time-outline" size={14} color="#FFFFFF" />
                        <Text style={styles.cookingTimeText}>{recipe.cookingTime}</Text>
                      </View>
                    </View>

                    {/* Recipe Info */}
                    <View style={styles.recipeInfo}>
                      <Text style={styles.recipeName} numberOfLines={2}>
                        {recipe.name}
                      </Text>

                      {/* Badge and Servings Row */}
                      <View style={styles.badgeRow}>
                        <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                          <Text style={[styles.statusBadgeText, { color: badge.text }]}>{badge.label}</Text>
                        </View>
                        <View style={styles.servingsContainer}>
                          <Ionicons name="people-outline" size={14} color="#6B7280" />
                          <Text style={styles.servingsText}>
                            {recipe.servings} {t("recipeSearch.servings")}
                          </Text>
                        </View>
                      </View>

                      {/* Nutrient Grid */}
                      <View style={styles.nutrientGrid}>
                        <View style={styles.nutrientItem}>
                          <Text style={styles.nutrientLabel}>{t("results.potassium")}</Text>
                          <SafetyBadge kind="level" status={potassium.status} variant="inline" size="sm" />
                        </View>
                        <View style={styles.nutrientDivider} />
                        <View style={styles.nutrientItem}>
                          <Text style={styles.nutrientLabel}>{t("results.phosphorus")}</Text>
                          <SafetyBadge kind="level" status={phosphorus.status} variant="inline" size="sm" />
                        </View>
                        <View style={styles.nutrientDivider} />
                        <View style={styles.nutrientItem}>
                          <Text style={styles.nutrientLabel}>{t("results.sodium")}</Text>
                          <SafetyBadge kind="level" status={sodium.status} variant="inline" size="sm" />
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </>
          ) : (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconContainer}>
                <Ionicons name="restaurant-outline" size={48} color="#9CA3AF" />
              </View>
              <Text style={styles.emptyTitle}>{t("recipeSearch.discoverTitle")}</Text>
              <Text style={styles.emptySubtitle}>{t("recipeSearch.discoverSubtitle")}</Text>

              {/* Tips Card */}
              <View style={styles.tipsCard}>
                <View style={styles.tipHeader}>
                  <Ionicons name="bulb-outline" size={20} color="#4CAF50" />
                  <Text style={styles.tipHeaderText}>{t("recipeSearch.searchTips")}</Text>
                </View>
                <View style={styles.tipItem}>
                  <Text style={styles.tipBullet}>•</Text>
                  <Text style={styles.tipText}>{t("recipeSearch.searchTip1")}</Text>
                </View>
                <View style={styles.tipItem}>
                  <Text style={styles.tipBullet}>•</Text>
                  <Text style={styles.tipText}>{t("recipeSearch.searchTip2")}</Text>
                </View>
                <View style={styles.tipItem}>
                  <Text style={styles.tipBullet}>•</Text>
                  <Text style={styles.tipText}>{t("recipeSearch.searchTip3")}</Text>
                </View>
              </View>
            </View>
          )}

          {/* Bottom Padding for floating button */}
          <View style={{ height: 100 }} />
        </ScrollView>

        {/* Floating Search Button */}
        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <TouchableOpacity
            style={[styles.searchButton, (!searchQuery.trim() || isSearching) && styles.searchButtonDisabled]}
            onPress={() => searchRecipes()}
            disabled={!searchQuery.trim() || isSearching}
            activeOpacity={0.9}
          >
            {isSearching ? (
              <ActivityIndicator size="small" color="#0e1b0e" />
            ) : (
              <Ionicons name="search" size={22} color="#0e1b0e" />
            )}
            <Text style={styles.searchButtonText}>
              {isSearching ? t("recipeSearch.searching") : t("recipeSearch.searchRecipes")}
            </Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F6F7F6",
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
  },
  headerSpacer: {
    width: 40,
  },
  searchContainer: {
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  searchInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D0E7D1",
    paddingHorizontal: 14,
    height: 48,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: "#111811",
  },
  clearButton: {
    padding: 4,
  },
  filtersContainer: {
    marginBottom: 16,
  },
  filtersScroll: {
    paddingHorizontal: 20,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    marginRight: 8,
  },
  filterChipActive: {
    backgroundColor: "#4CAF50",
    borderColor: "#4CAF50",
  },
  filterChipDisabled: {
    opacity: 0.5,
  },
  filterChipText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#374151",
  },
  filterChipTextActive: {
    color: "#FFFFFF",
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: 20,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 100,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: "#6B7280",
  },
  resultsCount: {
    fontSize: 14,
    fontWeight: "500",
    color: "#6B7280",
    marginBottom: 16,
  },
  recipeCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    marginBottom: 16,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  imageContainer: {
    position: "relative",
    height: 180,
  },
  recipeImage: {
    width: "100%",
    height: "100%",
    backgroundColor: "#F3F4F6",
  },
  imagePlaceholder: {
    justifyContent: "center",
    alignItems: "center",
  },
  favoriteButton: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0, 0, 0, 0.3)",
    justifyContent: "center",
    alignItems: "center",
  },
  cookingTimeBadge: {
    position: "absolute",
    bottom: 12,
    left: 12,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 4,
  },
  cookingTimeText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  recipeInfo: {
    padding: 16,
  },
  recipeName: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 12,
    lineHeight: 24,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: "600",
  },
  servingsContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  servingsText: {
    fontSize: 14,
    color: "#6B7280",
  },
  nutrientGrid: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderRadius: 12,
    padding: 12,
  },
  nutrientItem: {
    flex: 1,
    alignItems: "center",
  },
  nutrientLabel: {
    fontSize: 11,
    color: "#6B7280",
    marginBottom: 4,
  },
  nutrientValue: {
    fontSize: 14,
    fontWeight: "bold",
  },
  nutrientDivider: {
    width: 1,
    height: 30,
    backgroundColor: "#E5E7EB",
  },
  emptyState: {
    alignItems: "center",
    paddingTop: 40,
    paddingHorizontal: 20,
  },
  emptyIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 8,
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: 14,
    color: "#6B7280",
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 24,
  },
  tipsCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    width: "100%",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  tipHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  tipHeaderText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111811",
  },
  tipItem: {
    flexDirection: "row",
    marginBottom: 8,
  },
  tipBullet: {
    fontSize: 14,
    color: "#4CAF50",
    marginRight: 8,
    fontWeight: "bold",
  },
  tipText: {
    flex: 1,
    fontSize: 14,
    color: "#6B7280",
    lineHeight: 20,
  },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 16,
    backgroundColor: "transparent",
  },
  searchButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#30E837",
    borderRadius: 12,
    height: 56,
    shadowColor: "#22C55E",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  searchButtonDisabled: {
    backgroundColor: "#86EFAC",
    shadowOpacity: 0,
    elevation: 0,
  },
  searchButtonText: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#0e1b0e",
  },
});
