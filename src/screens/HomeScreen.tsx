import React, { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import type { SearchHistoryItem } from "../types/searchHistory";
import type { DailyLimits } from "../constants/ckdLimits";
import peopleService, { type Person } from "../services/peopleService";
import searchHistoryService from "../services/searchHistoryService";
import { useIsOnline } from "../network/NetworkProvider";
import { bandOfStored, dayAtDisplayPrecision } from "../utils/dishAnalysis";
import { fitsUsualDay, type DayAmounts } from "../utils/verdict";
import { logger } from "../utils/logger";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  Avatar,
  AppText,
  BrandMark,
  Button,
  DOCK_SPACE,
  DOCK_SPACE_WITH_NOTE,
  Dock,
  EmptyState,
  ErrorState,
  Gauge,
  Icon,
  Input,
  LanguageToggle,
  LoadingState,
  Screen,
  ThemeToggle,
  formatNumber,
} from "../components/ui";
import { usePressFeedback } from "../components/ui/press";
import { BandTag, ListCard, ListRow, Tile } from "../components/CheckRows";

const RECENT_COUNT = 5;
const ZERO_PORTION: DayAmounts = { calories: 0, potassium_mg: 0, phosphorus_mg: 0, sodium_mg: 0, protein_g: 0 };
const GAUGES = [
  { key: "potassium", unit: "mg", labelKey: "results.potassium" },
  { key: "phosphorus", unit: "mg", labelKey: "results.phosphorus" },
  { key: "sodium", unit: "mg", labelKey: "results.sodium" },
  { key: "protein", unit: "g", labelKey: "results.protein" },
] as const;

type Usual =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "noPerson" }
  | { kind: "ready"; person: Person; totals: DayAmounts; limits: DailyLimits; empty: boolean };
type History = { kind: "loading" } | { kind: "error" } | { kind: "ready"; items: SearchHistoryItem[] };

const useStyles = makeStyles((t) => ({
  topbar: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 6, paddingBottom: 14 },
  brand: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 0 },
  usual: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radii.card,
    paddingTop: t.spacing.lg,
    paddingHorizontal: 14,
    paddingBottom: 18,
    ...t.shadows.card,
  },
  usualHead: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, marginBottom: 4 },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.sm,
    minHeight: 44,
    flex: 1,
    minWidth: 0,
    borderRadius: t.radii.pill,
    paddingRight: 6,
  },
  personName: { flexShrink: 1 },
  note: { marginTop: 2, marginBottom: 14 },
  tubes: { flexDirection: "row", gap: 6 },
  setUp: { marginTop: t.spacing.lg },
  create: { gap: t.spacing.md, marginTop: t.spacing.sm },
  section: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: t.spacing.md },
  disclaimer: { marginTop: 20, marginHorizontal: t.spacing.sm },
}));

/**
 * Home (results.html "Home", home-states.html): the active person's usual day as gauges, recent
 * checks, tiles, and the dock with the shutter. First run creates a person inline; an empty usual
 * day shows unknown gauges ("Not set") and a set-up action, never zeros.
 */
