import React, { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, AppState, SectionList, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ScreenProps } from "../types/navigation";
import type { SearchHistoryItem } from "../types/searchHistory";
import searchHistoryService from "../services/searchHistoryService";
import { useFocusLoad } from "../hooks/useLoad";
import { useActivePerson } from "../hooks/useActivePerson";
import { useIsOnline } from "../network/NetworkProvider";
import { historyResultsParams } from "../navigation/historyResults";
import { bandOfStored } from "../utils/dishAnalysis";
import {
  checkGrams,
  checkNames,
  checkSource,
  groupByDay,
  groupByDish,
  matchesQuery,
  normalizeQuery,
  time24,
  type DayGroup,
  type DishGroup,
} from "../utils/checkHistory";
import { logger } from "../utils/logger";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { CheckMeta, useCheckMetaWords, useHistoryDates } from "../components/HistoryParts";
import {
  AppText,
  BandTag,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  Input,
  ListRow,
  LoadingState,
  Notice,
  Screen,
  ScreenHeader,
  Segmented,
  Skeleton,
  useIsGujarati,
} from "../components/ui";

type Mode = "day" | "dish";

/** How long the "removed" notice offers Undo before it goes. */
export const UNDO_MS = 6000;

interface Loaded {
  items: SearchHistoryItem[];
  /** When the list was read: "today", weeks and months are relative to it. */
  now: Date;
}

async function readHistory(): Promise<Loaded> {
  return { items: await searchHistoryService.getSearchHistory(), now: new Date() };
}

/** One block of the list: a day's card (By day) or the dish card (By dish). */
type Block =
  | { kind: "day"; day: DayGroup }
  | { kind: "check"; item: SearchHistoryItem; index: number; last: boolean; groupKey: string };
interface Section {
  key: string;
  day?: DayGroup;
  /** By dish: this section is one dish; its checks are the items while it is open. */
  dish?: { group: DishGroup; isOpen: boolean };
  /** Week / month heading drawn after this section, above the next day. */
  nextHeading?: string;
  data: Block[];
}

const useStyles = makeStyles((t) => ({
  list: { flex: 1 },
  header: { paddingHorizontal: 0 },
  sub: { marginTop: 4, marginHorizontal: 2, marginBottom: 14 },
  seg: { marginTop: 10 },
  hint: { marginTop: t.spacing.md, marginHorizontal: 4 },
  count: { marginTop: t.spacing.lg, marginHorizontal: 4 },
  week: { marginTop: 22, marginBottom: 4, marginHorizontal: 2 },
  dayHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 6,
    paddingVertical: t.spacing.sm,
    paddingHorizontal: 4,
    backgroundColor: t.colors.canvas,
  },
  dayTitle: { flex: 1 },
  dishHead: {
    marginTop: t.spacing.md,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
    borderRadius: t.radii.card,
    overflow: "hidden",
  },
  dishHeadOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  well: {
    backgroundColor: t.colors.surfaceAlt,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: t.colors.border,
    overflow: "hidden",
  },
  wellLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: t.radii.card,
    borderBottomRightRadius: t.radii.card,
  },
  undoStrip: { position: "absolute", left: t.spacing.lg, right: t.spacing.lg, gap: t.spacing.sm },
  chevronOpen: { transform: [{ rotate: "180deg" }] },
  disclaimer: { marginTop: 20, marginHorizontal: t.spacing.sm },
  skSub: { marginTop: 6, marginBottom: 18 },
  skSeg: { marginTop: 10, marginBottom: 30 },
  stateWrap: { flex: 1, paddingHorizontal: t.spacing.lg },
}));

/**
 * History (history-b.html, D-057): every saved check, searchable on English and Gujarati names,
 * By day (week / month headings, sticky day headings) or By dish (most checked first, each opening to
 * its dated checks). Edit puts a bin on each row; the bin opens the HistoryRemove sheet, which sends
 * `removeId` back here; the item is removed and an in-place notice offers Undo for UNDO_MS.
 */
