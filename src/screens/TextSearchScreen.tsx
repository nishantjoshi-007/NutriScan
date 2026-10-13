import { useState } from "react";
import { FlatList, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import type { SearchHistoryItem } from "../types/searchHistory";
import type { SearchCandidate } from "../services/foodTableService";
import searchHistoryService from "../services/searchHistoryService";
import { useIsOnline } from "../network/NetworkProvider";
import { useActivePerson } from "../hooks/useActivePerson";
import { useFoodSearch } from "../hooks/useFoodSearch";
import { useFocusLoad } from "../hooks/useLoad";
import { localNames, sourceTagOf } from "../utils/dishAnalysis";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  Card,
  ErrorState,
  FooterBar,
  IconButton,
  Input,
  ListRow,
  Notice,
  Screen,
  ScreenHeader,
  SourceLine,
  SourceTag,
  useAppLanguage,
} from "../components/ui";

const SEARCH_LIMIT = 12;
const RECENT_LIMIT = 5;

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
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const online = useIsOnline();
  const language = useAppLanguage();
  const { person } = useActivePerson();
  const [text, setText] = useState("");
  const query = text.trim();
  // Recent dishes are a shortcut; without them (a failed read) the screen still works.
  const { state: history } = useFocusLoad(() => searchHistoryService.getSearchHistory(), [], {
    failure: "Recent dishes did not load",
  });
  const recent = history.status === "ready" ? recentQueries(history.data) : [];
  const { latest: search, retry } = useFoodSearch(text, { lang: language, limit: SEARCH_LIMIT });

  const settled = !!query && search?.query === query;
  const failed = settled && !!search?.failed;
  const hits = query ? (search?.hits ?? []) : [];
  const askAi = () => {
    if (!query || !online) return;
    navigation.navigate("Confirm", { query });
  };
  const choose = (hit: SearchCandidate) =>
    navigation.navigate("Portion", { foodId: hit.id, dishName: hit.nameEn, source: "text" });

  const header = (
    <ScreenHeader
      onBack={() => navigation.goBack()}
      person={person && { name: person.name, onPress: () => navigation.navigate("PersonSwitcher") }}
    />
  );

  const top = (
    <View>
      <AppText variant="screenTitle" accessibilityRole="header" style={styles.title}>
        {t("textSearch.askH")}
      </AppText>
      <Input
        variant="search"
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
          <Card padding="none">
            {recent.map((r, i) => (
              <ListRow
                key={r.item.id}
                divided={i > 0}
                title={r.text}
                subtitle={`${searchHistoryService.formatTimestamp(r.item.timestamp)}`}
                onPress={() => setText(r.text)}
                accessibilityLabel={t("textSearch.useRecent", { text: r.text })}
                testID={`recent-${i}`}
              />
            ))}
          </Card>
        </>
      ) : null}
      {failed ? (
        <View style={styles.none}>
          <ErrorState inline message={t("textSearch.searchFailed")} onRetry={retry} />
        </View>
      ) : null}
      {hits.length > 0 ? (
        <AppText variant="section" accessibilityRole="header" style={styles.section}>
          {t("textSearch.suggH")}
        </AppText>
      ) : null}
      {settled && !failed && hits.length === 0 ? (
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
            const src = sourceTagOf(item.dataQuality);
            const { name, other } = localNames(item, language);
            return (
              <View style={[styles.hit, index === 0 && styles.hitFirst, index === hits.length - 1 && styles.hitLast]}>
                <ListRow
                  divided={index > 0}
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
