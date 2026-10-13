import React, { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, Pressable, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import peopleService, { type Person, type UsualDayItem } from "../services/peopleService";
import foodTableService, {
  dayAmountsOf,
  type DataQuality,
  type Food,
  type SearchCandidate,
} from "../services/foodTableService";
import { DAILY_LIMIT_UNITS, type DailyLimitKey, type DailyLimits } from "../constants/ckdLimits";
import { fitsUsualDay, type DayAmounts } from "../utils/verdict";
import { logger } from "../utils/logger";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Gauge,
  Icon,
  Input,
  LoadingState,
  Notice,
  Screen,
  ScreenHeader,
  SourceLine,
  Spinner,
  formatNumber,
  useIsGujarati,
  type SourceKind,
} from "../components/ui";

/** Wait after the last keystroke before searching the food table. */
export const SEARCH_DEBOUNCE_MS = 250;
/** Largest amount one usual-day item may have; anything above is a typo. */
export const MAX_ITEM_GRAMS = 2000;
const SEARCH_LIMIT = 20;

/** The four tubes, in the order of the prototype (people.html `.tubes`). */
const GAUGES = [
  { key: "potassium", unit: "mg" },
  { key: "phosphorus", unit: "mg" },
  { key: "sodium", unit: "mg" },
  { key: "protein", unit: "g" },
] as const;

/** The usual-day card measures the day on its own: a zero portion, so a known day shows "left". */
const NO_PORTION: DayAmounts = { calories: 0, potassium_mg: 0, phosphorus_mg: 0, sodium_mg: 0, protein_g: 0 };
const UNKNOWN_AMOUNTS: DayAmounts = {
  calories: null,
  potassium_mg: null,
  phosphorus_mg: null,
  sodium_mg: null,
  protein_g: null,
};

const QUALITY_SOURCE: Record<DataQuality, SourceKind> = {
  reference: "verified",
  household: "verified",
  uncurated: "estimate",
};

interface Row {
  item: UsualDayItem;
  /** Null when the food is no longer in the table (its numbers are then unknown). */
  food: Food | null;
  amounts: DayAmounts;
}

interface Loaded {
  person: Person;
  rows: Row[];
  totals: DayAmounts;
  limits: DailyLimits;
}

type Phase = { kind: "loading" } | { kind: "error" } | { kind: "noPerson" } | { kind: "ready"; data: Loaded };

type Search =
  { query: string; status: "done"; results: SearchCandidate[] } | { query: string; status: "error"; results: [] };

/** Everything the screen shows, read from user.db and the food table. Throws on storage failure (D-037). */
async function fetchUsualDay(personId: string | undefined): Promise<Loaded | null> {
  const person = personId ? await peopleService.getPerson(personId) : await peopleService.getActivePerson();
  if (!person) return null;
  const [items, limits, totals] = await Promise.all([
    peopleService.listUsualDay(person.id),
    peopleService.getLimits(person.id),
    peopleService.usualDayTotals(person.id),
  ]);
  const foods = new Map<string, Food | null>();
  for (const id of new Set(items.map((i) => i.foodId))) foods.set(id, await foodTableService.getById(id));
  const rows = items.map((item) => {
    const food = foods.get(item.foodId) ?? null;
    const amounts = food ? dayAmountsOf(foodTableService.scale(food, item.grams).nutrients) : UNKNOWN_AMOUNTS;
    return { item, food, amounts };
  });
  return { person, rows, totals, limits };
}

/** A typed amount in grams, or null when it is not a number from 1 to MAX_ITEM_GRAMS. */
export function parseGrams(text: string): number | null {
  const value = Number(text.trim().replace(",", "."));
  if (!text.trim() || !Number.isFinite(value) || value < 1 || value > MAX_ITEM_GRAMS) return null;
  return Math.round(value * 10) / 10;
}

