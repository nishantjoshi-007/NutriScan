import React, { useCallback, useEffect, useState } from "react";
import { Image, type ImageStyle, RefreshControl, ScrollView, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import type { SearchHistoryItem } from "../types/searchHistory";
import type { RootStackParamList, ScreenProps } from "../types/navigation";
import type { NutritionData } from "../types/nutrition";
import searchHistoryService from "../services/searchHistoryService";
import { findAnyCachedImage, generateFoodImage } from "../services/imageGenerationService";
import { normalizeFoodName } from "../utils/foodName";
import LanguageSwitcher from "../components/LanguageSwitcher";
import SearchHistoryModal from "../components/SearchHistoryModal";
import SafetyBadge from "../components/SafetyBadge";
import { logger } from "../utils/logger";
import { SAFETY_PRESENTATION, overallSafety } from "../utils/safety";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors, type Tone } from "../theme/tones";
import { AppText, Card, EmptyState, LoadingState, Screen, SectionHeader, Spinner } from "../components/ui";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];
type ActionRoute = Extract<keyof RootStackParamList, "TextSearch" | "RecipeSearch" | "FoodLog" | "Reminders">;

interface ActionDef {
  icon: IoniconName;
  tone: Tone;
  titleKey: string;
  route: ActionRoute;
}

/** The 2x2 quick-action grid under the camera CTA. Tones follow the Phase 6 colour map. */
const ACTIONS: ActionDef[] = [
  { icon: "search", tone: "accent", titleKey: "home.textSearch", route: "TextSearch" },
  { icon: "book-outline", tone: "info", titleKey: "home.recipeSearch", route: "RecipeSearch" },
  { icon: "list-outline", tone: "info", titleKey: "home.foodLog", route: "FoodLog" },
  { icon: "notifications-outline", tone: "accent", titleKey: "home.reminders", route: "Reminders" },
];

const RECENT_CARD_WIDTH = 140;

const useStyles = makeStyles((t) => ({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: t.spacing.md,
    paddingTop: t.spacing.lg,
    paddingBottom: t.spacing.xl,
  },
  greeting: { flex: 1, gap: t.spacing.xxs },
  section: { marginBottom: t.spacing.xxl },
  statsRow: { flexDirection: "row", gap: t.spacing.md },
  totalCard: {
    flex: 1,
    minHeight: 140,
    justifyContent: "space-between",
    backgroundColor: t.colors.accent,
    borderColor: t.colors.accent,
    ...t.shadows.md,
  },
  totalLabel: { letterSpacing: 1, marginTop: t.spacing.sm },
  statsColumn: { flex: 1, gap: t.spacing.md },
  smallCard: { flex: 1, justifyContent: "center", gap: t.spacing.xxs },
  smallValueRow: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm },
  statBadge: {
    backgroundColor: t.colors.accentSoft,
    paddingHorizontal: t.spacing.sm,
    paddingVertical: t.spacing.xxs,
    borderRadius: t.radii.pill,
  },
  cameraCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: t.spacing.md,
    marginBottom: t.spacing.lg,
    backgroundColor: t.colors.accent,
    borderColor: t.colors.accent,
    ...t.shadows.md,
  },
  cameraLeft: { flexDirection: "row", alignItems: "center", gap: t.spacing.md, flex: 1 },
  cameraIcon: {
    width: 44,
    height: 44,
    borderRadius: t.radii.md,
    backgroundColor: t.colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.md },
  tile: { flexGrow: 1, flexBasis: "45%", gap: t.spacing.md },
  tileIcon: {
    width: 48,
    height: 48,
    borderRadius: t.radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  recentScroll: { marginHorizontal: -t.spacing.lg },
  recentContent: { paddingHorizontal: t.spacing.lg, gap: t.spacing.md },
  recentCard: { width: RECENT_CARD_WIDTH, gap: t.spacing.sm },
  recentImage: {
    width: "100%",
    height: 90,
    borderRadius: t.radii.md,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
}));

interface ActionTileProps {
  icon: IoniconName;
  tone: Tone;
  title: string;
  onPress: () => void;
}

function ActionTile({ icon, tone, title, onPress }: ActionTileProps) {
  const theme = useAppTheme();
  const styles = useStyles();
  const tint = toneColors(theme, tone);
  return (
    <Card onPress={onPress} accessibilityLabel={title} style={styles.tile}>
      <View style={[styles.tileIcon, { backgroundColor: tint.bg }]}>
        <Ionicons name={icon} size={24} color={tint.fg} />
      </View>
      <AppText variant="label">{title}</AppText>
    </Card>
  );
}

