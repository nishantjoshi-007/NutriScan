import React, { useEffect, useMemo, useState } from "react";
import { FlatList, Modal, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import type { SearchHistoryItem } from "../types/searchHistory";
import searchHistoryService from "../services/searchHistoryService";
import { logger } from "../utils/logger";
import { SAFETY_PRESENTATION, overallSafety } from "../utils/safety";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  Card,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Screen,
  ScreenHeader,
  SectionHeader,
  useFormatAmount,
} from "./ui";
import SafetyBadge from "./SafetyBadge";

interface SearchHistoryModalProps {
  visible: boolean;
  onClose: () => void;
  onItemSelect: (item: SearchHistoryItem) => void;
  title?: string;
  initialItems?: number;
}

const useStyles = makeStyles((t) => ({
  search: { paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.md },
  section: { paddingHorizontal: t.spacing.lg },
  list: { paddingHorizontal: t.spacing.lg, gap: t.spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: t.spacing.md },
  rowMain: { flex: 1, gap: t.spacing.xxs },
  rowRight: { alignItems: "flex-end", gap: t.spacing.xs },
}));

/** Full-screen sheet listing past analyses with a text filter. */
export default function SearchHistoryModal({
  visible,
  onClose,
  onItemSelect,
  title,
  initialItems = 6,
}: SearchHistoryModalProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const fmt = useFormatAmount();
  const [searchQuery, setSearchQuery] = useState("");
  // null = not loaded yet (shows the inline loading state).
  const [allHistoryItems, setAllHistoryItems] = useState<SearchHistoryItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  // Bumped by "Try again" so the load effect runs once more.
  const [reloadKey, setReloadKey] = useState(0);

  // Reload every time the sheet opens (or retry is pressed). State is only set once the promise
  // settles (never synchronously inside the effect), and a result that lands after the sheet
  // closed is dropped. A storage failure (the service throws, D-037) is an error, never "no scans".
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    searchHistoryService
      .getSearchHistory()
      .then((history) => {
        if (cancelled) return;
        setAllHistoryItems(history);
        setLoadError(false);
        setSearchQuery("");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logger.error("Failed to load history:", error);
        setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, reloadKey]);

  const retryLoad = () => {
    setLoadError(false);
    setAllHistoryItems(null);
    setReloadKey((k) => k + 1);
  };

  const query = searchQuery.trim().toLowerCase();
  const filteredHistoryItems = useMemo(() => {
    if (!allHistoryItems) return [];
    if (query === "") return allHistoryItems.slice(0, initialItems);
    return allHistoryItems.filter((item) => item.foodName.toLowerCase().includes(query));
  }, [allHistoryItems, query, initialItems]);

  const handleItemSelect = (item: SearchHistoryItem) => {
    onClose();
    onItemSelect(item);
  };

  const renderHistoryItem = ({ item }: { item: SearchHistoryItem }) => {
    // Missing renalDiet is "unknown" (grey, "Not assessed"), never "safe".
    const status = overallSafety(item.nutritionData?.renalDiet);
    const statusLabel = t(SAFETY_PRESENTATION[status].labelKey);
    const weight = fmt(item.weight, "g", 0);
    const calories = fmt(item.calories, "kcal", 0);
    return (
      <Card
        padding="sm"
        onPress={() => handleItemSelect(item)}
        accessibilityLabel={`${item.foodName}, ${weight}, ${calories}, ${statusLabel}`}
      >
        <View style={styles.row}>
          <View style={styles.rowMain}>
            <AppText variant="bodyStrong" numberOfLines={1}>
              {item.foodName}
            </AppText>
            <AppText variant="caption" color="inkSecondary">
              {weight}
            </AppText>
          </View>
          <View style={styles.rowRight}>
            <SafetyBadge status={status} variant="dot" size="sm" />
            <AppText variant="label" color="accentInk">
              {calories}
            </AppText>
          </View>
        </View>
      </Card>
    );
  };

  const listEmpty = loadError ? (
    <ErrorState inline message={t("searchHistory.failedToLoadHistory")} onRetry={retryLoad} />
  ) : allHistoryItems === null ? (
    <LoadingState inline title={t("home.loadingHistory")} />
  ) : query !== "" ? (
    <EmptyState
      inline
      icon="search-outline"
      title={t("searchHistory.noMatches")}
      subtitle={t("searchHistory.noMatchesSubtitle")}
    />
  ) : (
    <EmptyState inline icon="restaurant-outline" title={t("home.noScansYet")} subtitle={t("home.noScansSubtitle")} />
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <Screen scroll={false} testID="search-history-modal">
        <ScreenHeader
          title={title || t("home.findMore")}
          rightIcon={{ icon: "close", label: t("common.close"), onPress: onClose }}
        />
        <View style={styles.search}>
          <Input
            icon="search"
            placeholder={t("home.textSearch")}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />
        </View>
        <SectionHeader
          title={query === "" ? t("home.recentScans") : `${t("home.recentScans")} (${filteredHistoryItems.length})`}
          style={styles.section}
        />
        <FlatList
          data={loadError ? [] : filteredHistoryItems}
          keyExtractor={(item) => item.id}
          renderItem={renderHistoryItem}
          ListEmptyComponent={listEmpty}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + theme.spacing.lg }]}
          keyboardShouldPersistTaps="handled"
        />
      </Screen>
    </Modal>
  );
}
