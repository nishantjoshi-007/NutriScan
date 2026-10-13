import React, { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Pressable, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import type { ScreenProps } from "../types/navigation";
import type { Reminder } from "../types/reminder";
import reminderService from "../services/reminderService";
import { logger } from "../utils/logger";
import {
  TIME_OF_DAY_ORDER,
  formatClock,
  kindIcon,
  localeTag,
  minutesOfDay,
  scheduleCaption,
  timeOfDay,
  type TimeOfDay,
} from "../utils/reminderDisplay";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FOOTER_SPACE,
  FooterBar,
  Icon,
  Notice,
  Screen,
  ScreenHeader,
  Skeleton,
  Toggle,
} from "../components/ui";
import { usePressFeedback } from "../components/ui/press";

type LoadState = "loading" | "error" | "ready";

interface Group {
  key: TimeOfDay;
  items: Reminder[];
}

/** Morning / afternoon / evening, each sorted by clock time; empty groups are left out. */
function groupByTimeOfDay(reminders: Reminder[]): Group[] {
  const byKey = new Map<TimeOfDay, Reminder[]>(TIME_OF_DAY_ORDER.map((k) => [k, []]));
  for (const reminder of reminders) {
    byKey.get(timeOfDay(new Date(reminder.dateTime)))?.push(reminder);
  }
  return TIME_OF_DAY_ORDER.map((key) => ({
    key,
    items: (byKey.get(key) ?? []).sort(
      (a, b) => minutesOfDay(new Date(a.dateTime)) - minutesOfDay(new Date(b.dateTime))
    ),
  })).filter((g) => g.items.length > 0);
}

const SKELETON_GROUPS: { title: number; rows: [number, number][] }[] = [
  {
    title: 110,
    rows: [
      [70, 42],
      [86, 40],
      [62, 44],
    ],
  },
  {
    title: 130,
    rows: [
      [80, 42],
      [58, 46],
    ],
  },
];

const useStyles = makeStyles((t) => ({
  fill: { flex: 1 },
  // reminders.html `.actions`: the screen colour behind the button, a hairline above it.
  footer: { backgroundColor: t.colors.canvas, paddingTop: t.spacing.md },
  notice: { marginTop: 14 },
  sectionTitle: { marginTop: 26, marginBottom: 10, marginHorizontal: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 2, paddingRight: 10 },
  rowDivider: { borderTopWidth: 1, borderTopColor: t.colors.border },
  rowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.md,
    minHeight: 76,
    paddingVertical: t.spacing.md,
    paddingLeft: 14,
    paddingRight: 6,
  },
  iconWell: {
    width: 44,
    height: 44,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1, minWidth: 0 },
  caption: { marginTop: 3 },
  loadingLabel: { marginTop: 14 },
  skeletonTitle: { marginTop: 26, marginBottom: 10 },
  skeletonText: { flex: 1, gap: t.spacing.sm },
}));