export default function HomeScreen({ navigation }: ScreenProps<"Home">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);
  const [stats, setStats] = useState({ totalSearches: 0, thisWeek: 0, thisMonth: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchModalVisible, setSearchModalVisible] = useState(false);
  const [generatedImages, setGeneratedImages] = useState<Map<string, string>>(new Map());
  const [loadingImages, setLoadingImages] = useState<Set<string>>(new Set());

  // Fill in thumbnails for history items that have neither a camera image nor a persisted
  // generated one. Runs once per loaded history; the cleanup cancels a pass that is still going
  // when the history reloads or the screen unmounts, so no state or storage write lands late.
  // Storage writes for one item are awaited in sequence (never two writes to the same key at once).
  useEffect(() => {
    if (history.length === 0) return;
    let cancelled = false;
    // Food name (normalised) -> image resolved earlier in this pass, so same-food items share one generation.
    const resolvedByName = new Map<string, string>();

    const removeLoading = (id: string) =>
      setLoadingImages((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });

    const run = async () => {
      for (const item of history) {
        if (cancelled) return;
        if (item.imageUri || item.generatedImageUrl) continue;

        const normalizedName = normalizeFoodName(item.foodName);
        try {
          let imageUri = await findAnyCachedImage(item.foodName);
          if (cancelled) return;
          if (!imageUri) imageUri = resolvedByName.get(normalizedName) ?? null;
          if (!imageUri) {
            setLoadingImages((prev) => new Set(prev).add(item.id));
            imageUri = await generateFoodImage(item.foodName, "thumbnail");
            if (cancelled) return;
          }
          if (!imageUri) continue;

          const uri = imageUri;
          resolvedByName.set(normalizedName, uri);
          setGeneratedImages((prev) => new Map(prev).set(item.id, uri));
          await searchHistoryService.updateImageForSameFood(item.foodName, uri);
          await searchHistoryService.updateGeneratedImageUrl(item.id, uri);
        } catch (error) {
          logger.warn("Failed to generate image for history item:", item.foodName, error);
        } finally {
          if (!cancelled) removeLoading(item.id);
        }
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [history]);

  const loadHistory = useCallback(async () => {
    try {
      const [historyData, statsData] = await Promise.all([
        searchHistoryService.getSearchHistory(),
        searchHistoryService.getSearchStats(),
      ]);
      setHistory(historyData);
      setStats(statsData);
    } catch (error) {
      // TODO Phase 7: surface load errors (the service returns [] / zeros on failure, so this is a last resort)
      logger.warn("Failed to load history:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory])
  );

  const onRefresh = () => {
    setRefreshing(true);
    void loadHistory();
  };

  const handleHistoryItemSelect = (item: SearchHistoryItem) => {
    // Rebuild the full analysis from the stored item: identity fields live on the item itself.
    const nutritionData: NutritionData = {
      food: item.foodName,
      calories: item.calories,
      confidence: item.confidence,
      weight: item.weight,
      ...item.nutritionData,
    };
    // Generated image from this session's state, or the persisted one.
    const generatedImageUrl = generatedImages.get(item.id) || item.generatedImageUrl;
    navigation.navigate("Results", {
      source: "history",
      weight: item.weight,
      imageUri: item.imageUri || undefined,
      searchText: item.searchText,
      nutritionData,
      foodName: item.foodName,
      historyId: item.id,
      generatedImageUrl: generatedImageUrl || undefined,
    });
  };

  // Missing renalDiet is "unknown" (grey, "Not assessed"), never "safe".
  const safetyLabelFor = (item: SearchHistoryItem) => {
    const status = overallSafety(item.nutritionData?.renalDiet);
    const concern = status === "avoid" ? item.nutritionData?.renalDiet?.primaryConcerns?.[0] : undefined;
    return { status, label: concern || t(SAFETY_PRESENTATION[status].labelKey) };
  };

  const renderRecentScanCard = (item: SearchHistoryItem) => {
    const safety = safetyLabelFor(item);
    // Priority: camera image > persisted generated > state generated
    const imageSource = item.imageUri || item.generatedImageUrl || generatedImages.get(item.id);
    const isGenerating = loadingImages.has(item.id);

    return (
      <Card
        key={item.id}
        padding="sm"
        onPress={() => handleHistoryItemSelect(item)}
        accessibilityLabel={`${item.foodName}, ${safety.label}`}
        style={styles.recentCard}
      >
        {imageSource ? (
          <Image source={{ uri: imageSource }} style={styles.recentImage as ImageStyle} />
        ) : (
          <View style={styles.recentImage}>
            {isGenerating ? (
              <Spinner size="small" />
            ) : (
              <Ionicons name="restaurant-outline" size={32} color={theme.colors.inkMuted} />
            )}
          </View>
        )}
        <AppText variant="label" numberOfLines={1}>
          {item.foodName}
        </AppText>
        <SafetyBadge status={safety.status} variant="inline" size="sm" label={safety.label} />
      </Card>
    );
  };

  if (loading) {
    return (
      <Screen scroll={false}>
        <LoadingState title={t("home.loadingHistory")} subtitle={t("home.loadingHistorySubtitle")} />
      </Screen>
    );
  }

  return (
    <>
      <Screen
        scrollProps={{
          refreshControl: (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[theme.colors.accent]}
              tintColor={theme.colors.accent}
            />
          ),
        }}
      >
        <View style={styles.header}>
          <View style={styles.greeting}>
            <AppText variant="heading">{t("home.greeting")}</AppText>
            <AppText variant="caption" color="inkSecondary">
              {t("home.subtitle")}
            </AppText>
          </View>
          <LanguageSwitcher />
        </View>

        <View style={[styles.section, styles.statsRow]}>
          <Card style={styles.totalCard} accessibilityLabel={`${t("home.totalScans")}: ${stats.totalSearches}`}>
            <Ionicons name="bar-chart" size={24} color={theme.colors.onAccent} />
            <View>
              <AppText variant="tiny" colorValue={theme.colors.onAccent} style={styles.totalLabel}>
                {t("home.totalScans").toUpperCase()}
              </AppText>
              <AppText variant="display" colorValue={theme.colors.onAccent}>
                {stats.totalSearches}
              </AppText>
            </View>
          </Card>
          <View style={styles.statsColumn}>
            <Card padding="sm" elevated style={styles.smallCard}>
              <AppText variant="tiny" color="inkSecondary">
                {t("home.thisWeek")}
              </AppText>
              <View style={styles.smallValueRow}>
                <AppText variant="title">{stats.thisWeek}</AppText>
                {stats.thisWeek > 0 ? (
                  <View style={styles.statBadge}>
                    <AppText variant="tiny" color="accentInk">
                      +{Math.min(stats.thisWeek, 9)}
                    </AppText>
                  </View>
                ) : null}
              </View>
            </Card>
            <Card padding="sm" elevated style={styles.smallCard}>
              <AppText variant="tiny" color="inkSecondary">
                {t("home.thisMonth")}
              </AppText>
              <AppText variant="title">{stats.thisMonth}</AppText>
            </Card>
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeader title={t("home.quickActions")} />
          <Card
            onPress={() => navigation.navigate("Camera")}
            accessibilityLabel={`${t("home.scanNewFood")}. ${t("home.scanNewFoodSubtitle")}`}
            style={styles.cameraCard}
          >
            <View style={styles.cameraLeft}>
              <View style={styles.cameraIcon}>
                <Ionicons name="camera-outline" size={24} color={theme.colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong" colorValue={theme.colors.onAccent}>
                  {t("home.scanNewFood")}
                </AppText>
                <AppText variant="tiny" colorValue={theme.colors.onAccent}>
                  {t("home.scanNewFoodSubtitle")}
                </AppText>
              </View>
            </View>
            <Ionicons name="arrow-forward" size={24} color={theme.colors.onAccent} />
          </Card>
          <View style={styles.grid}>
            {ACTIONS.map((action) => (
              <ActionTile
                key={action.route}
                icon={action.icon}
                tone={action.tone}
                title={t(action.titleKey)}
                onPress={() => navigation.navigate(action.route)}
              />
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeader
            title={t("home.recentScans")}
            action={
              history.length > 0 ? { label: t("home.viewAll"), onPress: () => setSearchModalVisible(true) } : undefined
            }
          />
          {history.length === 0 ? (
            <EmptyState
              inline
              icon="search-outline"
              title={t("home.noScansYet")}
              subtitle={t("home.noScansSubtitle")}
            />
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.recentScroll}
              contentContainerStyle={styles.recentContent}
            >
              {history.slice(0, 10).map(renderRecentScanCard)}
            </ScrollView>
          )}
        </View>
      </Screen>

      <SearchHistoryModal
        visible={searchModalVisible}
        onClose={() => setSearchModalVisible(false)}
        onItemSelect={handleHistoryItemSelect}
        title={t("home.findMore")}
      />
    </>
  );
}
