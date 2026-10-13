import React, { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import peopleService, { type Person } from "../services/peopleService";
import foodTableService, { type SourceAttribution } from "../services/foodTableService";
import { CKD_DAILY_LIMITS, DAILY_LIMIT_UNITS, type DailyLimitKey, type DailyLimits } from "../constants/ckdLimits";
import { logger } from "../utils/logger";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import PersonRow from "../components/PersonRow";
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

interface PeopleData {
  people: Person[];
  active: Person | null;
  limits: DailyLimits | null;
}

type PeoplePhase = { kind: "loading" } | { kind: "error" } | { kind: "ready"; data: PeopleData };
type SourcesPhase =
  { kind: "loading" } | { kind: "error" } | { kind: "ready"; sources: SourceAttribution[]; version: string };

const LICENCE_KEY: Record<string, string> = {
  "CC0-1.0": "settings.sources.licence.cc0",
  unstated: "settings.sources.licence.unstated",
  private: "settings.sources.licence.private",
};
const DESCRIBED_SOURCES = new Set(["fndds", "indb", "household"]);

async function fetchPeopleData(): Promise<PeopleData> {
  const [people, active] = await Promise.all([peopleService.listPeople(), peopleService.getActivePerson()]);
  const limits = active ? await peopleService.getLimits(active.id) : null;
  return { people, active, limits };
}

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
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: t.spacing.xs },
  notice: { marginTop: t.spacing.md },
  info: { paddingVertical: 13, paddingHorizontal: 14, gap: 2 },
  infoDivided: { borderTopWidth: 1, borderTopColor: t.colors.border },
  rowCard: { flexDirection: "row", alignItems: "center", gap: t.spacing.md, minHeight: 68 },
  rowText: { flex: 1, minWidth: 0 },
  caption: { marginTop: t.spacing.sm, marginHorizontal: 2 },
  disclaimer: { marginTop: t.spacing.md },
}));

/**
 * Settings (people.html "Settings"): language, theme, people, the active person's daily limits,
 * their usual day, where the numbers come from, and about. All local; works offline.
 */