export default function HistoryScreen({ navigation, route }: ScreenProps<"History">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const online = useIsOnline();
  const gu = useIsGujarati();
  const metaWords = useCheckMetaWords();
  const { person } = useActivePerson();

  const { state, setState, reload } = useFocusLoad(readHistory, [], { failure: "History did not load" });
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Mode>("day");
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // While searching every matching dish is open; these are the ones the user collapsed meanwhile.
  // Cleared when the query clears, so `open` is what shows again afterwards.
  const [closedWhileSearching, setClosedWhileSearching] = useState<Record<string, boolean>>({});
  // Removed here, hidden even if a focus re-read raced the removal and still returned them.
  const [hidden, setHidden] = useState<string[]>([]);
  const [undo, setUndo] = useState<{ item: SearchHistoryItem; failed: boolean } | null>(null);
  const [removeFailed, setRemoveFailed] = useState(false);

  // "Today", weeks and months are relative to this; refreshed when the app comes back to the front, so a
  // phone left open overnight does not keep yesterday's headings.
  const [resumedAt, setResumedAt] = useState<Date | null>(null);
  const loadedAt = state.status === "ready" ? state.data.now : new Date(0);
  const now = resumedAt && resumedAt > loadedAt ? resumedAt : loadedAt;
  const dates = useHistoryDates(now);

  const back = () => navigation.goBack();

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") setResumedAt(new Date());
    });
    return () => sub.remove();
  }, []);

  // Leaving the screen drops the "couldn't remove" notice. A failed Undo stays: the check is already
  // gone from storage, so that notice is the only way to bring it back (finding 4).
  useFocusEffect(
    useCallback(
      () => () => {
        setRemoveFailed(false);
      },
      []
    )
  );

  const changeQuery = (next: string) => {
    setQuery(next);
    if (!normalizeQuery(next)) setClosedWhileSearching({});
  };
  const toggleEditing = () => {
    setEditing((e) => !e);
    setRemoveFailed(false);
  };

  // The sheet confirmed a removal: remove it, then offer Undo. The param is cleared first so the same
  // id can come back after an Undo.
  const removeId = route.params?.removeId;
  useEffect(() => {
    if (!removeId) return;
    navigation.setParams({ removeId: undefined });
    void (async () => {
      try {
        const removed = await searchHistoryService.removeItem(removeId);
        setRemoveFailed(false);
        if (removed) {
          setHidden((ids) => [...ids, removed.id]);
          setUndo({ item: removed, failed: false });
        }
      } catch (error) {
        logger.warn("Could not remove a check", error instanceof Error ? error.message : "unknown");
        setRemoveFailed(true);
      }
    })();
  }, [removeId, navigation]);

  // The Undo offer is announced, then goes after a few seconds, unless a screen reader is on (it needs
  // longer than six seconds to reach the button): then it stays until Undo or Dismiss. A failed Undo
  // stays until it works or is dismissed.
  const undoMessage = undo
    ? t(undo.failed ? "history.restoreFailed" : "history.removed", { name: checkNames(undo.item, gu).primary })
    : null;
  const undoFailed = undo?.failed ?? false;
  useEffect(() => {
    if (!undoMessage) return;
    void AccessibilityInfo.announceForAccessibility(undoMessage);
    if (undoFailed) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void AccessibilityInfo.isScreenReaderEnabled().then((on) => {
      if (cancelled || on) return;
      timer = setTimeout(() => setUndo(null), UNDO_MS);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [undo, undoMessage, undoFailed]);

  const restore = async (item: SearchHistoryItem) => {
    try {
      await searchHistoryService.restoreItem(item);
      setHidden((ids) => ids.filter((id) => id !== item.id));
      setUndo(null);
      // Put it back in place without a reload (the list may already have been re-read without it).
      setState((prev) => {
        if (prev.status !== "ready" || prev.data.items.some((i) => i.id === item.id)) return prev;
        const items = [...prev.data.items, item].sort((a, b) => b.timestamp - a.timestamp);
        return { status: "ready", data: { ...prev.data, items } };
      });
    } catch (error) {
      logger.warn("Could not restore a check", error instanceof Error ? error.message : "unknown");
      setUndo({ item, failed: true });
    }
  };

  const openItem = (item: SearchHistoryItem) => navigation.navigate("Results", historyResultsParams(item));
  // While an Undo has failed, that check exists nowhere but in this notice. A new removal would replace
  // it and lose the check for good, so the bin does nothing until Undo works or the notice is dismissed
  // (the failed notice stays pinned in view, so the refusal is visible).
  const askRemove = (item: SearchHistoryItem) => {
    if (undo?.failed) return;
    navigation.navigate("HistoryRemove", { id: item.id });
  };
  // Pinned over the bottom of the list (not inside it), so it is on screen wherever the removed row was.
  const undoStrip =
    undo || removeFailed ? (
      <View style={[styles.undoStrip, { bottom: insets.bottom + theme.spacing.md }]} pointerEvents="box-none">
        {undo && !undo.failed ? (
          <Notice
            variant="done"
            message={t("history.removed", { name: checkNames(undo.item, gu).primary })}
            actions={[{ label: t("history.undo"), onPress: () => void restore(undo.item) }]}
            onDismiss={() => setUndo(null)}
            testID="history-undo"
          />
        ) : null}
        {undo?.failed ? (
          <Notice
            tone="danger"
            message={t("history.restoreFailed", { name: checkNames(undo.item, gu).primary })}
            actions={[{ label: t("history.undo"), onPress: () => void restore(undo.item) }]}
            onDismiss={() => setUndo(null)}
            testID="history-undo-failed"
          />
        ) : null}
        {removeFailed ? (
          <Notice
            tone="danger"
            message={t("history.removeFailed")}
            onDismiss={() => setRemoveFailed(false)}
            testID="history-remove-failed"
          />
        ) : null}
      </View>
    ) : null;

  const checksText = (count: number) => t("history.checks", { count });

  // ---- loading, error ----
  if (state.status !== "ready") {
    const header = <ScreenHeader onBack={back} title={t("history.title")} />;
    if (state.status === "error") {
      return (
        <Screen scroll={false} header={header} testID="history">
          <View style={styles.stateWrap}>
            <ErrorState message={t("history.loadFailed")} onRetry={reload} onBack={back} testID="history-error" />
          </View>
        </Screen>
      );
    }
    return (
      <Screen header={header} testID="history">
        <Skeleton width="62%" style={styles.skSub} />
        <Skeleton height={52} />
        <Skeleton height={52} style={styles.skSeg} />
        <LoadingState skeleton="rows" rows={3} title={t("history.loading")} testID="history-loading" />
      </Screen>
    );
  }

  const all = state.data.items.filter((item) => !hidden.includes(item.id));

  // ---- empty ----
  if (all.length === 0) {
    return (
      <View style={styles.list}>
        <Screen testID="history">
          <ScreenHeader onBack={back} title={t("history.title")} style={styles.header} />
          <AppText variant="bodySmall" color="inkMuted" style={styles.sub}>
            {person ? t("history.subEmpty", { person: person.name }) : t("history.subEmptyNoPerson")}
          </AppText>
          <EmptyState
            symbol="history"
            title={t("history.empty")}
            action={
              online
                ? { label: t("history.takePhoto"), symbol: "camera", onPress: () => navigation.navigate("Camera") }
                : undefined
            }
            testID="history-empty"
          />
        </Screen>
        {undoStrip}
      </View>
    );
  }

  const normQuery = normalizeQuery(query);
  const searching = normQuery.length > 0;
  const shown = all.filter((item) => matchesQuery(item, normQuery));
  const highlight = query.trim();
  const isDishOpen = (key: string) => (searching ? !closedWhileSearching[key] : !!open[key]);

  // ---- rows ----
  const sideOf = (item: SearchHistoryItem, withTime: boolean) => (
    <>
      <BandTag band={bandOfStored(item)} testID={`history-band-${item.id}`} />
      {withTime ? (
        <AppText variant="caption" color="inkMuted">
          {time24(item.timestamp)}
        </AppText>
      ) : null}
    </>
  );
  const binFor = (item: SearchHistoryItem) =>
    editing ? (
      <IconButton
        symbol="trash"
        accessibilityLabel={t("history.removeA11y", {
          name: checkNames(item, gu).primary,
          when: `${dates.when(item.timestamp)} ${time24(item.timestamp)}`,
        })}
        onPress={() => askRemove(item)}
        testID={`history-remove-${item.id}`}
      />
    ) : undefined;
  const spoken = (item: SearchHistoryItem, lead: (string | null)[]) => {
    const source = checkSource(item);
    const grams = checkGrams(item);
    return [...lead, ...metaWords(source, grams), t(`kit.verdict.word.${bandOfStored(item)}`)]
      .filter(Boolean)
      .join(", ");
  };

  const dayRow = (item: SearchHistoryItem, index: number) => {
    const names = checkNames(item, gu);
    const time = time24(item.timestamp);
    return (
      <ListRow
        key={item.id}
        divided={index > 0}
        title={names.primary}
        titleAlt={names.secondary}
        highlight={highlight}
        subtitle={<CheckMeta source={checkSource(item)} grams={checkGrams(item)} />}
        side={sideOf(item, true)}
        onPress={() => openItem(item)}
        accessibilityLabel={`${spoken(item, [names.primary, names.secondary])}, ${time}`}
        accessory={binFor(item)}
        testID={`history-row-${item.id}`}
      />
    );
  };

  const dishCheckRow = (item: SearchHistoryItem, index: number) => {
    const when = `${dates.when(item.timestamp)} · ${time24(item.timestamp)}`;
    return (
      <ListRow
        key={item.id}
        divided={index > 0}
        title={when}
        subtitle={<CheckMeta source={checkSource(item)} grams={checkGrams(item)} />}
        side={sideOf(item, false)}
        onPress={() => openItem(item)}
        accessibilityLabel={spoken(item, [checkNames(item, gu).primary, when])}
        accessory={binFor(item)}
        testID={`history-row-${item.id}`}
      />
    );
  };

  // One section per dish: the dish row is the section header, its checks the items (so a long list of
  // open dishes still virtualises).
  const dishHeader = ({ group, isOpen }: { group: DishGroup; isOpen: boolean }) => {
    const first = group.items[0];
    const names = checkNames(first, gu);
    const meta = t("history.dishMeta", {
      checks: checksText(group.items.length),
      when: dates.whenLower(first.timestamp),
    });
    return (
      <View style={[styles.dishHead, isOpen && styles.dishHeadOpen]}>
        <ListRow
          title={names.primary}
          titleAlt={names.secondary}
          highlight={highlight}
          subtitle={meta}
          expanded={isOpen}
          side={
            <Icon name="down" size={24} color={theme.colors.inkMuted} style={isOpen ? styles.chevronOpen : undefined} />
          }
          onPress={() =>
            searching
              ? setClosedWhileSearching((c) => ({ ...c, [group.key]: isOpen }))
              : setOpen((o) => ({ ...o, [group.key]: !isOpen }))
          }
          accessibilityLabel={[names.primary, names.secondary, meta].filter(Boolean).join(", ")}
          testID={`history-dish-${group.key}`}
        />
      </View>
    );
  };

  // ---- sections ----
  let sections: Section[] = [];
  let firstHeading: string | null = null;
  if (mode === "day") {
    const days = groupByDay(shown, now);
    sections = days.map((day, i) => {
      const next = days[i + 1];
      return {
        key: day.key,
        day,
        nextHeading: next?.startsBucket ? dates.bucketLabel(next.bucket) : undefined,
        data: [{ kind: "day", day }],
      };
    });
    if (days.length > 0) firstHeading = dates.bucketLabel(days[0].bucket);
  } else if (shown.length > 0) {
    sections = groupByDish(shown).map((group) => {
      const isOpen = isDishOpen(group.key);
      return {
        key: `dish:${group.key}`,
        dish: { group, isOpen },
        data: isOpen
          ? group.items.map((item, index) => ({
              kind: "check" as const,
              item,
              index,
              last: index === group.items.length - 1,
              groupKey: group.key,
            }))
          : [],
      };
    });
  }

  const listHeader = (
    <View>
      <ScreenHeader
        onBack={back}
        title={t("history.title")}
        action={{
          label: editing ? t("history.done") : t("history.edit"),
          onPress: toggleEditing,
          selected: editing,
        }}
        style={styles.header}
      />
      <AppText variant="bodySmall" color="inkMuted" style={styles.sub}>
        {person
          ? t("history.sub", { person: person.name, checks: checksText(all.length) })
          : t("history.subNoPerson", { checks: checksText(all.length) })}
      </AppText>
      <Input
        variant="search"
        value={query}
        onChangeText={changeQuery}
        placeholder={t("history.searchPlaceholder")}
        accessibilityLabel={t("history.searchLabel")}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        right={
          query ? (
            <IconButton
              symbol="close"
              accessibilityLabel={t("history.clearSearch")}
              onPress={() => changeQuery("")}
              color={theme.colors.inkSecondary}
              testID="history-clear"
            />
          ) : null
        }
        testID="history-search"
      />
      <Segmented<Mode>
        options={[
          { value: "day", label: t("history.byDay") },
          { value: "dish", label: t("history.byDish") },
        ]}
        value={mode}
        onChange={setMode}
        accessibilityLabel={t("history.showBy")}
        style={styles.seg}
        testID="history-mode"
      />
      {editing ? (
        <AppText variant="bodySmall" color="inkMuted" style={styles.hint}>
          {t("history.editHint")}
        </AppText>
      ) : null}
      {searching && shown.length > 0 ? (
        <AppText variant="label" color="inkSecondary" style={styles.count} accessibilityLiveRegion="polite">
          {t("history.matches", { count: shown.length, q: query.trim() })}
        </AppText>
      ) : null}
      {firstHeading ? (
        <AppText variant="section" accessibilityRole="header" style={styles.week}>
          {firstHeading}
        </AppText>
      ) : null}
    </View>
  );

  const listFooter = (
    <View>
      {searching && shown.length === 0 ? (
        <EmptyState
          inline
          symbol="search"
          title={t("history.noMatch", { q: query.trim() })}
          secondaryAction={{ label: t("history.clearSearch"), onPress: () => changeQuery("") }}
          testID="history-no-match"
        />
      ) : null}
      <AppText variant="caption" color="inkMuted" center style={styles.disclaimer}>
        {t("results.disclaimer")}
      </AppText>
    </View>
  );

  return (
    <View style={styles.list}>
      <Screen scroll={false} testID="history">
        <SectionList<Block, Section>
          style={styles.list}
          sections={sections}
          keyExtractor={(block) => (block.kind === "day" ? block.day.key : `${block.groupKey}:${block.item.id}`)}
          // By day the day headings stick; By dish the dish rows are headers that scroll away.
          stickySectionHeadersEnabled={mode === "day"}
          // By day each day is one cell (its whole card), plus a header and a footer: about eight days first.
          initialNumToRender={24}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: insets.bottom + 40 }}
          ListHeaderComponent={listHeader}
          ListFooterComponent={listFooter}
          renderSectionHeader={({ section }) => {
            if (section.dish) return dishHeader(section.dish);
            if (!section.day) return null;
            const [main, second] = dates.dayHeading(section.day.timestamp);
            return (
              <View style={styles.dayHead} accessible accessibilityRole="header" testID={`history-day-${section.key}`}>
                <AppText variant="bodyStrong" style={styles.dayTitle}>
                  {main}{" "}
                  <AppText variant="body" color="inkMuted">
                    {second}
                  </AppText>
                </AppText>
                <AppText variant="caption" color="inkMuted">
                  {checksText(section.day.items.length)}
                </AppText>
              </View>
            );
          }}
          renderSectionFooter={({ section }) =>
            section.nextHeading ? (
              <AppText variant="section" accessibilityRole="header" style={styles.week}>
                {section.nextHeading}
              </AppText>
            ) : null
          }
          renderItem={({ item: block }) =>
            block.kind === "day" ? (
              <Card padding="none">{block.day.items.map(dayRow)}</Card>
            ) : (
              <View style={[styles.well, block.last && styles.wellLast]}>{dishCheckRow(block.item, block.index)}</View>
            )
          }
        />
      </Screen>
      {undoStrip}
    </View>
  );
}