const useStyles = makeStyles((t) => ({
  usual: { paddingHorizontal: 14, paddingTop: t.spacing.lg, paddingBottom: 18 },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.sm,
    minHeight: 44,
    borderRadius: t.radii.pill,
    paddingRight: 6,
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  personName: { flexShrink: 1 },
  note: { marginTop: 2, marginBottom: 14 },
  tubes: { flexDirection: "row", gap: 6 },
  section: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  list: { padding: 0 },
  row: { paddingVertical: 13, paddingHorizontal: 14, gap: 6 },
  rowDivided: { borderTopWidth: 1, borderTopColor: t.colors.border },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  rowText: { flex: 1, minWidth: 0 },
  portion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    alignSelf: "flex-start",
    borderRadius: t.radii.pill,
    paddingRight: t.spacing.sm,
  },
  pressed: { backgroundColor: t.colors.surfaceAlt },
  block: { marginTop: t.spacing.md },
  notice: { marginTop: t.spacing.md },
  addPanel: { marginTop: t.spacing.md, gap: t.spacing.md },
  candidate: {
    paddingVertical: 10,
    paddingHorizontal: t.spacing.xs,
    minHeight: 64,
    justifyContent: "center",
    borderRadius: t.radii.tag,
  },
  candidateDivided: { borderTopWidth: 1, borderTopColor: t.colors.border },
  candidateSource: { marginTop: 4 },
  searching: { alignItems: "flex-start", paddingVertical: t.spacing.sm },
  editor: { gap: t.spacing.md, marginTop: t.spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  roNote: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, marginTop: -2, marginBottom: 12 },
  roNoteText: { flex: 1 },
  limits: { paddingVertical: 2, paddingHorizontal: t.spacing.lg },
  limitRow: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 12 },
  limitDivided: { borderTopWidth: 1, borderTopColor: t.colors.borderStrong },
  disclaimer: { marginTop: 20, marginHorizontal: t.spacing.sm },
}));

interface GramsEditorProps {
  food: Food | null;
  initialGrams: number | null;
  confirmLabel: string;
  busy: boolean;
  onConfirm: (grams: number) => void;
  onCancel: () => void;
  testID: string;
}

/** Grams for one food: the table's household portions as chips, a grams field, confirm and cancel. */
function GramsEditor({ food, initialGrams, confirmLabel, busy, onConfirm, onCancel, testID }: GramsEditorProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const gujarati = useIsGujarati();
  const [text, setText] = useState(initialGrams === null ? "" : String(initialGrams));
  const [error, setError] = useState<string | null>(null);
  const unit = t("common.units.g");
  const portions = food?.portions ?? [];

  const confirm = () => {
    const grams = parseGrams(text);
    if (grams === null) {
      setError(t("usualDay.grams.invalid", { max: formatNumber(MAX_ITEM_GRAMS) }));
      return;
    }
    setError(null);
    onConfirm(grams);
  };

  return (
    <View style={styles.editor} testID={testID}>
      {portions.length > 0 ? (
        <View style={styles.chips}>
          {portions.map((p) => {
            const label = (gujarati && p.labelGu) || p.labelEn;
            return (
              <Chip
                key={`${p.labelEn}-${p.grams}`}
                label={t("usualDay.grams.portion", { label, grams: formatNumber(p.grams), unit })}
                selected={parseGrams(text) === p.grams}
                onPress={() => {
                  setText(String(p.grams));
                  setError(null);
                }}
                testID={`${testID}-portion-${p.grams}`}
              />
            );
          })}
        </View>
      ) : null}
      <Input
        label={t("usualDay.grams.label")}
        value={text}
        onChangeText={(value) => {
          setText(value);
          setError(null);
        }}
        keyboardType="decimal-pad"
        returnKeyType="done"
        onSubmitEditing={confirm}
        maxLength={7}
        error={error}
        right={
          <AppText variant="unit" color="inkMuted">
            {unit}
          </AppText>
        }
        testID={`${testID}-grams`}
      />
      <View style={styles.actions}>
        <Button label={confirmLabel} onPress={confirm} loading={busy} size="sm" testID={`${testID}-confirm`} />
        <Button label={t("common.cancel")} onPress={onCancel} variant="secondary" size="sm" disabled={busy} />
      </View>
    </View>
  );
}

/**
 * Usual-day editor (people.html "Usual-day editor"): the person's standard day as gauge tubes over
 * the list of foods it is made of. Add a food from the local table, change its grams, remove it.
 * Everything is on the phone, so it works offline. An empty day is unknown, never zero (D-042).
 */
