import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import type { SearchHistoryItem } from "../types/searchHistory";
import type { DailyLimits } from "../constants/ckdLimits";
import peopleService from "../services/peopleService";
import searchHistoryService from "../services/searchHistoryService";
import { useIsOnline } from "../network/NetworkProvider";
import { useFocusLoad } from "../hooks/useLoad";
import { historyResultsParams } from "../navigation/historyResults";
import { bandOfStored, dayAtDisplayPrecision } from "../utils/dishAnalysis";
import { fitsUsualDay, type DayAmounts } from "../utils/verdict";
import { makeStyles } from "../theme/ThemeProvider";
import {
  AppText,
  BandTag,
  BrandMark,
  Button,
  Card,
  DOCK_SPACE,
  DOCK_SPACE_WITH_NOTE,
  Dock,
  EmptyState,
  ErrorState,
  Gauge,
  LanguageToggle,
  ListRow,
  LoadingState,
  Screen,
  Tile,
  formatNumber,
  useIsGujarati,
} from "../components/ui";

const RECENT_COUNT = 5;
const ZERO_PORTION: DayAmounts = { calories: 0, potassium_mg: 0, phosphorus_mg: 0, sodium_mg: 0, protein_g: 0 };
const GAUGES = [
  { key: "potassium", unit: "mg", labelKey: "results.potassium" },
  { key: "phosphorus", unit: "mg", labelKey: "results.phosphorus" },
  { key: "sodium", unit: "mg", labelKey: "results.sodium" },
  { key: "protein", unit: "g", labelKey: "results.protein" },
] as const;

/** The usual-day card's data (one person, D-059). */
interface Usual {
  totals: DayAmounts;
  limits: DailyLimits;
  empty: boolean;
}

async function readUsual(): Promise<Usual> {
  const [totals, limits, items] = await Promise.all([
    peopleService.usualDayTotals(),
    peopleService.getLimits(),
    peopleService.listUsualDay(),
  ]);
  return { totals, limits, empty: items.length === 0 };
}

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
  usualTitle: { flex: 1, minWidth: 0 },
  note: { marginTop: 2, marginBottom: 14 },
  tubes: { flexDirection: "row", gap: 6 },
  setUp: { marginTop: t.spacing.lg },
  section: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: t.spacing.md },
  disclaimer: { marginTop: 20, marginHorizontal: t.spacing.sm },
}));

/**
 * Home (results.html "Home", home-states.html): the usual day as gauges, recent checks, tiles, and
 * the dock with the shutter. One person (D-059): no first-run form and no person control. An empty
 * usual day shows unknown gauges ("Not set") and a set-up action, never zeros.
 */
export default function HomeScreen({ navigation }: ScreenProps<"Home">) {
  const { t } = useTranslation();
  const styles = useStyles();
  const online = useIsOnline();
  const gu = useIsGujarati();

  const { state: usual, reload: reloadUsual } = useFocusLoad(readUsual, [], { failure: "Usual day did not load" });
  // A failed read is shown as a failure, never as "no checks" (D-037).
  const { state: history, reload: reloadHistory } = useFocusLoad(() => searchHistoryService.getSearchHistory(), [], {
    failure: "History did not load",
  });

  const openItem = (item: SearchHistoryItem) => navigation.navigate("Results", historyResultsParams(item));

  // ---- Usual-day card ----
  const renderUsual = () => {
    if (usual.status === "loading") return <LoadingState skeleton="gauges" title={t("home.loadingUsual")} />;
    if (usual.status === "error") {
      return (
        <View style={styles.usual}>
          <ErrorState inline message={t("home.usualFailed")} onRetry={reloadUsual} />
        </View>
      );
    }
    const { totals, limits, empty } = usual.data;
    const fit = fitsUsualDay({ usual: dayAtDisplayPrecision(totals), portion: ZERO_PORTION }, limits);
    return (
      <View style={styles.usual} testID="home-usual">
        <View style={styles.usualHead}>
          <AppText
            variant="personName"
            accessibilityRole="header"
            numberOfLines={1}
            style={styles.usualTitle}
            testID="home-usual-title"
          >
            {t("home.usualDay")}
          </AppText>
          {!empty ? (
            <Button
              label={t("home.edit")}
              variant="secondary"
              size="sm"
              onPress={() => navigation.navigate("UsualDay")}
              testID="home-edit-usual"
            />
          ) : null}
        </View>
        <AppText variant="bodySmall" color="inkMuted" style={styles.note}>
          {empty ? t("home.unsetNote") : t("home.usualNote")}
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
            onPress={() => navigation.navigate("UsualDay")}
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
    if (history.status === "loading") return <LoadingState skeleton="rows" rows={3} title={t("home.loadingHistory")} />;
    if (history.status === "error") {
      return (
        <Card padding="none">
          <ErrorState inline message={t("home.loadFailed")} onRetry={reloadHistory} />
        </Card>
      );
    }
    if (history.data.length === 0) {
      return (
        <Card padding="none">
          <EmptyState inline symbol="bowl" title={t("home.noChecks")} />
        </Card>
      );
    }
    return (
      <Card padding="none" testID="home-recent">
        {history.data.slice(0, RECENT_COUNT).map((item, i) => {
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
              divided={i > 0}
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
      </Card>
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
        </View>

        {renderUsual()}

        <AppText variant="section" accessibilityRole="header" style={styles.section}>
          {t("home.recent")}
        </AppText>
        {renderRecent()}

        <View style={styles.tiles}>
          {history.status === "ready" && history.data.length > 0 ? (
            <Tile
              wide
              symbol="history"
              title={t("home.historyTile")}
              subtitle={t("home.historyTileSub", { count: history.data.length })}
              onPress={() => navigation.navigate("History")}
              testID="tile-history"
            />
          ) : null}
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