export default function SettingsScreen({ navigation }: ScreenProps<"Settings">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const [people, setPeople] = useState<PeoplePhase>({ kind: "loading" });
  const [sources, setSources] = useState<SourcesPhase>({ kind: "loading" });
  const [sourcesAttempt, setSourcesAttempt] = useState(0);
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [errors, setErrors] = useState<Partial<Record<DailyLimitKey, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const showPeople = (data: PeopleData) => {
    setPeople({ kind: "ready", data });
    setDrafts(data.limits ? toDrafts(data.limits) : null);
    setErrors({});
    setSaved(false);
    setSaveFailed(false);
  };

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchPeopleData().then(
        (data) => {
          if (cancelled) return;
          setPeople({ kind: "ready", data });
          setDrafts(data.limits ? toDrafts(data.limits) : null);
          setErrors({});
          setSaved(false);
          setSaveFailed(false);
        },
        (error: unknown) => {
          logger.error("Failed to load people for settings:", error);
          if (!cancelled) setPeople({ kind: "error" });
        }
      );
      return () => {
        cancelled = true;
      };
    }, [])
  );

  const retryPeople = async () => {
    setPeople({ kind: "loading" });
    try {
      showPeople(await fetchPeopleData());
    } catch (error) {
      logger.error("Failed to load people for settings:", error);
      setPeople({ kind: "error" });
    }
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([foodTableService.attribution(), foodTableService.dataVersion()]).then(
      ([list, version]) => {
        if (!cancelled) setSources({ kind: "ready", sources: list, version });
      },
      (error: unknown) => {
        logger.error("Failed to read the food table sources:", error);
        if (!cancelled) setSources({ kind: "error" });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [sourcesAttempt]);

  const openSwitcher = () => navigation.navigate("PersonSwitcher");

  const editLimit = (key: DailyLimitKey, value: string) => {
    setDrafts((d) => (d ? { ...d, [key]: value } : d));
    setErrors((e) => ({ ...e, [key]: false }));
    setSaved(false);
    setSaveFailed(false);
  };

  const restoreDefaults = () => {
    setDrafts(toDrafts({ ...CKD_DAILY_LIMITS }));
    setErrors({});
    setSaved(false);
    setSaveFailed(false);
  };

  const saveLimits = async (person: Person) => {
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
      const stored = await peopleService.setLimits(person.id, next);
      setDrafts(toDrafts(stored));
      setPeople((p) => (p.kind === "ready" ? { kind: "ready", data: { ...p.data, limits: stored } } : p));
      setSaved(true);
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

  // ---- People, daily limits, usual day (all from user.db) ----
  let peopleBlock: React.ReactNode;
  if (people.kind === "loading") {
    peopleBlock = (
      <>
        {sectionTitle(t("settings.people"))}
        <LoadingState skeleton="rows" rows={2} title={t("settings.loadingPeople")} />
      </>
    );
  } else if (people.kind === "error") {
    peopleBlock = (
      <>
        {sectionTitle(t("settings.people"))}
        <Card>
          <ErrorState inline message={t("settings.peopleError")} onRetry={() => void retryPeople()} />
        </Card>
      </>
    );
  } else {
    const { people: list, active } = people.data;
    peopleBlock = (
      <>
        {sectionTitle(t("settings.people"))}
        <Card padding="none" testID="settings-people">
          {list.map((person, index) => (
            <PersonRow
              key={person.id}
              title={person.name}
              subtitle={person.id === active?.id ? t("people.active") : undefined}
              trailing="next"
              divided={index > 0}
              onPress={openSwitcher}
              testID={`settings-person-${person.id}`}
            />
          ))}
          <PersonRow
            kind="add"
            title={t("people.add")}
            divided={list.length > 0}
            onPress={openSwitcher}
            testID="settings-add-person"
          />
        </Card>

        {sectionTitle(active ? t("settings.limits.title", { name: active.name }) : t("settings.limits.titleNone"))}
        <View style={styles.roNote}>
          <Icon name="lock" size={18} color={theme.colors.inkMuted} />
          <AppText variant="label" color="inkSecondary" style={styles.roNoteText}>
            {t("settings.limits.note")}
          </AppText>
        </View>
        {active && drafts ? (
          <Card style={styles.limits} testID="settings-limits">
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
            <View style={styles.actions}>
              <Button
                label={saved ? t("settings.limits.saved") : t("settings.limits.save")}
                symbol={saved ? "check" : "save"}
                onPress={() => void saveLimits(active)}
                loading={saving}
                haptic
                testID="limits-save"
              />
              <Button
                label={t("settings.limits.defaults")}
                variant="secondary"
                onPress={restoreDefaults}
                disabled={saving}
                testID="limits-defaults"
              />
            </View>
            {saveFailed ? <Notice tone="danger" message={t("settings.limits.saveFailed")} /> : null}
          </Card>
        ) : (
          <Card>
            <AppText variant="body" color="inkSecondary">
              {t("settings.limits.noPerson")}
            </AppText>
          </Card>
        )}

        {sectionTitle(t("settings.usualDay.title"))}
        <Card
          onPress={() => navigation.navigate("UsualDay")}
          accessibilityLabel={
            active ? t("settings.usualDay.open", { name: active.name }) : t("settings.usualDay.openNone")
          }
          testID="settings-usual-day"
        >
          <View style={styles.rowCard}>
            <View style={styles.rowText}>
              <AppText variant="tileTitle">
                {active ? t("settings.usualDay.open", { name: active.name }) : t("settings.usualDay.openNone")}
              </AppText>
              <AppText variant="bodySmall" color="inkMuted">
                {t("settings.usualDay.sub")}
              </AppText>
            </View>
            <Icon name="next" size={20} color={theme.colors.inkMuted} />
          </View>
        </Card>
      </>
    );
  }

  // ---- Data sources (from the bundled food table) ----
  let sourcesBlock: React.ReactNode;
  if (sources.kind === "loading") {
    sourcesBlock = <LoadingState skeleton="lines" title={t("settings.sources.loading")} />;
  } else if (sources.kind === "error") {
    sourcesBlock = (
      <Card>
        <ErrorState
          inline
          message={t("settings.sources.error")}
          onRetry={() => {
            setSources({ kind: "loading" });
            setSourcesAttempt((n) => n + 1);
          }}
        />
      </Card>
    );
  } else {
    sourcesBlock = (
      <>
        <Card padding="none" testID="settings-sources">
          {sources.sources.map((s, index) => {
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
          <View style={[styles.info, sources.sources.length > 0 && styles.infoDivided]} accessible>
            <AppText variant="tileTitle">{t("settings.sources.off.name")}</AppText>
            <AppText variant="caption" color="inkMuted">
              {t("settings.sources.off.desc")}
            </AppText>
          </View>
        </Card>
        <AppText variant="caption" color="inkMuted" style={styles.caption} testID="settings-data-version">
          {t("settings.sources.version", { version: sources.version })}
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

      {peopleBlock}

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