export default function UsualDayScreen({ navigation, route }: ScreenProps<"UsualDay">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const gujarati = useIsGujarati();
  const personIdParam = route.params?.personId;

  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Add flow: closed, searching, or a picked food waiting for its grams.
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search | null>(null);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [picked, setPicked] = useState<Food | null>(null);

  const foodName = (food: Pick<Food, "nameEn" | "nameGu"> | null) =>
    food ? (gujarati && food.nameGu) || food.nameEn : t("usualDay.missingFood");

  const showData = (data: Loaded | null) => setPhase(data ? { kind: "ready", data } : { kind: "noPerson" });

  const refresh = async () => {
    try {
      showData(await fetchUsualDay(personIdParam));
    } catch (error) {
      logger.error("Failed to load the usual day:", error);
      setPhase({ kind: "error" });
    }
  };

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchUsualDay(personIdParam).then(
        (data) => {
          if (!cancelled) setPhase(data ? { kind: "ready", data } : { kind: "noPerson" });
        },
        (error: unknown) => {
          logger.error("Failed to load the usual day:", error);
          if (!cancelled) setPhase({ kind: "error" });
        }
      );
      return () => {
        cancelled = true;
      };
    }, [personIdParam])
  );

  const trimmed = query.trim();
  const lang = gujarati ? "gu" : "en";
  useEffect(() => {
    if (!adding || picked || !trimmed) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      foodTableService.search(trimmed, { lang, limit: SEARCH_LIMIT }).then(
        (results) => {
          if (!cancelled) setSearch({ query: trimmed, status: "done", results });
        },
        (error: unknown) => {
          logger.error("Food search failed:", error);
          if (!cancelled) setSearch({ query: trimmed, status: "error", results: [] });
        }
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [adding, picked, trimmed, lang, searchAttempt]);

  const retry = () => {
    setPhase({ kind: "loading" });
    void refresh();
  };

  const openSwitcher = () => {
    if (personIdParam) navigation.setParams({ personId: undefined });
    navigation.navigate("PersonSwitcher");
  };

  const openAdd = () => {
    setAdding(true);
    setEditingId(null);
    setQuery("");
    setSearch(null);
    setPicked(null);
    setNotice(null);
  };

  const closeAdd = () => {
    setAdding(false);
    setQuery("");
    setSearch(null);
    setPicked(null);
  };

  const pick = async (candidate: SearchCandidate) => {
    setNotice(null);
    try {
      const food = await foodTableService.getById(candidate.id);
      if (!food) throw new Error(`No food ${candidate.id}`);
      setPicked(food);
    } catch (error) {
      logger.error("Failed to open a food:", error);
      setNotice({ tone: "danger", message: t("usualDay.openFailed") });
    }
  };

  const add = async (person: Person, food: Food, grams: number) => {
    setBusy(true);
    try {
      await peopleService.addUsualDayItem(person.id, { foodId: food.id, grams });
      closeAdd();
      await refresh();
      setNotice({ tone: "success", message: t("usualDay.added", { food: foodName(food) }) });
    } catch (error) {
      logger.error("Failed to add a usual-day item:", error);
      setNotice({ tone: "danger", message: t("usualDay.addFailed", { food: foodName(food) }) });
    } finally {
      setBusy(false);
    }
  };

  const changeGrams = async (row: Row, grams: number) => {
    setBusy(true);
    try {
      await peopleService.updateUsualDayItem(row.item.id, { grams });
      setEditingId(null);
      await refresh();
    } catch (error) {
      logger.error("Failed to change a usual-day item:", error);
      setNotice({ tone: "danger", message: t("usualDay.updateFailed", { food: foodName(row.food) }) });
    } finally {
      setBusy(false);
    }
  };

  const confirmRemove = (person: Person, row: Row) => {
    const food = foodName(row.food);
    Alert.alert(t("usualDay.removeTitle", { food }), t("usualDay.removeBody", { name: person.name }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("usualDay.remove"),
        style: "destructive",
        onPress: async () => {
          setNotice(null);
          try {
            await peopleService.removeUsualDayItem(row.item.id);
            if (editingId === row.item.id) setEditingId(null);
            await refresh();
          } catch (error) {
            logger.error("Failed to remove a usual-day item:", error);
            setNotice({ tone: "danger", message: t("usualDay.removeFailed", { food }) });
          }
        },
      },
    ]);
  };

  const header = <ScreenHeader onBack={() => navigation.goBack()} />;

  if (phase.kind === "loading") {
    return (
      <Screen header={header} testID="usual-day-loading">
        <LoadingState skeleton="gauges" title={t("usualDay.loading")} />
        <AppText variant="section" accessibilityRole="header" style={styles.section}>
          {t("usualDay.meals")}
        </AppText>
        <LoadingState skeleton="rows" rows={3} title={t("usualDay.loading")} />
      </Screen>
    );
  }

  if (phase.kind === "error") {
    return (
      <Screen header={header} scroll={false}>
        <ErrorState message={t("usualDay.loadError")} onRetry={retry} onBack={() => navigation.goBack()} />
      </Screen>
    );
  }

  if (phase.kind === "noPerson") {
    return (
      <Screen header={header} scroll={false}>
        <EmptyState
          symbol="bowl"
          title={t("usualDay.noPerson")}
          action={{ label: t("usualDay.noPersonAction"), onPress: openSwitcher }}
        />
      </Screen>
    );
  }

  const { person, rows, totals, limits } = phase.data;
  const fits = fitsUsualDay({ usual: totals, portion: NO_PORTION }, limits);
  const amountText = (value: number | null, unit: "mg" | "g") =>
    value === null
      ? t("verdict.notAvailable")
      : `${formatNumber(value, unit === "mg" ? 0 : 1)} ${t(`common.units.${unit}`)}`;
  const searchShown = search && search.query === trimmed ? search : null;

  return (
    <Screen header={header} testID="usual-day">
      <Card style={styles.usual} padding="none">
        <Pressable
          onPress={openSwitcher}
          accessibilityRole="button"
          accessibilityLabel={t("kit.person.change", { name: person.name })}
          style={({ pressed }) => [styles.person, pressed && styles.pressed]}
          testID="usual-day-person"
        >
          <Avatar name={person.name} size={32} />
          <AppText variant="personName" accessibilityRole="header" style={styles.personName} numberOfLines={2}>
            {t("usualDay.title", { name: person.name })}
          </AppText>
          <Icon name="down" size={20} color={theme.colors.inkMuted} />
        </Pressable>
        <AppText variant="bodySmall" color="inkMuted" style={styles.note}>
          {t("usualDay.note")}
        </AppText>
        <View style={styles.tubes}>
          {GAUGES.map((g) => (
            <Gauge
              key={g.key}
              variant="usual"
              reserveBeadSpace
              label={t(`usualDay.nutrients.${g.key}`)}
              unit={g.unit}
              fit={fits[g.key]}
              testID={`usual-gauge-${g.key}`}
            />
          ))}
        </View>
      </Card>

      <AppText variant="section" accessibilityRole="header" style={styles.section}>
        {t("usualDay.meals")}
      </AppText>
      {rows.length === 0 ? (
        <Card padding="none">
          <EmptyState
            inline
            symbol="bowl"
            title={t("usualDay.empty", { name: person.name })}
            testID="usual-day-empty"
          />
        </Card>
      ) : (
        <Card padding="none" testID="usual-day-list">
          {rows.map((row, index) => {
            const name = foodName(row.food);
            const grams = `${formatNumber(row.item.grams)} ${t("common.units.g")}`;
            const portion = row.item.label ? `${row.item.label} (${grams})` : grams;
            const editing = editingId === row.item.id;
            return (
              <View key={row.item.id} style={[styles.row, index > 0 && styles.rowDivided]}>
                <View style={styles.rowTop}>
                  <View style={styles.rowText}>
                    <AppText variant="tileTitle">{name}</AppText>
                    <Pressable
                      onPress={() => {
                        setEditingId(editing ? null : row.item.id);
                        setAdding(false);
                        setNotice(null);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={t("usualDay.changeGrams", { food: name, amount: portion })}
                      accessibilityState={{ expanded: editing }}
                      style={({ pressed }) => [styles.portion, pressed && styles.pressed]}
                      testID={`usual-item-${row.item.id}-edit`}
                    >
                      <AppText variant="bodySmall" color="inkMuted">
                        {portion}
                      </AppText>
                      <Icon name="pen" size={16} color={theme.colors.inkMuted} />
                    </Pressable>
                  </View>
                  <Button
                    label={t("usualDay.remove")}
                    accessibilityLabel={t("usualDay.removeA11y", { food: name })}
                    variant="secondary"
                    size="sm"
                    onPress={() => confirmRemove(person, row)}
                    testID={`usual-item-${row.item.id}-remove`}
                  />
                </View>
                <AppText variant="caption" color="inkSecondary">
                  {t("usualDay.itemNutrients", {
                    k: amountText(row.amounts.potassium_mg ?? null, "mg"),
                    p: amountText(row.amounts.phosphorus_mg ?? null, "mg"),
                    na: amountText(row.amounts.sodium_mg ?? null, "mg"),
                    protein: amountText(row.amounts.protein_g ?? null, "g"),
                  })}
                </AppText>
                {editing ? (
                  <GramsEditor
                    food={row.food}
                    initialGrams={row.item.grams}
                    confirmLabel={t("common.save")}
                    busy={busy}
                    onConfirm={(g) => void changeGrams(row, g)}
                    onCancel={() => setEditingId(null)}
                    testID={`usual-item-${row.item.id}-editor`}
                  />
                ) : null}
              </View>
            );
          })}
        </Card>
      )}

      {notice ? (
        <Notice tone={notice.tone} message={notice.message} style={styles.notice} testID="usual-day-notice" />
      ) : null}

      {adding ? (
        <Card style={styles.addPanel} testID="usual-day-add">
          {picked ? (
            <>
              <View>
                <AppText variant="personName">{foodName(picked)}</AppText>
                <SourceLine
                  kind={QUALITY_SOURCE[picked.dataQuality]}
                  text={t(`usualDay.quality.${picked.dataQuality}`)}
                />
              </View>
              <GramsEditor
                key={picked.id}
                food={picked}
                initialGrams={picked.portions[0]?.grams ?? null}
                confirmLabel={t("usualDay.addConfirm")}
                busy={busy}
                onConfirm={(g) => void add(person, picked, g)}
                onCancel={() => setPicked(null)}
                testID="usual-add-editor"
              />
            </>
          ) : (
            <>
              <Input
                label={t("usualDay.search.label")}
                placeholder={t("usualDay.search.placeholder")}
                value={query}
                onChangeText={setQuery}
                symbol="search"
                autoFocus
                autoCorrect={false}
                returnKeyType="search"
                testID="usual-search"
              />
              {!trimmed ? null : !searchShown ? (
                <View style={styles.searching}>
                  <Spinner size="small" />
                </View>
              ) : searchShown.status === "error" ? (
                <Notice
                  tone="danger"
                  message={t("usualDay.search.error")}
                  actions={[{ label: t("common.retry"), onPress: () => setSearchAttempt((n) => n + 1) }]}
                />
              ) : searchShown.results.length === 0 ? (
                <AppText variant="bodySmall" color="inkMuted" accessibilityLiveRegion="polite">
                  {t("usualDay.search.noMatch", { query: trimmed })}
                </AppText>
              ) : (
                <FlatList
                  data={searchShown.results}
                  keyExtractor={(c) => c.id}
                  scrollEnabled={false}
                  keyboardShouldPersistTaps="handled"
                  renderItem={({ item, index }) => {
                    const name = foodName(item);
                    const quality = t(`usualDay.quality.${item.dataQuality}`);
                    return (
                      <Pressable
                        onPress={() => void pick(item)}
                        accessibilityRole="button"
                        accessibilityLabel={`${name}. ${quality}`}
                        style={({ pressed }) => [
                          styles.candidate,
                          index > 0 && styles.candidateDivided,
                          pressed && styles.pressed,
                        ]}
                        testID={`usual-candidate-${item.id}`}
                      >
                        <AppText variant="tileTitle">{name}</AppText>
                        <SourceLine
                          kind={QUALITY_SOURCE[item.dataQuality]}
                          text={quality}
                          style={styles.candidateSource}
                        />
                      </Pressable>
                    );
                  }}
                />
              )}
              <View style={styles.actions}>
                <Button label={t("common.cancel")} onPress={closeAdd} variant="secondary" size="sm" />
              </View>
            </>
          )}
        </Card>
      ) : (
        <Button
          label={t("usualDay.add")}
          symbol="plus"
          variant="secondary"
          fullWidth
          onPress={openAdd}
          style={styles.block}
          testID="usual-day-add-open"
        />
      )}

      <AppText variant="section" accessibilityRole="header" style={styles.section}>
        {t("usualDay.limits")}
      </AppText>
      <View style={styles.roNote}>
        <Icon name="lock" size={18} color={theme.colors.inkMuted} />
        <AppText variant="label" color="inkSecondary" style={styles.roNoteText}>
          {t("usualDay.limitsNote")}
        </AppText>
      </View>
      <Card variant="sunk" padding="none" style={styles.limits}>
        {GAUGES.map((g, index) => {
          const key: DailyLimitKey = g.key;
          return (
            <View key={key} style={[styles.limitRow, index > 0 && styles.limitDivided]} accessible>
              <AppText variant="body" color="inkSecondary">
                {t(`usualDay.nutrients.${key}`)}
              </AppText>
              <AppText variant="bodyStrong" latin>
                {`${formatNumber(limits[key])} ${t(`common.units.${DAILY_LIMIT_UNITS[key]}`)}`}
              </AppText>
            </View>
          );
        })}
      </Card>

      <AppText variant="caption" color="inkMuted" center style={styles.disclaimer}>
        {t("usualDay.disclaimer")}
      </AppText>
    </Screen>
  );
}
