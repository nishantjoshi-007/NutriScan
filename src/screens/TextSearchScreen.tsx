import React, { useCallback, useEffect, useState } from "react";
import { FlatList, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import type { SearchHistoryItem } from "../types/searchHistory";
import foodTableService, { type SearchCandidate } from "../services/foodTableService";
import searchHistoryService from "../services/searchHistoryService";
import { useIsOnline } from "../network/NetworkProvider";
import { useActivePerson } from "../hooks/useActivePerson";
import { appLanguage } from "../utils/dishAnalysis";
import { logger } from "../utils/logger";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  ErrorState,
  FooterBar,
  IconButton,
  Input,
  Notice,
  PersonChip,
  Screen,
  ScreenHeader,
  SourceLine,
} from "../components/ui";
import { ListCard, ListRow, SourceTag } from "../components/CheckRows";

/** Wait this long after the last keystroke before searching the table. */
export const SEARCH_DEBOUNCE_MS = 250;
const SEARCH_LIMIT = 12;
const RECENT_LIMIT = 5;

type Search = { query: string; hits: SearchCandidate[]; failed: boolean };

const useStyles = makeStyles((t) => ({
  list: { paddingHorizontal: t.spacing.lg },
  title: { marginTop: 12, marginBottom: 14, marginHorizontal: 2 },
  section: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  none: { marginTop: 18 },
  footerNotice: { marginBottom: 2 },
  hit: { backgroundColor: t.colors.surface, overflow: "hidden" },
  hitFirst: { borderTopLeftRadius: t.radii.card, borderTopRightRadius: t.radii.card },
  hitLast: { borderBottomLeftRadius: t.radii.card, borderBottomRightRadius: t.radii.card },
}));

function sourceOf(hit: SearchCandidate): { kind: "verified" | "estimate"; key: string } {
  if (hit.dataQuality === "household") return { kind: "verified", key: "confirm.tagHouse" };
  if (hit.dataQuality === "reference") return { kind: "verified", key: "confirm.tagTable" };
  return { kind: "estimate", key: "confirm.tagUncurated" };
}

/** Distinct recent queries (typed text, or the dish name), newest first. */
function recentQueries(items: SearchHistoryItem[]): { text: string; item: SearchHistoryItem }[] {
  const seen = new Set<string>();
  const out: { text: string; item: SearchHistoryItem }[] = [];
  for (const item of items) {
    const text = (item.searchText || item.foodName || "").trim();
    const key = text.toLocaleLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push({ text, item });
    if (out.length >= RECENT_LIMIT) break;
  }
  return out;
}

/**
 * Type a dish (text.html): the local food table first, searched as you type; a match goes straight to
 * the portion picker. "Ask AI" sends the text to recognition (Confirm) and needs a connection (D-036);
 * the table search and recent dishes work offline.
 */
