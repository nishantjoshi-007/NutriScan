import React, { useCallback, useState } from "react";
import { View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import peopleService from "../services/peopleService";
import foodTableService, { type SourceAttribution } from "../services/foodTableService";
import { CKD_DAILY_LIMITS, DAILY_LIMIT_UNITS, type DailyLimitKey, type DailyLimits } from "../constants/ckdLimits";
import { useLoad } from "../hooks/useLoad";
import { logger } from "../utils/logger";
import { formatNumber } from "../components/ui/format";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import MedicalDisclaimer from "../components/MedicalDisclaimer";
import {
  AppText,
  Button,
  Card,
  ErrorState,
  Icon,
  Input,
  LanguageToggle,
  LoadingState,
  Notice,
  Screen,
  ScreenHeader,
  ThemeModePicker,
} from "../components/ui";
import appConfig from "../../app.json";

/** Order of the limit fields: the three headline minerals first (CLAUDE.md), then protein and energy. */
export const LIMIT_ORDER: readonly DailyLimitKey[] = ["potassium", "phosphorus", "sodium", "protein", "calories"];
/** A limit is a whole amount the nephrologist gave; never below 1 (and never 0, which would hide every verdict). */
export const MIN_LIMIT = 1;
export const MAX_LIMIT = 100000;

type Drafts = Record<DailyLimitKey, string>;

type LimitsPhase = { kind: "loading" } | { kind: "error" } | { kind: "ready"; limits: DailyLimits };

async function fetchSources(): Promise<{ sources: SourceAttribution[]; version: string }> {
  const [sources, version] = await Promise.all([foodTableService.attribution(), foodTableService.dataVersion()]);
  return { sources, version };
}

const LICENCE_KEY: Record<string, string> = {
  "CC0-1.0": "settings.sources.licence.cc0",
  unstated: "settings.sources.licence.unstated",
  private: "settings.sources.licence.private",
};
const DESCRIBED_SOURCES = new Set(["fndds", "indb", "household"]);

function toDrafts(limits: DailyLimits): Drafts {
  const out = {} as Drafts;
  for (const key of LIMIT_ORDER) out[key] = String(limits[key]);
  return out;
}

/** A typed limit, or null when it is not a number from MIN_LIMIT to MAX_LIMIT. */
export function parseLimit(text: string): number | null {
  const value = Number(text.trim().replace(",", "."));
  if (!text.trim() || !Number.isFinite(value) || value < MIN_LIMIT || value > MAX_LIMIT) return null;
  return value;
}

const useStyles = makeStyles((t) => ({
  block: { marginTop: 18, gap: t.spacing.sm },
  section: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  roNote: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, marginTop: -2, marginBottom: 12 },
  roNoteText: { flex: 1 },
  limits: { gap: t.spacing.md },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: t.spacing.md },
  summaryText: { flex: 1, minWidth: 0 },
  actions: { flexDirection: "row", gap: t.spacing.sm, marginTop: t.spacing.xs },
  actionSave: { flex: 1 },
  actionDefaults: { flex: 1 },
  editor: { marginTop: t.spacing.sm },
  notice: { marginTop: t.spacing.md },
  info: { paddingVertical: 13, paddingHorizontal: 14, gap: 2 },
  infoDivided: { borderTopWidth: 1, borderTopColor: t.colors.border },
  rowCard: { flexDirection: "row", alignItems: "center", gap: t.spacing.md, minHeight: 68 },
  rowText: { flex: 1, minWidth: 0 },
  caption: { marginTop: t.spacing.sm, marginHorizontal: 2 },
  disclaimer: { marginTop: t.spacing.md },
}));

/**
 * Settings (people.html "Settings", without the people list: one person, D-059): language, theme,
 * the daily limits (edited in place), the usual day, where the numbers come from, and about. All
 * local; works offline.
 */