function ReminderRow({
  reminder,
  first,
  onOpen,
  onToggle,
}: {
  reminder: Reminder;
  first: boolean;
  onOpen: (reminder: Reminder) => void;
  onToggle: (reminder: Reminder, enabled: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  const when = new Date(reminder.dateTime);
  const clock = formatClock(when);
  const schedule = scheduleCaption(reminder, t, localeTag(i18n.resolvedLanguage ?? i18n.language));
  const on = reminder.enabled;
  // The word "Off" sits in the caption, so the state never rests on the switch colour alone.
  const spoken = [reminder.title, clock, schedule, on ? null : t("reminders.off")].filter(Boolean).join(", ");
  return (
    <View style={[styles.row, !first && styles.rowDivider]}>
      <Pressable
        onPress={() => onOpen(reminder)}
        accessibilityRole="button"
        accessibilityLabel={spoken}
        accessibilityHint={t("reminders.editHint")}
        testID={`reminder-row-${reminder.id}`}
        style={({ pressed }) => [styles.rowMain, press(pressed)]}
      >
        <View style={styles.iconWell}>
          <Icon
            name={kindIcon(reminder.category)}
            size={22}
            color={on ? theme.colors.accentInk : theme.colors.inkMuted}
          />
        </View>
        <View style={styles.rowText}>
          <AppText variant="tileTitle" color={on ? "ink" : "inkMuted"}>
            {reminder.title}
          </AppText>
          <AppText variant="bodySmall" color="inkMuted" style={styles.caption}>
            <AppText variant="label" color={on ? "inkSecondary" : "inkMuted"} latin>
              {clock}
            </AppText>
            {` · ${schedule}`}
            {on ? "" : ` · ${t("reminders.off")}`}
          </AppText>
        </View>
      </Pressable>
      <Toggle
        value={on}
        onValueChange={(next) => onToggle(reminder, next)}
        accessibilityLabel={reminder.title}
        testID={`reminder-toggle-${reminder.id}`}
      />
    </View>
  );
}

/** reminders.html "Loading": the header, a status line and two skeleton groups of rows. */
function RemindersSkeleton() {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View testID="reminders-loading">
      <AppText variant="bodySmall" color="inkMuted" accessibilityRole="progressbar" style={styles.loadingLabel}>
        {t("reminders.loading")}
      </AppText>
      {SKELETON_GROUPS.map((group, g) => (
        <View key={g} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Skeleton width={group.title} height={24} radius={10} style={styles.skeletonTitle} />
          <Card padding="none">
            {group.rows.map(([title, caption], i) => (
              <View key={i} style={[styles.row, i > 0 && styles.rowDivider]}>
                <View style={styles.rowMain}>
                  <Skeleton inCard width={44} height={44} />
                  <View style={styles.skeletonText}>
                    <Skeleton inCard width={`${title}%`} height={18} radius={10} />
                    <Skeleton inCard width={`${caption}%`} height={14} radius={10} />
                  </View>
                </View>
              </View>
            ))}
          </Card>
        </View>
      ))}
    </View>
  );
}

/**
 * Reminders (reminders.html): grouped by time of day, a switch per reminder, tap a row to edit in the
 * AddReminder sheet. Works offline. A notice explains when notifications are off for the app.
 */
const RemindersScreen = ({ navigation }: ScreenProps<"Reminders">) => {
  const { t } = useTranslation();
  const styles = useStyles();
  const [state, setState] = useState<LoadState>("loading");
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [notificationsOff, setNotificationsOff] = useState(false);
  const [toggleFailed, setToggleFailed] = useState(false);

  const goBack = () => navigation.goBack();
  const openAdd = () => navigation.navigate("AddReminder");
  const openEdit = (reminder: Reminder) => navigation.navigate("AddReminder", { reminderId: reminder.id });

  /** Permission is read without prompting; the sheet asks when a reminder is saved. */
  const checkPermission = useCallback(async (): Promise<boolean | null> => {
    try {
      const { granted } = await reminderService.getPermissionStatus();
      return granted;
    } catch (error) {
      logger.warn("Could not read notification permission:", error);
      return null;
    }
  }, []);

  /** Reads permission and reminders; `isCancelled` drops the result after the screen loses focus. */
  const load = useCallback(
    async (isCancelled: () => boolean = () => false) => {
      try {
        const granted = await checkPermission();
        if (granted) {
          // Reminders saved while notifications were off start ringing once they are allowed.
          await reminderService.scheduleMissingNotifications().catch((error: unknown) => {
            logger.warn("Could not schedule waiting reminders:", error);
          });
        }
        const data = await reminderService.getAllReminders();
        if (isCancelled()) return;
        setReminders(data);
        setNotificationsOff(granted === false);
        setState("ready");
      } catch (error) {
        logger.error("Failed to load reminders:", error);
        if (!isCancelled()) setState("error");
      }
    },
    [checkPermission]
  );

  // Every focus re-reads, so the list shows what the sheet just saved or deleted.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void load(() => cancelled);
      return () => {
        cancelled = true;
      };
    }, [load])
  );

  // Coming back from Settings: re-read the permission so the notice goes away by itself.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next !== "active") return;
      void (async () => {
        const granted = await checkPermission();
        if (granted === null) return;
        setNotificationsOff(!granted);
        if (granted) {
          try {
            if ((await reminderService.scheduleMissingNotifications()) > 0) {
              setReminders(await reminderService.getAllReminders());
            }
          } catch (error) {
            logger.warn("Could not schedule waiting reminders:", error);
          }
        }
      })();
    });
    return () => sub.remove();
  }, [checkPermission]);

  const retry = () => {
    setState("loading");
    void load();
  };

  /** Optimistic: flip now, write, and put it back with a notice if the write fails. */
  const toggle = async (reminder: Reminder, enabled: boolean) => {
    setToggleFailed(false);
    setReminders((list) => list.map((r) => (r.id === reminder.id ? { ...r, enabled } : r)));
    try {
      const saved = await reminderService.updateReminder(reminder.id, { enabled });
      if (!saved) throw new Error("Reminder not found");
      setReminders((list) => list.map((r) => (r.id === saved.id ? saved : r)));
    } catch (error) {
      logger.error("Failed to toggle reminder:", error);
      setReminders((list) => list.map((r) => (r.id === reminder.id ? { ...r, enabled: reminder.enabled } : r)));
      setToggleFailed(true);
    }
  };

  const header = <ScreenHeader title={t("reminders.title")} subtitle={t("reminders.subtitle")} onBack={goBack} />;

  if (state === "loading") {
    return (
      <Screen header={header} testID="reminders-screen">
        <RemindersSkeleton />
      </Screen>
    );
  }

  if (state === "error") {
    return (
      <Screen header={header} scroll={false} testID="reminders-screen">
        <ErrorState message={t("reminders.loadError")} onRetry={retry} onBack={goBack} testID="reminders-error" />
      </Screen>
    );
  }

  const groups = groupByTimeOfDay(reminders);
  const empty = groups.length === 0;

  return (
    <View style={styles.fill}>
      <Screen header={header} bottomSpace={empty ? 0 : FOOTER_SPACE} testID="reminders-screen">
        {notificationsOff && !empty ? (
          <Notice
            tone="warning"
            message={t("reminders.permissionOff")}
            actions={[{ label: t("common.openSettings"), onPress: () => void Linking.openSettings() }]}
            style={styles.notice}
            testID="reminders-permission"
          />
        ) : null}
        {toggleFailed ? (
          <Notice
            tone="danger"
            message={t("reminders.toggleFailed")}
            style={styles.notice}
            testID="reminders-toggle-failed"
          />
        ) : null}

        {empty ? (
          <EmptyState
            symbol="bell"
            title={t("reminders.emptyTitle")}
            subtitle={t("reminders.emptyBody")}
            action={{ label: t("reminders.add"), onPress: openAdd, symbol: "plus" }}
            testID="reminders-empty"
          />
        ) : (
          groups.map((group) => (
            <View key={group.key} testID={`reminders-group-${group.key}`}>
              <AppText variant="section" accessibilityRole="header" style={styles.sectionTitle}>
                {t(`reminders.timeOfDay.${group.key}`)}
              </AppText>
              <Card padding="none">
                {group.items.map((reminder, i) => (
                  <ReminderRow
                    key={reminder.id}
                    reminder={reminder}
                    first={i === 0}
                    onOpen={openEdit}
                    onToggle={(r, next) => void toggle(r, next)}
                  />
                ))}
              </Card>
            </View>
          ))
        )}
      </Screen>
      {empty ? null : (
        <FooterBar variant="attached" style={styles.footer}>
          <Button label={t("reminders.add")} symbol="plus" onPress={openAdd} fullWidth testID="reminders-add" />
        </FooterBar>
      )}
    </View>
  );
};

export default RemindersScreen;
