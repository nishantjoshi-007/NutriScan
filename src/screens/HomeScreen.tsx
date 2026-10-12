import React, { useState, useCallback, useRef, useEffect } from "react";
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  RefreshControl,
  Dimensions,
  ActivityIndicator,
} from "react-native";
import { Layout, Text, Spinner } from "@ui-kitten/components";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { SearchHistoryItem } from "../types/searchHistory";
import { HomeScreenProps } from "../types/navigation";
import searchHistoryService from "../services/searchHistoryService";
import LanguageSwitcher from "../components/LanguageSwitcher";
import SearchHistoryModal from "../components/SearchHistoryModal";
import imageGenerationService from "../services/imageGenerationService";
import { logger } from "../utils/logger";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SAFETY_PRESENTATION, SafetyStatus, overallSafety } from "../utils/safety";
import SafetyBadge from "../components/SafetyBadge";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const CARD_WIDTH = 140;

const HomeScreen: React.FC<HomeScreenProps> = ({ navigation }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);
  const [stats, setStats] = useState({ totalSearches: 0, thisWeek: 0, thisMonth: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchModalVisible, setSearchModalVisible] = useState(false);
  const [generatedImages, setGeneratedImages] = useState<Map<string, string>>(new Map());
  const [loadingImages, setLoadingImages] = useState<Set<string>>(new Set());
  const scrollViewRef = useRef<ScrollView>(null);

  // Generate images for history items without images (one at a time via queue)
  useEffect(() => {
    const generateMissingImages = async () => {
      // Group items by normalized food name to avoid duplicate generation
      const processedFoodNames = new Set<string>();

      for (const item of history) {
        // Skip if item already has camera image
        if (item.imageUri) {
          continue;
        }

        // Skip if already has a persisted generated image
        if (item.generatedImageUrl) {
          setGeneratedImages((prev) => new Map(prev).set(item.id, item.generatedImageUrl!));
          continue;
        }

        // Skip if we already have this in state or are loading it
        if (generatedImages.has(item.id) || loadingImages.has(item.id)) {
          continue;
        }

        // Normalize food name for deduplication
        const normalizedName = imageGenerationService.normalizeFoodName(item.foodName);

        // Check if we already processed this food name in this batch
        if (processedFoodNames.has(normalizedName)) {
          // Find the image from a previously processed item with same food
          const existingImage = Array.from(generatedImages.entries()).find(([id]) => {
            const existingItem = history.find((h) => h.id === id);
            return existingItem && imageGenerationService.normalizeFoodName(existingItem.foodName) === normalizedName;
          });
          if (existingImage) {
            setGeneratedImages((prev) => new Map(prev).set(item.id, existingImage[1]));
            // Save to history for persistence
            searchHistoryService.updateGeneratedImageUrl(item.id, existingImage[1]);
          }
          continue;
        }

        // Check cache first - look for any cached image (thumbnail, hero, list, or recipe)
        // This allows reusing images generated with any style from other screens
        const cachedImage = await imageGenerationService.findAnyCachedImage(item.foodName);
        if (cachedImage) {
          setGeneratedImages((prev) => new Map(prev).set(item.id, cachedImage));
          // Save to history for quick access next time
          searchHistoryService.updateGeneratedImageUrl(item.id, cachedImage);
          processedFoodNames.add(normalizedName);
          continue;
        }

        // Mark as loading and add to processed
        setLoadingImages((prev) => new Set(prev).add(item.id));
        processedFoodNames.add(normalizedName);

        try {
          // Queue system handles rate limiting
          const imageUri = await imageGenerationService.generateFoodImage(item.foodName, "thumbnail");
          if (imageUri) {
            setGeneratedImages((prev) => new Map(prev).set(item.id, imageUri));
            // Save to history for persistence
            searchHistoryService.updateGeneratedImageUrl(item.id, imageUri);
            // Also update other history items with the same food name
            searchHistoryService.updateImageForSameFood(item.foodName, imageUri);
          }
        } catch (error) {
          logger.debug("Failed to generate image for:", item.foodName);
        } finally {
          setLoadingImages((prev) => {
            const newSet = new Set(prev);
            newSet.delete(item.id);
            return newSet;
          });
        }
      }
    };

    if (history.length > 0) {
      generateMissingImages();
    }
  }, [history]);

  const loadHistory = async () => {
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
  };

  useFocusEffect(
    useCallback(() => {
      loadHistory();
    }, [])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadHistory();
  };

  const handleHistoryItemSelect = (selectedItem: SearchHistoryItem) => {
    // Get the generated image from state or persisted value
    const generatedImg = generatedImages.get(selectedItem.id) || selectedItem.generatedImageUrl;
    navigation.navigate("Results", {
      calories: selectedItem.calories,
      weight: selectedItem.weight,
      confidence: selectedItem.confidence,
      summary: selectedItem.summary,
      imageUri: selectedItem.imageUri,
      searchText: selectedItem.searchText,
      nutritionData: selectedItem.nutritionData,
      generatedImageUrl: generatedImg || undefined,
    });
  };

  // Missing renalDiet is "unknown" (grey, "Not assessed"), never "safe".
  const getSafetyStatus = (item: SearchHistoryItem): { status: SafetyStatus; label: string; color: string } => {
    const status = overallSafety(item.nutritionData?.renalDiet);
    const color = SAFETY_PRESENTATION[status].color;
    if (status === "avoid") {
      const concern = item.nutritionData?.renalDiet?.primaryConcerns?.[0];
      return { status, label: concern || t("safety.avoid"), color };
    }
    return { status, label: t(SAFETY_PRESENTATION[status].labelKey), color };
  };

  const renderRecentScanCard = (item: SearchHistoryItem, index: number) => {
    const safety = getSafetyStatus(item);
    // Priority: camera image > persisted generated > state generated
    const imageSource = item.imageUri || item.generatedImageUrl || generatedImages.get(item.id);
    const isGenerating = loadingImages.has(item.id);

    return (
      <TouchableOpacity
        key={item.id}
        style={styles.recentCard}
        onPress={() => handleHistoryItemSelect(item)}
        activeOpacity={0.8}
      >
        <View style={styles.recentImageContainer}>
          {imageSource ? (
            <Image source={{ uri: imageSource }} style={styles.recentImage} />
          ) : isGenerating ? (
            <View style={[styles.recentImage, styles.imagePlaceholder]}>
              <ActivityIndicator size="small" color="#4CAF50" />
            </View>
          ) : (
            <View style={[styles.recentImage, styles.imagePlaceholder]}>
              <Ionicons name="restaurant" size={32} color="#9CA3AF" />
            </View>
          )}
        </View>
        <Text style={styles.recentFoodName} numberOfLines={1}>
          {item.foodName}
        </Text>
        <View style={styles.recentSafetyRow}>
          <SafetyBadge status={safety.status} variant="dot" size="sm" label={safety.label} />
          <Text style={[styles.recentSafetyLabel, { color: safety.color }]} numberOfLines={1}>
            {safety.label}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  if (loading) {
    return (
      <Layout style={styles.container}>
        <View style={styles.loadingContainer}>
          <Spinner size="large" status="success" />
          <Text style={styles.loadingText}>{t("home.loadingHistory")}</Text>
        </View>
      </Layout>
    );
  }

  return (
    <Layout style={styles.container}>
      <ScrollView
        ref={scrollViewRef}
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={["#4CAF50"]} tintColor="#4CAF50" />
        }
      >
        {/* Header Section */}
        <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
          <View style={styles.headerLeft}>
            <View style={styles.avatarContainer}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>N</Text>
              </View>
              <View style={styles.onlineIndicator} />
            </View>
            <View style={styles.greetingContainer}>
              <Text style={styles.greetingText}>{t("home.hello")}, Nishant 👋</Text>
              <Text style={styles.subtitleText}>{t("home.subtitle")}</Text>
            </View>
          </View>
          <LanguageSwitcher style={styles.languageSwitcher} />
        </View>

        {/* Stats Section */}
        <View style={styles.statsSection}>
          <View style={styles.statsRow}>
            {/* Total Scans - Large Green Card */}
            <View style={styles.totalScansCard}>
              <Ionicons name="bar-chart" size={24} color="rgba(255,255,255,0.8)" />
              <Text style={styles.totalScansLabel}>{t("home.totalScans").toUpperCase()}</Text>
              <Text style={styles.totalScansValue}>{stats.totalSearches}</Text>
            </View>
            {/* Right column with Week and Month */}
            <View style={styles.statsRightColumn}>
              <View style={styles.smallStatCard}>
                <Text style={styles.smallStatLabel}>{t("home.thisWeek")}</Text>
                <View style={styles.smallStatRow}>
                  <Text style={styles.smallStatValue}>{stats.thisWeek}</Text>
                  {stats.thisWeek > 0 && (
                    <View style={styles.statBadge}>
                      <Text style={styles.statBadgeText}>+{Math.min(stats.thisWeek, 9)}</Text>
                    </View>
                  )}
                </View>
              </View>
              <View style={styles.smallStatCard}>
                <Text style={styles.smallStatLabel}>{t("home.thisMonth")}</Text>
                <Text style={styles.smallStatValue}>{stats.thisMonth}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Quick Actions Section */}
        <View style={styles.quickActionsSection}>
          <Text style={styles.sectionTitle}>{t("home.quickActions")}</Text>

          {/* Camera Scan - Full Width Primary Button */}
          <TouchableOpacity
            style={styles.cameraScanButton}
            onPress={() => navigation.navigate("Camera")}
            activeOpacity={0.9}
          >
            <View style={styles.cameraScanLeft}>
              <View style={styles.cameraScanIconContainer}>
                <Ionicons name="camera-outline" size={24} color="#4CAF50" />
              </View>
              <View>
                <Text style={styles.cameraScanTitle}>{t("home.scanNewFood")}</Text>
                <Text style={styles.cameraScanSubtitle}>{t("home.scanNewFoodSubtitle")}</Text>
              </View>
            </View>
            <Ionicons name="arrow-forward" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          {/* 2x2 Grid */}
          <View style={styles.actionGrid}>
            {/* Text Search */}
            <TouchableOpacity
              style={styles.actionCard}
              onPress={() => navigation.navigate("TextSearch")}
              activeOpacity={0.8}
            >
              <View style={[styles.actionIconContainer, { backgroundColor: "#E8F5E9" }]}>
                <Ionicons name="search" size={24} color="#4CAF50" />
              </View>
              <Text style={styles.actionLabel}>{t("home.textSearch")}</Text>
            </TouchableOpacity>

            {/* Recipes */}
            <TouchableOpacity
              style={styles.actionCard}
              onPress={() => navigation.navigate("RecipeSearch")}
              activeOpacity={0.8}
            >
              <View style={[styles.actionIconContainer, { backgroundColor: "#FFF3E0" }]}>
                <MaterialCommunityIcons name="book-open-variant" size={24} color="#FF9800" />
              </View>
              <Text style={styles.actionLabel}>{t("home.recipeSearch")}</Text>
            </TouchableOpacity>

            {/* My Log */}
            <TouchableOpacity
              style={styles.actionCard}
              onPress={() => navigation.navigate("FoodLog")}
              activeOpacity={0.8}
            >
              <View style={[styles.actionIconContainer, { backgroundColor: "#E3F2FD" }]}>
                <MaterialCommunityIcons name="playlist-edit" size={24} color="#2196F3" />
              </View>
              <Text style={styles.actionLabel}>{t("home.foodLog")}</Text>
            </TouchableOpacity>

            {/* Reminders */}
            <TouchableOpacity
              style={styles.actionCard}
              onPress={() => navigation.navigate("Reminders")}
              activeOpacity={0.8}
            >
              <View style={[styles.actionIconContainer, { backgroundColor: "#F3E5F5" }]}>
                <Ionicons name="notifications" size={24} color="#9C27B0" />
              </View>
              <Text style={styles.actionLabel}>{t("home.reminders")}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Recent Scans Section */}
        <View style={styles.recentScansSection}>
          <View style={styles.recentScansHeader}>
            <Text style={styles.sectionTitle}>{t("home.recentScans")}</Text>
            {history.length > 0 && (
              <TouchableOpacity onPress={() => setSearchModalVisible(true)}>
                <Text style={styles.viewAllText}>{t("home.viewAll")}</Text>
              </TouchableOpacity>
            )}
          </View>

          {history.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconContainer}>
                <Ionicons name="search-outline" size={48} color="#9CA3AF" />
              </View>
              <Text style={styles.emptyTitle}>{t("home.noScansYet")}</Text>
              <Text style={styles.emptySubtitle}>{t("home.noScansSubtitle")}</Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.recentScansScroll}
            >
              {history.slice(0, 10).map((item, index) => renderRecentScanCard(item, index))}
            </ScrollView>
          )}
        </View>

        <View style={styles.bottomPadding} />
      </ScrollView>

      <SearchHistoryModal
        visible={searchModalVisible}
        onClose={() => setSearchModalVisible(false)}
        onItemSelect={handleHistoryItemSelect}
        title={t("home.findMore")}
      />
    </Layout>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F6F7F6",
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 20,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: "#4CAF50",
    fontWeight: "500",
  },

  // Header
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 16,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatarContainer: {
    position: "relative",
    marginRight: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#4CAF50",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "rgba(76, 175, 80, 0.2)",
  },
  avatarText: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "bold",
  },
  onlineIndicator: {
    position: "absolute",
    bottom: 2,
    right: 2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#4CAF50",
    borderWidth: 2,
    borderColor: "#F6F7F6",
  },
  greetingContainer: {
    justifyContent: "center",
  },
  greetingText: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
  },
  subtitleText: {
    fontSize: 12,
    color: "#607D62",
    marginTop: 2,
  },
  languageSwitcher: {
    // Positioned via component
  },

  // Stats Section
  statsSection: {
    paddingHorizontal: 20,
    marginBottom: 24,
  },
  statsRow: {
    flexDirection: "row",
    gap: 12,
  },
  totalScansCard: {
    flex: 1,
    backgroundColor: "#4CAF50",
    borderRadius: 16,
    padding: 16,
    justifyContent: "space-between",
    minHeight: 140,
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  totalScansLabel: {
    color: "rgba(255,255,255,0.9)",
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 1,
    marginTop: 8,
  },
  totalScansValue: {
    color: "#FFFFFF",
    fontSize: 36,
    fontWeight: "bold",
  },
  statsRightColumn: {
    flex: 1,
    gap: 12,
  },
  smallStatCard: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 14,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  smallStatLabel: {
    color: "#607D62",
    fontSize: 12,
    fontWeight: "500",
  },
  smallStatRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  smallStatValue: {
    color: "#111811",
    fontSize: 24,
    fontWeight: "bold",
  },
  statBadge: {
    backgroundColor: "rgba(76, 175, 80, 0.1)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
  },
  statBadgeText: {
    color: "#4CAF50",
    fontSize: 10,
    fontWeight: "bold",
  },

  // Quick Actions
  quickActionsSection: {
    paddingHorizontal: 20,
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 16,
  },
  cameraScanButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#4CAF50",
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  cameraScanLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  cameraScanIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.9)",
    justifyContent: "center",
    alignItems: "center",
  },
  cameraScanTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "bold",
  },
  cameraScanSubtitle: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 12,
    marginTop: 2,
  },
  actionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  actionCard: {
    width: (SCREEN_WIDTH - 52) / 2,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  actionIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  actionLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111811",
  },

  // Recent Scans
  recentScansSection: {
    marginBottom: 20,
  },
  recentScansHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  viewAllText: {
    color: "#4CAF50",
    fontSize: 14,
    fontWeight: "600",
  },
  recentScansScroll: {
    paddingHorizontal: 20,
    gap: 12,
  },
  recentCard: {
    width: CARD_WIDTH,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 12,
    marginRight: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  recentImageContainer: {
    position: "relative",
    marginBottom: 10,
  },
  recentImage: {
    width: "100%",
    height: 90,
    borderRadius: 12,
    backgroundColor: "#F3F4F6",
  },
  imagePlaceholder: {
    justifyContent: "center",
    alignItems: "center",
  },
  recentFoodName: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 4,
  },
  recentSafetyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  recentSafetyLabel: {
    fontSize: 12,
    fontWeight: "500",
    flexShrink: 1,
  },

  // Empty State
  emptyState: {
    alignItems: "center",
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: "#9CA3AF",
    textAlign: "center",
  },

  bottomPadding: {
    height: 20,
  },
});

export default HomeScreen;
