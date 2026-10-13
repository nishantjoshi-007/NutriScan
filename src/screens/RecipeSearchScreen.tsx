import React, { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, StyleSheet, View, type ViewToken } from "react-native";
import { Image } from "expo-image";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import geminiService from "../services/geminiService";
import { aiErrorMessageKey } from "../services/ai/errors";
import { generateFoodImage, getCachedImage } from "../services/imageGenerationService";
import { useIsOnline } from "../network/NetworkProvider";
import type { RecipeSearchResult } from "../types/nutrition";
import type { ScreenProps } from "../types/navigation";
import { logger } from "../utils/logger";
import { toTone, type Band } from "../utils/verdict";
import { makeStyles, useAppTheme, useReduceMotion } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";
import {
  AppText,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  Input,
  LanguageToggle,
  Notice,
  Screen,
  ScreenHeader,
  Skeleton,
  type IconName,
} from "../components/ui";

/** Thumbnails are generated in the "list" style, so pictures cached by earlier builds are reused. */
export const THUMBNAIL_STYLE = "list" as const;

/** A row counts as on screen once a third of it shows (D-043: pictures only for what is on screen). */
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 30 };

const THUMB = 76;

/**
 * The list tag is a preview from the model's own low / moderate / high reading of K, P and Na (the
 * search returns no amounts). It is combined with the same rule as `servingVerdict`: a high wins,
 * then any missing or unrecognised level makes it "Not checked", then the worst known level. The
 * details screen works the verdict out from per-serving amounts. Nothing here falls back to "low".
 */
const LEVEL_TO_BAND: ReadonlyMap<string, Exclude<Band, "unknown">> = new Map([
  ["low", "low"],
  ["moderate", "medium"],
  ["medium", "medium"],
  ["high", "high"],
]);

export function recipeListBand(levels: RecipeSearchResult["estimatedNutrition"] | null | undefined): Band {
  const bands: Band[] = [levels?.potassium, levels?.phosphorus, levels?.sodium].map((level) =>
    typeof level === "string" ? (LEVEL_TO_BAND.get(level.trim().toLowerCase()) ?? "unknown") : "unknown"
  );
  if (bands.includes("high")) return "high";
  if (bands.includes("unknown")) return "unknown";
  return bands.includes("medium") ? "medium" : "low";
}

const TAG_SYMBOL: Readonly<Record<Band, IconName>> = { low: "safe", medium: "caution", high: "avoid", unknown: "help" };

type SearchState =
  | { kind: "idle" }
  | { kind: "loading"; query: string }
  | { kind: "done"; query: string; recipes: RecipeSearchResult[] }
  | { kind: "error"; query: string; messageKey: string };

/** name → file URI, or null once generation was tried and failed. Absent = not resolved yet. */
type Thumbs = Readonly<Record<string, string | null>>;

const useStyles = makeStyles((t) => ({
  header: { paddingHorizontal: 0 },
  list: { paddingHorizontal: t.spacing.lg },
  search: { marginTop: 14 },
  note: { marginTop: t.spacing.sm, marginHorizontal: 2 },
  notice: { marginTop: t.spacing.md },
  secH: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  secSub: { marginTop: -4, marginBottom: t.spacing.md, marginHorizontal: 2 },
  gap: { height: 10 },
  // `.rc`: 76 px thumb + body, then the ingredient line across both columns
  row: { flexDirection: "row", gap: 14 },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: t.radii.tag,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  body: { flex: 1, minWidth: 0, alignItems: "flex-start", gap: 3 },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 30,
    paddingLeft: t.spacing.sm,
    paddingRight: 10,
    borderRadius: t.radii.tag,
    marginTop: 6,
  },
  ing: { marginTop: t.spacing.md, paddingTop: 10, borderTopWidth: 1, borderTopColor: t.colors.border },
  skBody: { flex: 1, gap: t.spacing.sm, paddingTop: 2 },
  disclaimer: { marginTop: t.spacing.xl, marginHorizontal: t.spacing.sm },
}));

/** Thumbnail well: kit skeleton while a picture may still come, the picture over it, a bowl when there is none. */
function Thumb({ uri, pending }: { uri: string | null | undefined; pending: boolean }) {
  const theme = useAppTheme();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  return (
    <View style={styles.thumb} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {uri ? (
        <>
          <Skeleton inCard radius={theme.radii.tag} width={THUMB} height={THUMB} style={StyleSheet.absoluteFill} />
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={reduceMotion ? null : 200}
            recyclingKey={uri}
            accessible={false}
            testID="recipe-thumb-image"
          />
        </>
      ) : pending ? (
        <Skeleton inCard radius={theme.radii.tag} width={THUMB} height={THUMB} />
      ) : (
        <Icon name="bowl" size={32} strokeWidth={1.8} color={theme.colors.accentInk} />
      )}
    </View>
  );
}