export default function HomeScreen({ navigation }: ScreenProps<"Home">) {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  const online = useIsOnline();
  const gu = (i18n.resolvedLanguage ?? i18n.language ?? "en").startsWith("gu");

  const [usual, setUsual] = useState<Usual>({ kind: "loading" });
  const [history, setHistory] = useState<History>({ kind: "loading" });
  const [reload, setReload] = useState(0);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadUsual = useCallback(async (isCancelled: () => boolean) => {
    try {
      const person = await peopleService.getActivePerson();
      if (!person) {
        if (!isCancelled()) setUsual({ kind: "noPerson" });
        return;
      }
      const [totals, limits, items] = await Promise.all([
        peopleService.usualDayTotals(person.id),
        peopleService.getLimits(person.id),
        peopleService.listUsualDay(person.id),
      ]);
      if (!isCancelled()) setUsual({ kind: "ready", person, totals, limits, empty: items.length === 0 });
    } catch (error) {
      logger.warn("Usual day did not load", error instanceof Error ? error.message : "unknown");
      if (!isCancelled()) setUsual({ kind: "error" });
    }
  }, []);

  const loadHistory = useCallback(async (isCancelled: () => boolean) => {
    try {
      const items = await searchHistoryService.getSearchHistory();
      if (!isCancelled()) setHistory({ kind: "ready", items });
    } catch (error) {
      // A failed read is shown as a failure, never as "no checks" (D-037).
      logger.warn("History did not load", error instanceof Error ? error.message : "unknown");
      if (!isCancelled()) setHistory({ kind: "error" });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const isCancelled = () => cancelled;
      void loadUsual(isCancelled);
      void loadHistory(isCancelled);
      return () => {
        cancelled = true;
      };
      // `reload` re-runs both reads after Try again or creating a person.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loadUsual, loadHistory, reload])
  );

  const retryUsual = () => {
    setUsual({ kind: "loading" });
    setReload((n) => n + 1);
  };
  const retryHistory = () => {
    setHistory({ kind: "loading" });
    setReload((n) => n + 1);
  };

  const createPerson = async () => {
    const name = newName.trim();
    if (!name) {
      setCreateError(t("home.nameRequired"));
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await peopleService.createPerson(name);
      setNewName("");
      setUsual({ kind: "loading" });
      setReload((n) => n + 1);
    } catch (error) {
      logger.warn("Could not create a person", error instanceof Error ? error.message : "unknown");
      setCreateError(t("home.createFailed"));
    } finally {
      setCreating(false);
    }
  };

  const openItem = (item: SearchHistoryItem) => {
    const a = item.analysis;
    if (a) {
      navigation.navigate("Results", {
        source: a.source,
        weight: a.grams,
        grams: a.grams,
        foodId: a.foodId,
        modelEstimate: a.modelEstimate,
        barcode: a.barcode,
        photoUri: item.imageUri || undefined,
        foodName: item.foodName,
        historyId: item.id,
      });
      return;
    }
    // Older items carry the whole analysis; Results maps it through the same verdict functions.
    navigation.navigate("Results", {
      source: "history",
      weight: item.weight,
      imageUri: item.imageUri || undefined,
      searchText: item.searchText,
      nutritionData: { ...item.nutritionData, food: item.foodName, calories: item.calories, weight: item.weight },
      foodName: item.foodName,
      historyId: item.id,
    });
  };

  // ---- Usual-day card ----
  const renderUsual = () => {
    if (usual.kind === "loading") return <LoadingState skeleton="gauges" title={t("home.loadingUsual")} />;
    if (usual.kind === "error") {
      return (
        <View style={styles.usual}>
          <ErrorState inline message={t("home.usualFailed")} onRetry={retryUsual} />
        </View>
      );
    }
    if (usual.kind === "noPerson") {
      return (
        <View style={styles.usual} testID="home-first-run">
          <AppText variant="personName" accessibilityRole="header">
            {t("home.whoTitle")}
          </AppText>
          <AppText variant="bodySmall" color="inkMuted" style={styles.note}>
            {t("home.whoNote")}
          </AppText>
          <View style={styles.create}>
            <Input
              label={t("home.nameLabel")}
              value={newName}
              onChangeText={(v) => {
                setNewName(v);
                if (createError) setCreateError(null);
              }}
              placeholder={t("home.namePlaceholder")}
              error={createError}
              maxLength={60}
              returnKeyType="done"
              onSubmitEditing={() => void createPerson()}
              testID="home-name"
            />
            <Button
              label={t("home.addPerson")}
              onPress={() => void createPerson()}
              loading={creating}
              fullWidth
              testID="home-add-person"
            />
          </View>
        </View>
      );
    }
    const { person, totals, limits, empty } = usual;
    const fit = fitsUsualDay({ usual: dayAtDisplayPrecision(totals), portion: ZERO_PORTION }, limits);
    return (
      <View style={styles.usual} testID="home-usual">
        <View style={styles.usualHead}>
          <Pressable
            onPress={() => navigation.navigate("PersonSwitcher")}
            accessibilityRole="button"
            accessibilityLabel={t("kit.person.change", { name: person.name })}
            style={({ pressed }) => [styles.person, press(pressed)]}
            testID="home-person"
          >
            <Avatar name={person.name} size={32} />
            <AppText variant="personName" numberOfLines={1} style={styles.personName}>
              {t("home.usualDay", { name: person.name })}
            </AppText>
            <Icon name="down" size={20} color={theme.colors.inkMuted} />
          </Pressable>
          {!empty ? (
            <Button
              label={t("home.edit")}
              variant="secondary"
              size="sm"
              onPress={() => navigation.navigate("UsualDay", { personId: person.id })}
              testID="home-edit-usual"
            />
          ) : null}
        </View>
        <AppText variant="bodySmall" color="inkMuted" style={styles.note}>
          {empty ? t("home.unsetNote", { name: person.name }) : t("home.usualNote")}
        </AppText>
        <View style={styles.tubes}>
          {GAUGES.map((g) => (
            <Gauge
              key={g.key}
              label={t(g.labelKey)}
              unit={g.unit}
              fit={fit[g.key]}
              variant="usual"
              reserveBeadSpace={false}
              testID={`home-gauge-${g.key}`}
            />
          ))}
        </View>
        {empty ? (
          <Button
            label={t("home.setUp")}
            onPress={() => navigation.navigate("UsualDay", { personId: person.id })}
            fullWidth
            style={styles.setUp}
            testID="home-set-up"
          />
        ) : null}
      </View>
    );
  };

  // ---- Recent checks ----
  const renderRecent = () => {
    if (history.kind === "loading") return <LoadingState skeleton="rows" rows={3} title={t("home.loadingHistory")} />;
    if (history.kind === "error") {
      return (
        <ListCard>
          <ErrorState inline message={t("home.loadFailed")} onRetry={retryHistory} />
        </ListCard>
      );
    }
    if (history.items.length === 0) {
      return (
        <ListCard>
          <EmptyState inline symbol="bowl" title={t("home.noChecks")} />
        </ListCard>
      );
    }
    return (
      <ListCard testID="home-recent">
        {history.items.slice(0, RECENT_COUNT).map((item, i) => {
          const band = bandOfStored(item);
          const name = gu && item.analysis?.dishNameGu ? item.analysis.dishNameGu : item.foodName;
          const grams = item.analysis?.grams ?? item.weight;
          const portion =
            typeof grams === "number" && Number.isFinite(grams)
              ? `${formatNumber(grams)} ${t("common.units.g")}`
              : null;
          const time = searchHistoryService.formatTimestamp(item.timestamp);
          return (
            <ListRow
              key={item.id}
              first={i === 0}
              title={name}
              subtitle={portion}
              onPress={() => openItem(item)}
              accessibilityLabel={[name, portion, t(`kit.verdict.word.${band}`), time].filter(Boolean).join(", ")}
              side={
                <>
                  <BandTag band={band} testID={`recent-band-${band}`} />
                  <AppText variant="caption" color="inkMuted">
                    {time}
                  </AppText>
                </>
              }
              testID={`recent-${i}`}
            />
          );
        })}
      </ListCard>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomSpace={online ? DOCK_SPACE : DOCK_SPACE_WITH_NOTE} testID="home">
        <View style={styles.topbar}>
          <View style={styles.brand}>
            <BrandMark size={40} />
            <AppText variant="wordmark" accessibilityRole="header">
              NutriScan
            </AppText>
          </View>
          <LanguageToggle />
          <ThemeToggle />
        </View>

        {renderUsual()}

        <AppText variant="section" accessibilityRole="header" style={styles.section}>
          {t("home.recent")}
        </AppText>
        {renderRecent()}

        <View style={styles.tiles}>
          <Tile
            symbol="bowl"
            title={t("home.recipes")}
            onPress={() => navigation.navigate("RecipeSearch")}
            testID="tile-recipes"
          />
          <Tile
            symbol="bell"
            title={t("home.reminders")}
            subtitle={t("home.remindersSub")}
            onPress={() => navigation.navigate("Reminders")}
            testID="tile-reminders"
          />
          <Tile
            symbol="gear"
            title={t("home.settings")}
            subtitle={t("home.settingsSub")}
            onPress={() => navigation.navigate("Settings")}
            testID="tile-settings"
          />
        </View>

        <AppText variant="caption" color="inkMuted" center style={styles.disclaimer}>
          {t("results.disclaimer")}
        </AppText>
      </Screen>
      <Dock
        accessibilityLabel={t("home.dock")}
        shutterLabel={t("home.photo")}
        onShutter={() => navigation.navigate("Camera")}
        shutterDisabled={!online}
        left={{
          label: t("home.type"),
          symbol: "type",
          onPress: () => navigation.navigate("TextSearch"),
          testID: "dock-type",
        }}
        right={{
          label: t("home.barcode"),
          symbol: "barcode",
          onPress: () => navigation.navigate("Barcode"),
          testID: "dock-barcode",
        }}
        note={online ? undefined : t("home.dockNote")}
      />
    </View>
  );
}
