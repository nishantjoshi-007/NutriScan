import React, { useEffect, useRef, useState } from "react";
import { Image, KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { useTranslation } from "react-i18next";
import geminiService from "../services/geminiService";
import { aiErrorMessageKey } from "../services/ai/errors";
import { generateFoodImage, getCachedImage } from "../services/imageGenerationService";
import { useIsOnline } from "../network/NetworkProvider";
import type { RecipeSearchResult } from "../types/nutrition";
import type { ScreenProps } from "../types/navigation";
import { logger } from "../utils/logger";
import { normalizeLevel } from "../utils/safety";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors, type Tone } from "../theme/tones";
import SafetyBadge from "../components/SafetyBadge";
import {
  AppText,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  ErrorState,
  FOOTER_SPACE,
  FooterBar,
  IconButton,
  Input,
  LoadingState,
  Notice,
  Screen,
  ScreenHeader,
  SectionHeader,
  Spinner,
} from "../components/ui";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

/**
 * Quick searches. `query` is the English text sent to the model; the visible chip label comes
 * from `recipeSearch.quick.<slug>` so Gujarati users see Gujarati while the query stays English.
 */
export const QUICK_SEARCHES: readonly { slug: string; query: string }[] = [
  { slug: "gujarati", query: "Gujarati dishes" },
  { slug: "lowSodiumIndian", query: "Low sodium Indian" },
  { slug: "kidneySnacks", query: "Kidney-friendly snacks" },
  { slug: "diabetic", query: "Diabetic recipes" },
  { slug: "lowPotassium", query: "Low potassium meals" },
  { slug: "mediterranean", query: "Mediterranean diet" },
  { slug: "southIndianBreakfast", query: "South Indian breakfast" },
  { slug: "punjabiVegetarian", query: "Punjabi vegetarian" },
];

/**
 * Renal friendliness is the model's ranking of a recipe, not a safety flag, so it is not a
 * SafetyBadge. Each value still gets an icon and a label alongside its tone.
 */
function friendlinessTone(value: unknown): { tone: Tone; icon: IoniconName; labelKey: string } {
  switch (value) {
    case "excellent":
      return { tone: "success", icon: "checkmark-circle", labelKey: "recipeSearch.excellentChoice" };
    case "good":
      return { tone: "accent", icon: "thumbs-up", labelKey: "recipeSearch.moderation" };
    case "fair":
      return { tone: "warning", icon: "alert-circle", labelKey: "recipeSearch.limitIntake" };
    default:
      return { tone: "neutral", icon: "help-circle", labelKey: "recipeSearch.unknown" };
  }
}

const IMAGE_HEIGHT = 180;

const useStyles = makeStyles((t) => ({
  flex: { flex: 1 },
  searchBlock: { gap: t.spacing.md, marginBottom: t.spacing.lg },
  chipRow: { gap: t.spacing.sm, paddingVertical: t.spacing.xxs },
  resultsCount: { marginBottom: t.spacing.md },
  recipeCard: { marginBottom: t.spacing.lg },
  imageWrap: { height: IMAGE_HEIGHT, backgroundColor: t.colors.surfaceAlt },
  image: { width: "100%", height: "100%" },
  imagePlaceholder: { flex: 1, alignItems: "center", justifyContent: "center" },
  favourite: { position: "absolute", top: t.spacing.md, right: t.spacing.md },
  timePill: {
    position: "absolute",
    bottom: t.spacing.md,
    left: t.spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.xs,
    backgroundColor: t.colors.overlayStrong,
    borderRadius: t.radii.pill,
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs + 2,
  },
  body: { padding: t.spacing.lg, gap: t.spacing.md },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: t.spacing.sm },
  meta: { flexDirection: "row", alignItems: "center", gap: t.spacing.xs },
  friendlinessPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.xs + 2,
    alignSelf: "flex-start",
    borderRadius: t.radii.pill,
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs + 2,
  },
  levelStrip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: t.colors.surfaceAlt,
    borderRadius: t.radii.md,
    paddingVertical: t.spacing.md,
  },
  levelItem: { flex: 1, alignItems: "center", gap: t.spacing.xs },
  levelDivider: { width: 1, height: 32 },
  tips: { gap: t.spacing.xs },
}));

