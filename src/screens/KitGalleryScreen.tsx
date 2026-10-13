/**
 * Development-only gallery of the Phase 11 kit: every component in every state, in the current
 * theme and language. Registered in App.tsx only when `__DEV__`; open it by starting Metro with
 * `EXPO_PUBLIC_START_SCREEN=KitGallery`.
 */
import { useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ScreenProps } from "../types/navigation";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { typography, type TypeVariant } from "../theme/tokens";
import { fitsUsualDay, servingVerdict, type DayAmounts } from "../utils/verdict";
import {
  AppText,
  BackButton,
  BrandMark,
  Button,
  Card,
  Chip,
  Dock,
  EmptyState,
  ErrorState,
  Gauge,
  GaugeLegend,
  ICON_NAMES,
  Icon,
  IconButton,
  LanguageToggle,
  LoadingState,
  Notice,
  NutrientCard,
  PersonChip,
  Screen,
  ScreenHeader,
  Segmented,
  SourceLine,
  ThemeModePicker,
  ThemeToggle,
  Toggle,
  VerdictBlock,
} from "../components/ui";

const USUAL: DayAmounts = { calories: 1400, potassium_mg: 1420, phosphorus_mg: 610, sodium_mg: 1560, protein_g: 34 };
const NOTHING: DayAmounts = { calories: 0, potassium_mg: 0, phosphorus_mg: 0, sodium_mg: 0, protein_g: 0 };
const UNSET: DayAmounts = { calories: null, potassium_mg: null, phosphorus_mg: null, sodium_mg: null, protein_g: null };
const PORTION: DayAmounts = { calories: 240, potassium_mg: 157, phosphorus_mg: 126, sodium_mg: 238, protein_g: 6.4 };

const GAUGES = [
  { key: "potassium", unit: "mg", labelKey: "results.potassium" },
  { key: "phosphorus", unit: "mg", labelKey: "results.phosphorus" },
  { key: "sodium", unit: "mg", labelKey: "results.sodium" },
  { key: "protein", unit: "g", labelKey: "results.protein" },
] as const;

const TYPE_VARIANTS = Object.keys(typography) as TypeVariant[];
const NUMERIC_SAMPLE = new Set<TypeVariant>(["headline", "headlineEstimate", "gaugeValue", "numeric"]);

const useStyles = makeStyles((t) => ({
  top: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: t.spacing.lg, paddingBottom: 14 },
  brand: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 0 },
  mark: { borderRadius: 11 },
  section: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  sub: { marginTop: t.spacing.md, marginBottom: t.spacing.sm, marginHorizontal: 2 },
  stack: { gap: 10 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 10, alignItems: "center" },
  pair: { flexDirection: "row", gap: 10 },
  typeRow: { gap: 2, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: t.colors.border },
  tubes: { flexDirection: "row", gap: 6 },
  room: { paddingHorizontal: t.spacing.md },
  tile: { flex: 1, minHeight: 118, gap: 10 },
  tileIcon: {
    width: 44,
    height: 44,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  dockBox: { overflow: "hidden", borderRadius: t.radii.card, backgroundColor: t.colors.canvas },
  icons: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.md },
  headerBox: { borderRadius: t.radii.card, borderWidth: 1, borderColor: t.colors.border, paddingBottom: t.spacing.sm },
}));