export default function SettingsScreen({ navigation }: ScreenProps<"Settings">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const [phase, setPhase] = useState<LimitsPhase>({ kind: "loading" });
  const { state: sources, reload: reloadSources } = useLoad(fetchSources, [], {
    failure: "Failed to read the food table sources",
  });
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [errors, setErrors] = useState<Partial<Record<DailyLimitKey, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const showLimits = (limits: DailyLimits) => {
    setPhase({ kind: "ready", limits });
    setDrafts(toDrafts(limits));
    setErrors({});
    setSaveFailed(false);
  };

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      peopleService.getLimits().then(
        (limits) => {
          if (cancelled) return;
          setPhase({ kind: "ready", limits });
          setDrafts(toDrafts(limits));
          setErrors({});
          setSaveFailed(false);
        },
        (error: unknown) => {
          logger.error("Failed to load the daily limits for settings:", error);
          if (!cancelled) setPhase({ kind: "error" });
        }
      );
      return () => {
        cancelled = true;
      };
    }, [])
  );

  const retryLimits = async () => {
    setPhase({ kind: "loading" });
    try {
      showLimits(await peopleService.getLimits());
    } catch (error) {
      logger.error("Failed to load the daily limits for settings:", error);
      setPhase({ kind: "error" });
    }
  };

  const editLimit = (key: DailyLimitKey, value: string) => {
    setDrafts((d) => (d ? { ...d, [key]: value } : d));
    setErrors((e) => ({ ...e, [key]: false }));
    setSaveFailed(false);
  };

  const restoreDefaults = () => {
    setDrafts(toDrafts({ ...CKD_DAILY_LIMITS }));
    setErrors({});
    setSaveFailed(false);
  };

  const toggleEditing = () => {
    if (editing && phase.kind === "ready") {
      // Done without saving: drop the unsaved edits.
      setDrafts(toDrafts(phase.limits));
      setErrors({});
      setSaveFailed(false);
    }
    setEditing((open) => !open);
  };

  const saveLimits = async () => {
    if (!drafts) return;
    const next: Partial<DailyLimits> = {};
    const bad: Partial<Record<DailyLimitKey, boolean>> = {};
    for (const key of LIMIT_ORDER) {
      const value = parseLimit(drafts[key]);
      if (value === null) bad[key] = true;
      else next[key] = value;
    }
    setErrors(bad);
    if (Object.keys(bad).length > 0) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const stored = await peopleService.setLimits(next);
      setDrafts(toDrafts(stored));
      setPhase({ kind: "ready", limits: stored });
      setEditing(false);
    } catch (error) {
      logger.error("Failed to save daily limits:", error);
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const sectionTitle = (text: string) => (
    <AppText variant="section" accessibilityRole="header" style={styles.section}>
      {text}
    </AppText>
  );

  // ---- Daily limits (from user.db) ----
  let limitsBlock: React.ReactNode;
  if (phase.kind === "loading") {
    limitsBlock = <LoadingState skeleton="rows" rows={2} title={t("settings.limits.loading")} />;
  } else if (phase.kind === "error" || !drafts) {
    limitsBlock = (
      <Card>
        <ErrorState inline message={t("settings.limits.loadError")} onRetry={() => void retryLimits()} />
      </Card>
    );
  } else {
    const summary = LIMIT_ORDER.map((key) =>
      t("settings.limits.summaryItem", {
        name: t(`settings.limits.names.${key}`),
        amount: formatNumber(phase.limits[key]),
        unit: t(`common.units.${DAILY_LIMIT_UNITS[key]}`),
      })
    ).join(" · ");
    limitsBlock = (
      <>
        <Card testID="settings-limits-summary">
          <View style={styles.summaryRow}>
            <AppText variant="bodySmall" color="inkSecondary" style={styles.summaryText} testID="limits-summary">
              {summary}
            </AppText>
            <Button
              label={editing ? t("settings.limits.done") : t("settings.limits.change")}
              variant="secondary"
              size="sm"
              selected={editing}
              onPress={toggleEditing}
              testID="limits-toggle"
            />
          </View>
        </Card>
        {editing ? (
          <Card style={[styles.limits, styles.editor]} testID="settings-limits">
            {LIMIT_ORDER.map((key) => {
              const unit = t(`common.units.${DAILY_LIMIT_UNITS[key]}`);
              const name = t(`settings.limits.names.${key}`);
              return (
                <Input
                  key={key}
                  label={name}
                  accessibilityLabel={t("settings.limits.fieldA11y", { name, unit })}
                  value={drafts[key]}
                  onChangeText={(value) => editLimit(key, value)}
                  keyboardType="decimal-pad"
                  maxLength={7}
                  error={errors[key] ? t("settings.limits.invalid", { min: MIN_LIMIT }) : null}
                  right={
                    <AppText variant="unit" color="inkMuted">
                      {unit}
                    </AppText>
                  }
                  testID={`limit-${key}`}
                />
              );
            })}
            <View style={styles.actions} testID="limits-actions">
              <Button
                label={t("settings.limits.save")}
                symbol="save"
                size="sm"
                onPress={() => void saveLimits()}
                loading={saving}
                haptic
                style={styles.actionSave}
                testID="limits-save"
              />
              <Button
                label={t("settings.limits.defaults")}
                variant="secondary"
                size="sm"
                onPress={restoreDefaults}
                disabled={saving}
                style={styles.actionDefaults}
                testID="limits-defaults"
              />
            </View>
            {saveFailed ? <Notice tone="danger" message={t("settings.limits.saveFailed")} /> : null}
          </Card>
        ) : null}
      </>
    );
  }

  // ---- Data sources (from the bundled food table) ----
  let sourcesBlock: React.ReactNode;
  if (sources.status === "loading") {
    sourcesBlock = <LoadingState skeleton="lines" title={t("settings.sources.loading")} />;
  } else if (sources.status === "error") {
    sourcesBlock = (
      <Card>
        <ErrorState inline message={t("settings.sources.error")} onRetry={reloadSources} />
      </Card>
    );
  } else {
    const { sources: list, version } = sources.data;
    sourcesBlock = (
      <>
        <Card padding="none" testID="settings-sources">
          {list.map((s, index) => {
            const licenceKey = LICENCE_KEY[s.licence];
            return (
              <View key={s.source} style={[styles.info, index > 0 && styles.infoDivided]} accessible>
                <AppText variant="tileTitle">{s.name}</AppText>
                {DESCRIBED_SOURCES.has(s.source) ? (
                  <AppText variant="caption" color="inkMuted">
                    {t(`settings.sources.desc.${s.source}`)}
                  </AppText>
                ) : null}
                <AppText variant="caption" color="inkSecondary">
                  {licenceKey ? t(licenceKey) : t("settings.sources.licence.other", { licence: s.licence })}
                </AppText>
                {s.licence === "unstated" ? (
                  <AppText variant="caption" color="inkSecondary">
                    {t("settings.sources.uncurated")}
                  </AppText>
                ) : null}
                <AppText variant="small" color="inkMuted" latin>
                  {s.attribution}
                </AppText>
              </View>
            );
          })}
          <View style={[styles.info, list.length > 0 && styles.infoDivided]} accessible>
            <AppText variant="tileTitle">{t("settings.sources.off.name")}</AppText>
            <AppText variant="caption" color="inkMuted">
              {t("settings.sources.off.desc")}
            </AppText>
          </View>
          <View style={[styles.info, styles.infoDivided]} accessible>
            <AppText variant="tileTitle">{t("settings.sources.fdcBranded.name")}</AppText>
            <AppText variant="caption" color="inkMuted">
              {t("settings.sources.fdcBranded.desc")}
            </AppText>
          </View>
        </Card>
        <AppText variant="caption" color="inkMuted" style={styles.caption} testID="settings-data-version">
          {t("settings.sources.version", { version })}
        </AppText>
      </>
    );
  }

  return (
    <Screen header={<ScreenHeader onBack={() => navigation.goBack()} title={t("settings.title")} />} testID="settings">
      <View style={styles.block}>
        <AppText variant="label" color="inkSecondary">
          {t("settings.language")}
        </AppText>
        <LanguageToggle size="full" testID="settings-language" />
      </View>
      <View style={styles.block}>
        <AppText variant="label" color="inkSecondary">
          {t("settings.theme")}
        </AppText>
        <ThemeModePicker testID="settings-theme" />
      </View>

      {sectionTitle(t("settings.limits.title"))}
      <View style={styles.roNote}>
        <Icon name="lock" size={18} color={theme.colors.inkMuted} />
        <AppText variant="label" color="inkSecondary" style={styles.roNoteText}>
          {t("settings.limits.note")}
        </AppText>
      </View>
      {limitsBlock}

      {sectionTitle(t("settings.usualDay.title"))}
      <Card
        onPress={() => navigation.navigate("UsualDay")}
        accessibilityLabel={t("settings.usualDay.open")}
        testID="settings-usual-day"
      >
        <View style={styles.rowCard}>
          <View style={styles.rowText}>
            <AppText variant="tileTitle">{t("settings.usualDay.open")}</AppText>
            <AppText variant="bodySmall" color="inkMuted">
              {t("settings.usualDay.sub")}
            </AppText>
          </View>
          <Icon name="next" size={20} color={theme.colors.inkMuted} />
        </View>
      </Card>

      {sectionTitle(t("settings.sources.title"))}
      {sourcesBlock}

      {sectionTitle(t("settings.about.title"))}
      <Card padding="none">
        <View style={styles.info} accessible>
          <AppText variant="tileTitle" latin testID="settings-version">
            {t("settings.about.version", { version: appConfig.expo.version })}
          </AppText>
          <AppText variant="caption" color="inkMuted">
            {t("settings.about.body")}
          </AppText>
        </View>
      </Card>
      <MedicalDisclaimer style={styles.disclaimer} />
    </Screen>
  );
}