export default function RecipeSearchScreen({ navigation }: ScreenProps<"RecipeSearch">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const online = useIsOnline();
  const [searchQuery, setSearchQuery] = useState("");
  const [recipes, setRecipes] = useState<RecipeSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  /** Translated message of the last failed search; shown inline with a retry instead of an Alert. */
  const [searchError, setSearchError] = useState<string | null>(null);
  /** Inline validation under the input (empty query). Cleared on typing. */
  const [queryError, setQueryError] = useState<string | null>(null);
  /** The query behind the current results or error, so "Try again" repeats exactly that search. */
  const [lastQuery, setLastQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<string | null>(null);
  // Session-only favourites keyed by recipe name (indices shift between searches); cleared per search.
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  // name → image uri, or null once generation was attempted and failed. Absent = still loading.
  const [recipeImages, setRecipeImages] = useState<Map<string, string | null>>(new Map());
  // Monotonic id so a slower earlier response cannot overwrite a newer one.
  const searchRequestIdRef = useRef(0);

  // Resolve a list image for each result (disk cache first, then generation). State is only set
  // after an await and only while this effect is current. Offline, only the disk cache is read and
  // a miss is left absent (not null) so generation resumes when `online` flips back.
  useEffect(() => {
    if (recipes.length === 0) return;
    let cancelled = false;
    const loadImages = async () => {
      for (const recipe of recipes) {
        let uri: string | null = null;
        try {
          uri = online ? await generateFoodImage(recipe.name, "list") : await getCachedImage(recipe.name, "list");
        } catch {
          logger.debug("Failed to generate image for recipe:", recipe.name);
        }
        if (cancelled) return;
        if (!uri && !online) continue;
        setRecipeImages((prev) => {
          if (prev.get(recipe.name)) return prev;
          return new Map(prev).set(recipe.name, uri);
        });
      }
    };
    void loadImages();
    return () => {
      cancelled = true;
    };
  }, [recipes, online]);

  const searchRecipes = async (query?: string) => {
    const searchTerm = (query ?? searchQuery).trim();
    if (!searchTerm) {
      setQueryError(t("recipeSearch.enterSearchQuery"));
      return;
    }
    // The button and chips are disabled offline; this covers the keyboard's search key.
    if (!online) return;

    const requestId = ++searchRequestIdRef.current;
    setIsSearching(true);
    setSearchError(null);
    setQueryError(null);
    setLastQuery(searchTerm);
    setFavorites(new Set());

    try {
      const results = await geminiService.searchRenalFriendlyRecipes(searchTerm);
      if (requestId !== searchRequestIdRef.current) return; // a newer search has started
      setRecipes(results);
    } catch (error) {
      if (requestId !== searchRequestIdRef.current) return;
      logger.error("Error searching recipes:", error);
      setSearchError(t(aiErrorMessageKey(error)));
    } finally {
      if (requestId === searchRequestIdRef.current) setIsSearching(false);
    }
  };

  const handleQueryChange = (text: string) => {
    setSearchQuery(text);
    if (queryError) setQueryError(null);
  };

  const handleFilterPress = (query: string) => {
    if (isSearching || !online) return;
    if (selectedFilter === query) {
      setSelectedFilter(null);
      setSearchQuery("");
    } else {
      setSelectedFilter(query);
      setSearchQuery(query);
      void searchRecipes(query);
    }
  };

  const toggleFavorite = (recipeName: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(recipeName)) next.delete(recipeName);
      else next.add(recipeName);
      return next;
    });
  };

  const openRecipeDetails = (recipe: RecipeSearchResult) => {
    // Pass the already generated image to avoid regenerating
    navigation.navigate("RecipeDetails", {
      recipeName: recipe.name,
      servings: recipe.servings,
      imageUrl: recipeImages.get(recipe.name) ?? undefined,
    });
  };

  const difficultyLabel = (difficulty: RecipeSearchResult["difficulty"]) =>
    difficulty === "easy" || difficulty === "medium" || difficulty === "hard" ? t(`recipeSearch.${difficulty}`) : null;

  const canSearch = online && searchQuery.trim().length > 0 && !isSearching;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <Screen bottomSpace={FOOTER_SPACE}>
        <ScreenHeader
          title={t("recipeSearch.findRecipes")}
          onBack={() => navigation.goBack()}
          style={{ paddingHorizontal: 0 }}
        />

        <View style={styles.searchBlock}>
          <Input
            icon="search"
            placeholder={t("recipeSearch.searchInputPlaceholder")}
            value={searchQuery}
            onChangeText={handleQueryChange}
            onSubmitEditing={() => void searchRecipes()}
            returnKeyType="search"
            error={queryError}
            right={
              searchQuery.length > 0 ? (
                <IconButton
                  icon="close-circle"
                  size={20}
                  color={theme.colors.inkMuted}
                  accessibilityLabel={t("recipeSearch.clearSearch")}
                  onPress={() => setSearchQuery("")}
                />
              ) : undefined
            }
          />
          {!online ? (
            <Notice tone="warning" message={t("common.offlineAction")} testID="recipe-search-offline" />
          ) : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {QUICK_SEARCHES.map((item) => (
              <Chip
                key={item.slug}
                label={t(`recipeSearch.quick.${item.slug}`)}
                selected={selectedFilter === item.query}
                disabled={isSearching || !online}
                onPress={() => handleFilterPress(item.query)}
              />
            ))}
          </ScrollView>
        </View>

        {isSearching ? (
          <LoadingState inline title={t("recipeSearch.findingRecipes")} />
        ) : searchError ? (
          <ErrorState
            inline
            title={t("recipeSearch.searchFailed")}
            message={searchError}
            onRetry={() => void searchRecipes(lastQuery)}
            testID="recipe-search-error"
          />
        ) : recipes.length > 0 ? (
          <>
            <AppText variant="label" color="inkSecondary" style={styles.resultsCount}>
              {t("recipeSearch.recipesFound", { count: recipes.length })}
            </AppText>
            {recipes.map((recipe, index) => {
              const friendliness = friendlinessTone(recipe.renalFriendliness);
              const friendlinessColors = toneColors(theme, friendliness.tone);
              const image = recipeImages.get(recipe.name);
              const isFavourite = favorites.has(recipe.name);
              const difficulty = difficultyLabel(recipe.difficulty);
              const levels = [
                {
                  key: "potassium",
                  label: t("results.potassium"),
                  level: normalizeLevel(recipe.estimatedNutrition?.potassium),
                },
                {
                  key: "phosphorus",
                  label: t("results.phosphorus"),
                  level: normalizeLevel(recipe.estimatedNutrition?.phosphorus),
                },
                { key: "sodium", label: t("results.sodium"), level: normalizeLevel(recipe.estimatedNutrition?.sodium) },
              ] as const;

              return (
                <Card
                  key={`${recipe.name}-${index}`}
                  padding="none"
                  elevated
                  onPress={() => openRecipeDetails(recipe)}
                  accessibilityLabel={recipe.name}
                  style={styles.recipeCard}
                  testID={`recipe-card-${index}`}
                >
                  <View style={styles.imageWrap}>
                    {image ? (
                      <Image
                        source={{ uri: image }}
                        style={styles.image}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                    ) : (
                      <View style={styles.imagePlaceholder}>
                        {image === undefined && online ? (
                          <Spinner />
                        ) : (
                          <Ionicons name="restaurant" size={48} color={theme.colors.inkMuted} />
                        )}
                      </View>
                    )}
                    <IconButton
                      icon={isFavourite ? "heart" : "heart-outline"}
                      variant="overlay"
                      color={isFavourite ? theme.colors.danger : theme.colors.inkInverse}
                      accessibilityLabel={isFavourite ? t("recipeSearch.unfavourite") : t("recipeSearch.favourite")}
                      onPress={() => toggleFavorite(recipe.name)}
                      style={styles.favourite}
                      testID={`favorite-${index}`}
                    />
                    {recipe.cookingTime ? (
                      <View style={styles.timePill}>
                        <Ionicons name="time-outline" size={14} color={theme.colors.inkInverse} />
                        <AppText variant="tiny" color="inkInverse">
                          {recipe.cookingTime}
                        </AppText>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.body}>
                    <AppText variant="subheading" numberOfLines={2}>
                      {recipe.name}
                    </AppText>
                    {recipe.description ? (
                      <AppText variant="caption" color="inkSecondary" numberOfLines={2}>
                        {recipe.description}
                      </AppText>
                    ) : null}

                    <View style={styles.metaRow}>
                      <View
                        style={[styles.friendlinessPill, { backgroundColor: friendlinessColors.bg }]}
                        accessibilityRole="text"
                        accessibilityLabel={t(friendliness.labelKey)}
                        testID={`friendliness-${index}`}
                      >
                        <Ionicons name={friendliness.icon} size={14} color={friendlinessColors.fg} />
                        <AppText variant="tiny" colorValue={friendlinessColors.ink}>
                          {t(friendliness.labelKey)}
                        </AppText>
                      </View>
                      <View style={styles.meta}>
                        <Ionicons name="people-outline" size={14} color={theme.colors.inkSecondary} />
                        <AppText variant="caption" color="inkSecondary">
                          {recipe.servings} {t("recipeSearch.servings")}
                        </AppText>
                        {difficulty ? (
                          <AppText variant="caption" color="inkSecondary">
                            {` · ${difficulty}`}
                          </AppText>
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.levelStrip}>
                      {levels.map((item, i) => (
                        <React.Fragment key={item.key}>
                          {i > 0 ? <Divider style={styles.levelDivider} /> : null}
                          <View style={styles.levelItem}>
                            <AppText variant="tiny" color="inkSecondary">
                              {item.label}
                            </AppText>
                            <SafetyBadge kind="level" status={item.level} variant="inline" size="sm" />
                          </View>
                        </React.Fragment>
                      ))}
                    </View>
                  </View>
                </Card>
              );
            })}
          </>
        ) : (
          <>
            <EmptyState
              inline
              icon="restaurant-outline"
              title={t("recipeSearch.discoverTitle")}
              subtitle={t("recipeSearch.discoverSubtitle")}
            />
            <Card tone="info">
              <View style={styles.tips}>
                <SectionHeader title={t("recipeSearch.searchTips")} icon="bulb-outline" style={{ marginBottom: 0 }} />
                {(["searchTip1", "searchTip2", "searchTip3"] as const).map((key) => (
                  <AppText key={key} variant="caption" color="inkSecondary">
                    {`• ${t(`recipeSearch.${key}`)}`}
                  </AppText>
                ))}
              </View>
            </Card>
          </>
        )}
      </Screen>

      <FooterBar>
        <Button
          size="lg"
          icon="search"
          label={isSearching ? t("recipeSearch.searching") : t("recipeSearch.searchRecipes")}
          onPress={() => void searchRecipes()}
          disabled={!canSearch}
          loading={isSearching}
          testID="recipe-search-button"
        />
      </FooterBar>
    </KeyboardAvoidingView>
  );
}