export default function TextSearchScreen({ navigation }: ScreenProps<"TextSearch">) {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const online = useIsOnline();
  const language = appLanguage(i18n.resolvedLanguage ?? i18n.language);
  const { state: personState } = useActivePerson();
  const [text, setText] = useState("");
  const [search, setSearch] = useState<Search>({ query: "", hits: [], failed: false });
  const [retry, setRetry] = useState(0);
  const [recent, setRecent] = useState<{ text: string; item: SearchHistoryItem }[]>([]);
  const query = text.trim();

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const run = async () => {
        try {
          const items = await searchHistoryService.getSearchHistory();
          if (!cancelled) setRecent(recentQueries(items));
        } catch (error) {
          // Recent dishes are a shortcut; without them the screen still works.
          logger.warn("Recent dishes did not load", error instanceof Error ? error.message : "unknown");
        }
      };
      void run();
      return () => {
        cancelled = true;
      };
    }, [])
  );

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const hits = await foodTableService.search(query, { lang: language, limit: SEARCH_LIMIT });
        if (!cancelled) setSearch({ query, hits, failed: false });
      } catch (error) {
        logger.warn("Food table search failed", error instanceof Error ? error.message : "unknown");
        if (!cancelled) setSearch({ query, hits: [], failed: true });
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `retry` re-runs a failed search.
  }, [query, language, retry]);

  const settled = !!query && search.query === query;
  const hits = query ? search.hits : [];
  const askAi = () => {
    if (!query || !online) return;
    navigation.navigate("Confirm", { query });
  };
  const choose = (hit: SearchCandidate) =>
    navigation.navigate("Portion", { foodId: hit.id, dishName: hit.nameEn, source: "text" });

  const person = personState.status === "ready" ? personState.person : null;
  const header = (
    <ScreenHeader
      onBack={() => navigation.goBack()}
      action={
        person ? (
          <PersonChip name={person.name} onPress={() => navigation.navigate("PersonSwitcher")} testID="person-chip" />
        ) : undefined
      }
    />
  );

  const top = (
    <View>
      <AppText variant="screenTitle" accessibilityRole="header" style={styles.title}>
        {t("textSearch.askH")}
      </AppText>
      <Input
        size="lg"
        value={text}
        onChangeText={setText}
        placeholder={t("textSearch.placeholder")}
        accessibilityLabel={t("textSearch.askH")}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        onSubmitEditing={() => (settled && hits.length === 0 ? askAi() : undefined)}
        right={
          text ? (
            <IconButton
              symbol="x"
              size={20}
              color={theme.colors.inkMuted}
              accessibilityLabel={t("textSearch.clear")}
              onPress={() => setText("")}
              testID="text-clear"
            />
          ) : null
        }
        testID="text-input"
      />
      {!query && recent.length > 0 ? (
        <>
          <AppText variant="section" accessibilityRole="header" style={styles.section}>
            {t("textSearch.recentH")}
          </AppText>
          <ListCard>
            {recent.map((r, i) => (
              <ListRow
                key={r.item.id}
                first={i === 0}
                title={r.text}
                subtitle={`${searchHistoryService.formatTimestamp(r.item.timestamp)}`}
                onPress={() => setText(r.text)}
                accessibilityLabel={t("textSearch.useRecent", { text: r.text })}
                testID={`recent-${i}`}
              />
            ))}
          </ListCard>
        </>
      ) : null}
      {query && search.failed && settled ? (
        <View style={styles.none}>
          <ErrorState inline message={t("textSearch.searchFailed")} onRetry={() => setRetry((n) => n + 1)} />
        </View>
      ) : null}
      {hits.length > 0 ? (
        <AppText variant="section" accessibilityRole="header" style={styles.section}>
          {t("textSearch.suggH")}
        </AppText>
      ) : null}
      {settled && !search.failed && hits.length === 0 ? (
        <SourceLine kind="estimate" text={t("textSearch.none", { query })} style={styles.none} testID="text-none" />
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <Screen header={header} scroll={false}>
        <FlatList
          data={hits}
          keyExtractor={(hit) => hit.id}
          ListHeaderComponent={top}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.list, { paddingBottom: online ? 140 : 220 }]}
          renderItem={({ item, index }) => {
            const src = sourceOf(item);
            const name = language === "gu" && item.nameGu ? item.nameGu : item.nameEn;
            const other = language === "gu" ? (item.nameGu ? item.nameEn : null) : item.nameGu;
            return (
              <View style={[styles.hit, index === 0 && styles.hitFirst, index === hits.length - 1 && styles.hitLast]}>
                <ListRow
                  first={index === 0}
                  title={name}
                  subtitle={other}
                  onPress={() => choose(item)}
                  side={<SourceTag kind={src.kind} label={t(src.key)} />}
                  accessibilityLabel={[name, other, t(src.key)].filter(Boolean).join(", ")}
                  testID={`hit-${index}`}
                />
              </View>
            );
          }}
        />
      </Screen>
      <FooterBar variant="attached">
        {!online ? (
          <Notice
            tone="warning"
            title={t("textSearch.offAnT")}
            message={t("textSearch.offAnS")}
            style={styles.footerNotice}
            testID="text-offline"
          />
        ) : null}
        <Button
          label={query ? t("textSearch.askAi", { query }) : t("textSearch.askAiEmpty")}
          onPress={askAi}
          disabled={!query || !online}
          fullWidth
          testID="text-ask-ai"
        />
      </FooterBar>
    </View>
  );
}