export default function KitGalleryScreen({ navigation }: ScreenProps<"KitGallery">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [pressed, setPressed] = useState<string | null>(null);
  const [portion, setPortion] = useState<"p1" | "p2" | "p3" | "grams">("p2");
  const [katori, setKatori] = useState<"115" | "155" | "200" | "360" | null>(null);
  const [chip, setChip] = useState(true);
  const [reminderOn, setReminderOn] = useState(true);

  const note = (what: string) => () => setPressed(what);
  const usualFits = fitsUsualDay({ usual: USUAL, portion: NOTHING });
  const unsetFits = fitsUsualDay({ usual: UNSET, portion: NOTHING });
  const roomFits = fitsUsualDay({ usual: USUAL, portion: PORTION });
  const verdict = servingVerdict({ potassium_mg: 157, phosphorus_mg: 126, sodium_mg: 238 });
  const unknownVerdict = servingVerdict({ potassium_mg: 40, phosphorus_mg: null, sodium_mg: 230 });
  const dockHeight = 150 + insets.bottom;

  const header = (
    <View>
      {navigation.canGoBack() ? (
        <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.sm }}>
          <BackButton onPress={() => navigation.goBack()} />
        </View>
      ) : null}
      <View style={styles.top}>
        <View style={styles.brand}>
          <BrandMark size={40} style={styles.mark} />
          <AppText variant="wordmark" numberOfLines={1} style={{ flexShrink: 1 }}>
            {t("kitGallery.title")}
          </AppText>
        </View>
        <LanguageToggle />
        <ThemeToggle />
      </View>
    </View>
  );

  return (
    <Screen header={header} testID="kit-gallery">
      <AppText variant="bodySmall" color="inkMuted">
        {t("kitGallery.subtitle")}
      </AppText>
      <AppText variant="caption" color="inkSecondary" style={{ marginTop: 4 }}>
        {t("kitGallery.reviewNote")}
      </AppText>
      <AppText variant="label" color="accentInk" style={{ marginTop: 8 }} testID="last-pressed">
        {pressed ? t("kitGallery.labels.lastPressed", { what: pressed }) : t("kitGallery.labels.nothingPressed")}
      </AppText>

      {/* ---------------------------------------------------------------- type */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.type")}
      </AppText>
      <Card>
        {TYPE_VARIANTS.map((variant) => (
          <View key={variant} style={styles.typeRow}>
            <AppText variant="tiny" color="inkMuted" latin>
              {variant}
            </AppText>
            <AppText variant={variant} numberOfLines={2}>
              {NUMERIC_SAMPLE.has(variant) ? "1,577" : t("kitGallery.sample.sentence")}
            </AppText>
          </View>
        ))}
      </Card>

      {/* ---------------------------------------------------------------- buttons */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.buttons")}
      </AppText>
      <View style={styles.stack}>
        <Button
          label={t("kitGallery.sample.save")}
          symbol="save"
          haptic
          onPress={note(t("kitGallery.labels.primary"))}
        />
        <Button
          label={t("kitGallery.sample.notThis")}
          variant="secondary"
          onPress={note(t("kitGallery.labels.secondary"))}
        />
        <View style={styles.row}>
          <Button
            label={t("kitGallery.sample.edit")}
            variant="secondary"
            size="sm"
            onPress={note(t("kitGallery.labels.small"))}
          />
          <Button
            label={t("kitGallery.labels.ghost")}
            variant="ghost"
            size="sm"
            onPress={note(t("kitGallery.labels.ghost"))}
          />
          <Button label={t("common.delete")} variant="danger" size="sm" onPress={note(t("kitGallery.labels.danger"))} />
        </View>
        <View style={styles.row}>
          <Button label={t("kitGallery.labels.loading")} loading size="sm" />
          <Button label={t("kitGallery.labels.disabled")} disabled size="sm" />
          <IconButton
            symbol="search"
            variant="surface"
            accessibilityLabel={t("kitGallery.sample.type")}
            onPress={note(t("kitGallery.sample.type"))}
          />
          <IconButton symbol="close" accessibilityLabel={t("common.close")} onPress={note(t("common.close"))} />
        </View>
      </View>

      {/* ---------------------------------------------------------------- chips and segments */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.chips")}
      </AppText>
      <View style={styles.row}>
        <Chip label={t("kitGallery.sample.chipLowSodium")} selected={chip} onPress={() => setChip((v) => !v)} />
        <Chip label={t("kitGallery.sample.chipRice")} symbol="bowl" onPress={note(t("kitGallery.sample.chipRice"))} />
        <Chip label={t("kitGallery.sample.chipDal")} size="sm" onPress={note(t("kitGallery.sample.chipDal"))} />
        <Chip label={t("kitGallery.labels.disabled")} disabled />
      </View>
      <AppText variant="label" color="inkSecondary" style={styles.sub}>
        {t("kitGallery.sample.portion")}
      </AppText>
      <Segmented
        accessibilityLabel={t("kitGallery.sample.portion")}
        value={portion}
        onChange={setPortion}
        options={[
          { value: "p1", label: t("kitGallery.sample.p1") },
          { value: "p2", label: t("kitGallery.sample.p2") },
          { value: "p3", label: t("kitGallery.sample.p3") },
          { value: "grams", label: t("kitGallery.sample.grams") },
        ]}
        testID="portion"
      />
      <AppText variant="label" color="inkSecondary" style={styles.sub}>
        {t("kitGallery.sample.katori")}
      </AppText>
      <Segmented
        tall
        accessibilityLabel={t("kitGallery.sample.katori")}
        value={katori}
        onChange={setKatori}
        options={(["115", "155", "200", "360"] as const).map((v) => ({
          value: v,
          label: v,
          sublabel: t("kitGallery.sample.ml"),
        }))}
      />

      {/* ---------------------------------------------------------------- cards */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.cards")}
      </AppText>
      <View style={styles.stack}>
        <Card>
          <AppText variant="tileTitle">{t("kitGallery.labels.raised")}</AppText>
        </Card>
        <View style={styles.pair}>
          <Card
            variant="sunk"
            style={styles.tile}
            onPress={note(t("kitGallery.sample.tileTitle"))}
            accessibilityLabel={t("kitGallery.sample.tileTitle")}
          >
            <View style={styles.tileIcon}>
              <Icon name="bowl" color={theme.colors.accentInk} />
            </View>
            <AppText variant="tileTitle">{t("kitGallery.sample.tileTitle")}</AppText>
          </Card>
          <Card variant="sunk" style={styles.tile}>
            <View style={styles.tileIcon}>
              <Icon name="bell" color={theme.colors.accentInk} />
            </View>
            <AppText variant="tileTitle">{t("reminders.title")}</AppText>
            <AppText variant="caption" color="inkMuted">
              {t("kitGallery.sample.tileSub")}
            </AppText>
          </Card>
        </View>
        <Card variant="dashed">
          <AppText variant="tileTitle">{t("kitGallery.labels.dashed")}</AppText>
        </Card>
        <Card tone="warning">
          <AppText variant="tileTitle" colorValue={theme.colors.warningInk}>
            {t("kitGallery.labels.toned")}
          </AppText>
        </Card>
      </View>

      {/* ---------------------------------------------------------------- notices */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.notices")}
      </AppText>
      <View style={styles.stack}>
        <Notice tone="info" message={t("kitGallery.sample.info")} />
        <Notice tone="neutral" symbol="offline" message={t("common.offlineHint")} />
        <Notice tone="warning" message={t("common.offlineAction")} />
        <Notice tone="warning" title={t("kitGallery.sample.flagT")} message={t("kitGallery.sample.flagS")} />
        <Notice
          tone="danger"
          message={t("kitGallery.sample.saveFailed")}
          actions={[{ label: t("common.retry"), onPress: note(t("common.retry")) }]}
        />
        <Notice tone="success" message={t("kitGallery.sample.saved")} />
      </View>

      {/* ---------------------------------------------------------------- states */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.states")}
      </AppText>
      <View style={styles.stack}>
        <AppText variant="label" color="inkSecondary">
          {t("kitGallery.labels.skeletonGauges")}
        </AppText>
        <LoadingState skeleton="gauges" />
        <AppText variant="label" color="inkSecondary">
          {t("kitGallery.labels.skeletonRows")}
        </AppText>
        <LoadingState skeleton="rows" />
        <AppText variant="label" color="inkSecondary">
          {t("kitGallery.labels.skeletonLines")}
        </AppText>
        <LoadingState skeleton="lines" />
        <AppText variant="label" color="inkSecondary">
          {t("kitGallery.labels.spinner")}
        </AppText>
        <LoadingState inline />
        <Card padding="none">
          <EmptyState inline symbol="bowl" title={t("kitGallery.sample.empty")} />
        </Card>
        <Card padding="none">
          <ErrorState inline message={t("kitGallery.sample.error")} onRetry={note(t("common.retry"))} />
        </Card>
        <Card padding="none">
          <ErrorState
            message={t("kitGallery.sample.error")}
            onRetry={note(t("common.retry"))}
            onBack={note(t("common.back"))}
          />
        </Card>
      </View>

      {/* ---------------------------------------------------------------- source, verdict, nutrients */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.source")}
      </AppText>
      <AppText variant="dishName">{t("kitGallery.sample.dish")}</AppText>
      <AppText variant="tileTitle" color="inkSecondary" style={{ marginTop: 6 }}>
        {t("kitGallery.sample.portionLine")}
      </AppText>
      <SourceLine kind="verified" text={t("kitGallery.sample.verifiedRecipe")} />
      <SourceLine kind="estimate" note={t("kitGallery.sample.estNote")} />
      <SourceLine kind="label" text={t("kitGallery.sample.labelSource")} />

      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.verdict")}
      </AppText>
      <View style={styles.stack}>
        <VerdictBlock band={verdict.overall} drivers={verdict.drivers} text={t("kitGallery.sample.verdictText")} />
        <VerdictBlock
          band="medium"
          text={t("kitGallery.sample.verdictText")}
          basis={t("kitGallery.sample.basis")}
          basisKind="estimate"
        />
        <VerdictBlock
          band="low"
          drivers={["potassium", "phosphorus", "sodium"]}
          basis={t("kitGallery.sample.basisVerified")}
          basisKind="verified"
        />
        <VerdictBlock band="high" drivers={["sodium"]} />
        <VerdictBlock band="low" drivers={["potassium"]} dayOver={["protein"]} />
        <VerdictBlock
          band={unknownVerdict.overall}
          drivers={unknownVerdict.drivers}
          text={t("kitGallery.sample.verdictUnknown")}
        />
      </View>

      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.nutrients")}
      </AppText>
      <View style={styles.stack}>
        <View style={styles.pair}>
          <NutrientCard label={t("results.potassium")} value={157} unit="mg" band="medium" testID="nt-k" />
          <NutrientCard label={t("results.protein")} value={6.4} unit="g" />
        </View>
        <View style={styles.pair}>
          <NutrientCard label={t("results.sodium")} value={160} unit="mg" band="medium" estimate />
          <NutrientCard label={t("results.potassium")} value={40} unit="mg" band="low" />
        </View>
        <View style={styles.pair}>
          <NutrientCard label={t("results.sodium")} value={720} unit="mg" band="high" />
          <NutrientCard
            label={t("results.phosphorus")}
            value={null}
            unit="mg"
            band="unknown"
            unavailableReason={t("kitGallery.sample.whyP")}
          />
        </View>
      </View>

      {/* ---------------------------------------------------------------- gauges */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.gauges")}
      </AppText>
      <View style={styles.stack}>
        <AppText variant="label" color="inkSecondary">
          {t("kitGallery.labels.usualCard")}
        </AppText>
        <Card style={styles.room}>
          <View style={styles.tubes}>
            {GAUGES.map((g) => (
              <Gauge key={g.key} variant="usual" label={t(g.labelKey)} unit={g.unit} fit={usualFits[g.key]} />
            ))}
          </View>
        </Card>
        <AppText variant="label" color="inkSecondary">
          {t("kitGallery.labels.usualUnset")}
        </AppText>
        <Card style={styles.room}>
          <View style={styles.tubes}>
            {GAUGES.map((g) => (
              <Gauge key={g.key} variant="usual" label={t(g.labelKey)} unit={g.unit} fit={unsetFits[g.key]} />
            ))}
          </View>
        </Card>
        <AppText variant="label" color="inkSecondary">
          {t("kitGallery.labels.room")}
        </AppText>
        <Card style={styles.room}>
          <GaugeLegend />
          <View style={styles.tubes}>
            {GAUGES.map((g) => (
              <Gauge key={g.key} label={t(g.labelKey)} unit={g.unit} fit={roomFits[g.key]} testID={`gauge-${g.key}`} />
            ))}
          </View>
        </Card>
        <AppText variant="label" color="inkSecondary">
          {t("kitGallery.labels.roomEstimate")}
        </AppText>
        <Card style={styles.room}>
          <GaugeLegend estimate />
          <View style={styles.tubes}>
            {GAUGES.map((g) => (
              <Gauge key={g.key} estimate label={t(g.labelKey)} unit={g.unit} fit={roomFits[g.key]} />
            ))}
          </View>
        </Card>
      </View>

      {/* ---------------------------------------------------------------- person, controls, header */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.person")}
      </AppText>
      <View style={styles.row}>
        <PersonChip name={t("kitGallery.sample.person")} onPress={note(t("kitGallery.sample.person"))} />
      </View>

      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.controls")}
      </AppText>
      <View style={styles.stack}>
        <View style={[styles.row, { justifyContent: "space-between" }]}>
          <AppText variant="tileTitle">
            {t("kitGallery.labels.switchState", {
              state: reminderOn ? t("kitGallery.labels.on") : t("kitGallery.labels.off"),
            })}
          </AppText>
          <Toggle
            value={reminderOn}
            onValueChange={setReminderOn}
            accessibilityLabel={t("kitGallery.sample.reminder")}
          />
        </View>
        <AppText variant="label" color="inkSecondary">
          {t("kit.theme.label")}
        </AppText>
        <ThemeModePicker />
        <AppText variant="label" color="inkSecondary">
          {t("kit.language.label")}
        </AppText>
        <LanguageToggle size="full" />
      </View>

      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.header")}
      </AppText>
      <View style={styles.headerBox}>
        <ScreenHeader
          title={t("reminders.title")}
          subtitle={t("kitGallery.sample.screenSub")}
          onBack={note(t("common.back"))}
          action={<PersonChip name={t("kitGallery.sample.person")} onPress={note(t("kitGallery.sample.person"))} />}
        />
      </View>

      {/* ---------------------------------------------------------------- dock */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.dock")}
      </AppText>
      <View style={[styles.dockBox, { height: dockHeight }]}>
        <Dock
          accessibilityLabel={t("kitGallery.sample.checkFood")}
          onShutter={note(t("kitGallery.sample.photo"))}
          shutterLabel={t("kitGallery.sample.photo")}
          left={{ label: t("kitGallery.sample.type"), symbol: "type", onPress: note(t("kitGallery.sample.type")) }}
          right={{
            label: t("kitGallery.sample.barcode"),
            symbol: "barcode",
            onPress: note(t("kitGallery.sample.barcode")),
          }}
        />
      </View>
      <AppText variant="label" color="inkSecondary" style={styles.sub}>
        {t("kitGallery.labels.offlineDock")}
      </AppText>
      <View style={[styles.dockBox, { height: dockHeight + 90 }]}>
        <Dock
          testID="dock-offline"
          accessibilityLabel={t("kitGallery.sample.checkFood")}
          note={t("kitGallery.sample.dockNote")}
          onShutter={note(t("kitGallery.sample.photo"))}
          shutterLabel={t("kitGallery.sample.photo")}
          shutterDisabled
          left={{
            label: t("kitGallery.sample.type"),
            symbol: "type",
            onPress: note(t("kitGallery.sample.type")),
            disabled: true,
          }}
          right={{
            label: t("kitGallery.sample.barcode"),
            symbol: "barcode",
            onPress: note(t("kitGallery.sample.barcode")),
          }}
        />
      </View>

      {/* ---------------------------------------------------------------- icons */}
      <AppText variant="section" style={styles.section}>
        {t("kitGallery.sections.icons")}
      </AppText>
      <Card>
        <View style={styles.icons}>
          {ICON_NAMES.map((name) => (
            <Icon key={name} name={name} color={theme.colors.ink} />
          ))}
        </View>
      </Card>
    </Screen>
  );
}