function SkeletonCards() {
  const styles = useStyles();
  const widths: [`${number}%`, `${number}%`, `${number}%`][] = [
    ["72%", "58%", "84%"],
    ["54%", "62%", "70%"],
    ["80%", "50%", "76%"],
  ];
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden testID="recipe-search-loading">
      {widths.map(([name, meta, ing], i) => (
        <React.Fragment key={i}>
          {i > 0 ? <View style={styles.gap} /> : null}
          <Card>
            <View style={styles.row}>
              <Skeleton inCard width={THUMB} height={THUMB} radius={10} />
              <View style={styles.skBody}>
                <Skeleton inCard width={name} height={20} radius={10} />
                <Skeleton inCard width={meta} height={16} radius={10} />
                <Skeleton inCard width={132} height={30} radius={10} />
              </View>
            </View>
            <Skeleton inCard width={ing} height={16} radius={10} style={{ marginTop: 14 }} />
          </Card>
        </React.Fragment>
      ))}
    </View>
  );
}

export default function RecipeSearchScreen({ navigation }: ScreenProps<"RecipeSearch">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const online = useIsOnline();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<SearchState>({ kind: "idle" });
  const [visible, setVisible] = useState<readonly string[]>([]);
  const [thumbs, setThumbs] = useState<Thumbs>({});
  // Monotonic id so a slower earlier response cannot overwrite a newer one.
  const requestIdRef = useRef(0);
  // "gen:<name>" / "cache:<name>" already asked for, and names that have a picture. Effect-only.
  const requestedRef = useRef(new Set<string>());
  const resolvedRef = useRef(new Set<string>());

  // Lazy, cache-first thumbnails (D-043): only rows on screen ask, one request per name. Online,
  // generateFoodImage reads the disk cache first and queues generation on a miss; offline only the
  // cache is read and a miss stays unresolved, so generation can run when the connection returns.
  useEffect(() => {
    for (const name of visible) {
      const key = `${online ? "gen" : "cache"}:${name}`;
      if (resolvedRef.current.has(name) || requestedRef.current.has(key)) continue;
      requestedRef.current.add(key);
      const wasOnline = online;
      void (async () => {
        let uri: string | null = null;
        try {
          uri = wasOnline
            ? await generateFoodImage(name, THUMBNAIL_STYLE)
            : await getCachedImage(name, THUMBNAIL_STYLE);
        } catch {
          logger.debug("Recipe thumbnail failed");
        }
        if (!uri && !wasOnline) return;
        if (uri) resolvedRef.current.add(name);
        setThumbs((prev) => (prev[name] ? prev : { ...prev, [name]: uri }));
      })();
    }
  }, [visible, online]);

  // Stable for the FlatList (it does not accept a changing callback); setState is stable.
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    setVisible(viewableItems.map((v) => (v.item as RecipeSearchResult).name));
  }, []);

  const runSearch = async (text: string) => {
    const term = text.trim();
    if (!term || !online) return;
    const requestId = ++requestIdRef.current;
    setSearch({ kind: "loading", query: term });
    try {
      const recipes = await geminiService.searchRenalFriendlyRecipes(term);
      if (requestId !== requestIdRef.current) return;
      setSearch({ kind: "done", query: term, recipes });
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      logger.error("Recipe search failed:", error);
      setSearch({ kind: "error", query: term, messageKey: aiErrorMessageKey(error) });
    }
  };

  const clearSearch = () => {
    requestIdRef.current++;
    setQuery("");
    setSearch({ kind: "idle" });
  };

  const openRecipe = (recipe: RecipeSearchResult) => {
    navigation.navigate("RecipeDetails", { recipeName: recipe.name, servings: recipe.servings });
  };

  const recipes = search.kind === "done" ? search.recipes : [];
  const shownQuery = search.kind === "idle" ? null : search.query;

  const metaLine = (recipe: RecipeSearchResult) =>
    [
      recipe.cuisineType?.trim(),
      recipe.cookingTime?.trim(),
      Number.isFinite(recipe.servings) && recipe.servings > 0
        ? t("recipeSearch.serves", { count: recipe.servings })
        : null,
    ]
      .filter(Boolean)
      .join(" · ");

  const renderItem = ({ item, index }: { item: RecipeSearchResult; index: number }) => {
    const band = recipeListBand(item.estimatedNutrition);
    const tone = toneColors(theme, toTone(band));
    const tagText = t(`recipeSearch.tag.${band}`);
    const meta = metaLine(item);
    const ingredients = (item.mainIngredients ?? []).filter(Boolean).join(", ");
    const thumb = thumbs[item.name];
    return (
      <Card
        onPress={() => openRecipe(item)}
        accessibilityLabel={[item.name, meta, tagText, ingredients].filter(Boolean).join(". ")}
        testID={`recipe-card-${index}`}
      >
        <View style={styles.row}>
          <Thumb uri={thumb} pending={thumb === undefined && online} />
          <View style={styles.body}>
            <AppText variant="tileTitle" numberOfLines={2}>
              {item.name}
            </AppText>
            {meta ? (
              <AppText variant="bodySmall" color="inkMuted">
                {meta}
              </AppText>
            ) : null}
            <View style={[styles.tag, { backgroundColor: tone.bg }]} testID={`recipe-tag-${index}-${band}`}>
              <Icon name={TAG_SYMBOL[band]} size={18} strokeWidth={2.3} color={tone.fg} />
              <AppText variant="label" colorValue={tone.ink}>
                {tagText}
              </AppText>
            </View>
          </View>
        </View>
        {ingredients ? (
          <AppText variant="bodySmall" color="inkSecondary" style={styles.ing}>
            {ingredients}
          </AppText>
        ) : null}
      </Card>
    );
  };

  const header = (
    <View>
      <ScreenHeader
        title={t("recipeSearch.title")}
        onBack={() => navigation.goBack()}
        action={<LanguageToggle />}
        style={styles.header}
      />
      <Input
        symbol="search"
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => void runSearch(query)}
        placeholder={t("recipeSearch.searchPlaceholder")}
        accessibilityLabel={t("recipeSearch.searchLabel")}
        accessibilityState={{ disabled: !online }}
        editable={online}
        returnKeyType="search"
        autoCorrect={false}
        containerStyle={styles.search}
        testID="recipe-search-input"
        right={
          query.length > 0 && online ? (
            <IconButton
              symbol="x"
              size={22}
              color={theme.colors.inkSecondary}
              accessibilityLabel={t("recipeSearch.clear")}
              onPress={() => setQuery("")}
              testID="recipe-search-clear"
            />
          ) : undefined
        }
      />
      {online ? (
        <AppText variant="bodySmall" color="inkMuted" style={styles.note}>
          {t("recipeSearch.kfNote")}
        </AppText>
      ) : (
        <Notice
          tone="warning"
          message={recipes.length > 0 ? t("recipeSearch.offlineKept") : t("recipeSearch.offline")}
          style={styles.notice}
          testID="recipe-search-offline"
        />
      )}
      {shownQuery && (search.kind === "loading" || recipes.length > 0) ? (
        <AppText variant="section" accessibilityRole="header" style={styles.secH}>
          {t("recipeSearch.resultsFor", { query: shownQuery })}
        </AppText>
      ) : null}
      {search.kind === "loading" ? (
        <AppText variant="bodySmall" color="inkMuted" accessibilityLiveRegion="polite" style={styles.secSub}>
          {t("recipeSearch.finding")}
        </AppText>
      ) : null}
    </View>
  );

  let empty: React.ReactElement | null = null;
  if (search.kind === "loading") {
    empty = <SkeletonCards />;
  } else if (search.kind === "error") {
    empty = (
      <ErrorState
        title={t("recipeSearch.error")}
        message={t(search.messageKey)}
        onRetry={online ? () => void runSearch(search.query) : undefined}
        onBack={() => navigation.goBack()}
        testID="recipe-search-error"
      />
    );
  } else if (search.kind === "done") {
    empty = (
      <EmptyState
        symbol="search"
        title={t("recipeSearch.empty", { query: search.query })}
        secondaryAction={{ label: t("recipeSearch.clear"), onPress: clearSearch }}
        testID="recipe-search-empty"
      />
    );
  } else if (online) {
    empty = <EmptyState symbol="bowl" title={t("recipeSearch.idle")} testID="recipe-search-idle" />;
  }

  return (
    <Screen scroll={false}>
      <FlatList
        data={recipes}
        keyExtractor={(item, index) => `${item.name}-${index}`}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={
          recipes.length > 0 ? (
            <AppText variant="caption" color="inkMuted" center style={styles.disclaimer}>
              {t("recipeSearch.disclaimer")}
            </AppText>
          ) : null
        }
        ItemSeparatorComponent={ItemGap}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={VIEWABILITY_CONFIG}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + theme.spacing.xxxl }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        testID="recipe-search-list"
      />
    </Screen>
  );
}

function ItemGap() {
  const styles = useStyles();
  return <View style={styles.gap} />;
}
