import React, { useEffect, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import type { ScreenProps } from "../types/navigation";
import type { Reminder, ReminderCategory, RepeatType } from "../types/reminder";
import reminderService from "../services/reminderService";
import { logger } from "../utils/logger";
import {
  PRIMARY_KINDS,
  REPEAT_CHOICES,
  combineDayAndTime,
  formatClock,
  formatDay,
  kindIcon,
  localeTag,
  scheduleCaption,
} from "../utils/reminderDisplay";
import { makeStyles, useAppTheme, useThemeMode } from "../theme/ThemeProvider";
import { HIT_TARGET } from "../theme/tokens";
import {
  AppText,
  Button,
  Card,
  Chip,
  ErrorState,
  Icon,
  IconButton,
  Input,
  LoadingState,
  Notice,
} from "../components/ui";
import { usePressFeedback } from "../components/ui/press";

/** The sheet sizes to its content (fit-to-contents); the form scrolls inside this share of the window. */
const MAX_SHEET_SHARE = 0.9;

const useStyles = makeStyles((t) => ({
  // No flex: 1 at the top level: Android fit-to-contents sheets size from the content (sheets.ts).
  content: { paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  headTitle: { flexShrink: 1 },
  field: { marginTop: t.spacing.lg },
  label: { marginHorizontal: 2, marginBottom: t.spacing.sm },
  kind: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.spacing.md,
    minHeight: 56,
    paddingVertical: 6,
    paddingLeft: t.spacing.sm,
    paddingRight: 14,
  },
  kindDivider: { borderTopWidth: 1, borderTopColor: t.colors.borderStrong },
  kindSelected: { backgroundColor: t.colors.surfaceAltStrong },
  kindWell: {
    width: 40,
    height: 40,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  kindLabel: { flex: 1 },
  whenRow: { flexDirection: "row", gap: t.spacing.md, marginTop: t.spacing.lg },
  whenField: { flex: 1 },
  // reminders.html `.grams-input`: a 48 px pill on the card colour with a line-strong ring.
  pickerPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: t.spacing.sm,
    minHeight: 48,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.surface,
    borderWidth: 1.5,
    borderColor: t.colors.borderStrong,
    paddingHorizontal: 18,
  },
  pickerInline: { minHeight: HIT_TARGET, justifyContent: "center", alignItems: "flex-start" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.sm },
  hint: { marginTop: t.spacing.sm, marginHorizontal: 2 },
  error: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: t.spacing.sm, marginHorizontal: 2 },
  notice: { marginTop: t.spacing.lg },
  actions: { flexDirection: "row", gap: 10, marginTop: t.spacing.xl },
  action: { flex: 1, paddingHorizontal: t.spacing.md },
  state: { paddingVertical: t.spacing.xxl },
}));

interface FormValues {
  title: string;
  category: ReminderCategory;
  /** Local calendar day the reminder starts on (or rings on, for "once"). */
  day: Date;
  /** Wall-clock time; only hours and minutes are read. */
  time: Date;
  repeat: RepeatType;
}

/** New reminder: medicine at 09:00 every day, starting today (the prototype's defaults). */
function defaultValues(): FormValues {
  const now = new Date();
  return {
    title: "",
    category: "medicine",
    day: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    time: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0, 0),
    repeat: "daily",
  };
}

function valuesFrom(reminder: Reminder): FormValues {
  const at = new Date(reminder.dateTime);
  return {
    title: reminder.title,
    category: reminder.category,
    day: new Date(at.getFullYear(), at.getMonth(), at.getDate()),
    time: at,
    repeat: reminder.repeat,
  };
}

/** A one-off reminder whose moment has already gone would never ring. Called on Save only. */
function isPastOneOff(repeat: RepeatType, at: Date): boolean {
  return repeat === "none" && at.getTime() <= Date.now();
}

/** Inline error under a field (`.field-err`): alert icon + words in the avoid colour. */
function FieldError({ message, testID }: { message: string; testID?: string }) {
  const theme = useAppTheme();
  const styles = useStyles();
  return (
    <View style={styles.error} accessible accessibilityRole="alert" testID={testID}>
      <Icon name="alert" size={18} color={theme.colors.danger} />
      <AppText variant="label" color="danger">
        {message}
      </AppText>
    </View>
  );
}

/**
 * Time or date via the @expo/ui drop-in picker
 * (https://docs.expo.dev/versions/v57.0.0/sdk/ui/drop-in-replacements/datetimepicker.md).
 * iOS: the compact SwiftUI picker sits in the form. Android: a pill showing the value opens the
 * Material 3 dialog (`presentation="dialog"` opens on mount; unmount on confirm or dismiss).
 */
function PickerField({
  label,
  mode,
  value,
  display,
  a11yLabel,
  onChange,
  minimumDate,
  testID,
}: {
  label: string;
  mode: "time" | "date";
  value: Date;
  display: string;
  a11yLabel: string;
  onChange: (next: Date) => void;
  minimumDate?: Date;
  testID: string;
}) {
  const { i18n } = useTranslation();
  const theme = useAppTheme();
  const { resolved } = useThemeMode();
  const styles = useStyles();
  const press = usePressFeedback();
  const [open, setOpen] = useState(false);
  const shared = {
    value,
    mode,
    accentColor: theme.colors.accent,
    locale: localeTag(i18n.resolvedLanguage ?? i18n.language),
    themeVariant: resolved,
    minimumDate,
    is24Hour: true,
  } as const;

  return (
    <View style={styles.whenField}>
      <AppText variant="label" color="inkSecondary" style={styles.label}>
        {label}
      </AppText>
      {Platform.OS === "android" ? (
        <>
          <Pressable
            onPress={() => setOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={a11yLabel}
            testID={testID}
            style={({ pressed }) => [styles.pickerPill, press(pressed)]}
          >
            <AppText variant="tileTitle" latin={mode === "time"} numberOfLines={1}>
              {display}
            </AppText>
            <Icon name="down" size={20} color={theme.colors.inkMuted} />
          </Pressable>
          {open ? (
            <DateTimePicker
              {...shared}
              presentation="dialog"
              onValueChange={(_event, next) => {
                setOpen(false);
                onChange(next);
              }}
              onDismiss={() => setOpen(false)}
            />
          ) : null}
        </>
      ) : (
        <View style={styles.pickerInline}>
          <DateTimePicker
            {...shared}
            display="compact"
            onValueChange={(_event, next) => onChange(next)}
            testID={testID}
          />
        </View>
      )}
    </View>
  );
}

function ReminderForm({
  editing,
  onDone,
  onClose,
}: {
  editing: Reminder | null;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const press = usePressFeedback();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const locale = localeTag(i18n.resolvedLanguage ?? i18n.language);

  const [values, setValues] = useState<FormValues>(() => (editing ? valuesFrom(editing) : defaultValues()));
  const [showErrors, setShowErrors] = useState(false);
  /** A one-off whose time has already gone, found on Save; cleared when the day, time or repeat changes. */
  const [inPast, setInPast] = useState(false);
  const [startOfToday] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<"save" | "delete" | null>(null);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    if (key === "day" || key === "time" || key === "repeat") setInPast(false);
    setValues((v) => ({ ...v, [key]: value }));
  };

  const at = combineDayAndTime(values.day, values.time);
  const titleMissing = values.title.trim().length === 0;
  const kinds = PRIMARY_KINDS.includes(values.category) ? PRIMARY_KINDS : [...PRIMARY_KINDS, values.category];
  const showDay = values.repeat !== "daily";
  const dayLabel = values.repeat === "none" ? t("reminders.dateOnce") : t("reminders.dateStart");
  const clock = formatClock(values.time);

  const save = async () => {
    if (saving) return;
    setShowErrors(true);
    setFailure(null);
    const past = isPastOneOff(values.repeat, at);
    setInPast(past);
    if (titleMissing || past) return;
    setSaving(true);
    try {
      // Ask right before the first save. A refusal does not block the save: the reminder is kept,
      // and the list explains that it will not ring until notifications are allowed.
      try {
        await reminderService.requestPermissions();
      } catch (error) {
        logger.warn("Could not ask for notification permission:", error);
      }
      const data = {
        title: values.title.trim(),
        category: values.category,
        dateTime: at.toISOString(),
        repeat: values.repeat,
      };
      if (editing) {
        const saved = await reminderService.updateReminder(editing.id, data);
        if (!saved) throw new Error("Reminder not found");
      } else {
        await reminderService.addReminder(data);
      }
      onDone();
    } catch (error) {
      logger.error("Failed to save reminder:", error);
      setFailure("save");
      setSaving(false);
    }
  };

  const remove = () => {
    if (!editing) return;
    setFailure(null);
    Alert.alert(t("reminders.deleteTitle"), t("reminders.deleteBody", { title: editing.title }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await reminderService.deleteReminder(editing.id);
              onDone();
            } catch (error) {
              logger.error("Failed to delete reminder:", error);
              setFailure("delete");
            }
          })();
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={{ maxHeight: height * MAX_SHEET_SHARE }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + theme.spacing.xl }]}
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
      testID="add-reminder-sheet"
    >
      <View style={styles.head}>
        <AppText variant="section" accessibilityRole="header" style={styles.headTitle}>
          {editing ? t("reminders.editTitle") : t("reminders.addTitle")}
        </AppText>
        <IconButton
          symbol="x"
          variant="surface"
          accessibilityLabel={t("common.close")}
          onPress={onClose}
          testID="add-reminder-close"
        />
      </View>

      <View style={styles.field}>
        <Input
          label={t("reminders.whatLabel")}
          placeholder={t("reminders.whatPlaceholder")}
          value={values.title}
          onChangeText={(text) => set("title", text)}
          maxLength={100}
          returnKeyType="done"
          autoFocus={!editing}
          testID="reminder-title"
        />
        {showErrors && titleMissing ? (
          <FieldError message={t("reminders.errTitle")} testID="reminder-title-error" />
        ) : null}
      </View>

      <View style={styles.field}>
        <AppText variant="label" color="inkSecondary" style={styles.label}>
          {t("reminders.kindLabel")}
        </AppText>
        <Card variant="sunk" padding="none" testID="reminder-kinds">
          <View accessibilityRole="radiogroup" accessibilityLabel={t("reminders.kindLabel")}>
            {kinds.map((kind, i) => {
              const selected = values.category === kind;
              const label = t(`reminders.categories.${kind}`);
              return (
                <Pressable
                  key={kind}
                  onPress={() => set("category", kind)}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ checked: selected }}
                  testID={`reminder-kind-${kind}`}
                  style={({ pressed }) => [
                    styles.kind,
                    i > 0 && styles.kindDivider,
                    selected && styles.kindSelected,
                    press(pressed),
                  ]}
                >
                  <View style={styles.kindWell}>
                    <Icon name={kindIcon(kind)} size={22} color={theme.colors.accentInk} />
                  </View>
                  <AppText variant="tileTitle" style={styles.kindLabel}>
                    {label}
                  </AppText>
                  {selected ? <Icon name="check" size={22} color={theme.colors.accentInk} /> : null}
                </Pressable>
              );
            })}
          </View>
        </Card>
      </View>

      <View style={styles.whenRow}>
        <PickerField
          label={t("reminders.timeLabel")}
          mode="time"
          value={values.time}
          display={clock}
          a11yLabel={t("reminders.timeA11y", { time: clock })}
          onChange={(next) => set("time", next)}
          testID="reminder-time"
        />
        {showDay ? (
          <PickerField
            label={dayLabel}
            mode="date"
            value={values.day}
            display={formatDay(values.day, locale)}
            a11yLabel={t("reminders.dateA11y", { label: dayLabel, date: formatDay(values.day, locale) })}
            onChange={(next) => set("day", new Date(next.getFullYear(), next.getMonth(), next.getDate()))}
            minimumDate={values.repeat === "none" ? startOfToday : undefined}
            testID="reminder-day"
          />
        ) : null}
      </View>
      {inPast ? <FieldError message={t("reminders.errPast")} testID="reminder-past-error" /> : null}

      <View style={styles.field}>
        <AppText variant="label" color="inkSecondary" style={styles.label}>
          {t("reminders.repeatLabel")}
        </AppText>
        <View style={styles.chips} accessibilityLabel={t("reminders.repeatLabel")}>
          {REPEAT_CHOICES.map((repeat) => (
            <Chip
              key={repeat}
              label={t(`reminders.repeat.${repeat}`)}
              selected={values.repeat === repeat}
              onPress={() => set("repeat", repeat)}
              testID={`reminder-repeat-${repeat}`}
            />
          ))}
        </View>
        <AppText variant="bodySmall" color="inkMuted" style={styles.hint} testID="reminder-schedule">
          {`${scheduleCaption({ dateTime: at.toISOString(), repeat: values.repeat }, t, locale)} · ${clock}`}
        </AppText>
      </View>

      {failure ? (
        <Notice
          tone="danger"
          message={failure === "save" ? t("reminders.saveFailed") : t("reminders.deleteFailed")}
          style={styles.notice}
          testID="reminder-failure"
        />
      ) : null}

      <View style={styles.actions}>
        {editing ? (
          <Button
            label={t("common.delete")}
            variant="danger"
            onPress={remove}
            disabled={saving}
            style={styles.action}
            testID="reminder-delete"
          />
        ) : null}
        <Button
          label={t("common.save")}
          symbol="save"
          onPress={() => void save()}
          loading={saving}
          haptic
          style={styles.action}
          testID="reminder-save"
        />
      </View>
    </ScrollView>
  );
}

type SheetState =
  { kind: "loading" } | { kind: "error" } | { kind: "missing" } | { kind: "ready"; reminder: Reminder | null };

/**
 * Add or edit a reminder, presented as a form sheet (reminders.html "Add reminder sheet").
 * With `reminderId` the stored reminder is read first; the form mounts once it is known, so its
 * fields start from the reminder instead of being reset from an effect.
 */
const AddReminderScreen = ({ navigation, route }: ScreenProps<"AddReminder">) => {
  const { t } = useTranslation();
  const styles = useStyles();
  const reminderId = route.params?.reminderId;
  const [state, setState] = useState<SheetState>(() =>
    reminderId ? { kind: "loading" } : { kind: "ready", reminder: null }
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!reminderId) return;
    let cancelled = false;
    const load = async () => {
      try {
        const reminder = await reminderService.getReminder(reminderId);
        if (cancelled) return;
        setState(reminder ? { kind: "ready", reminder } : { kind: "missing" });
      } catch (error) {
        logger.error("Failed to read the reminder:", error);
        if (!cancelled) setState({ kind: "error" });
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [reminderId, attempt]);

  const close = () => navigation.goBack();

  if (state.kind === "loading") {
    return (
      <View style={styles.state}>
        <LoadingState inline title={t("common.loading")} testID="add-reminder-loading" />
      </View>
    );
  }
  if (state.kind === "error" || state.kind === "missing") {
    return (
      <View style={styles.state}>
        <ErrorState
          inline
          message={state.kind === "error" ? t("reminders.loadError") : t("reminders.notFound")}
          onRetry={
            state.kind === "error"
              ? () => {
                  setState({ kind: "loading" });
                  setAttempt((n) => n + 1);
                }
              : undefined
          }
          onBack={close}
          testID="add-reminder-error"
        />
      </View>
    );
  }

  return <ReminderForm key={state.reminder?.id ?? "new"} editing={state.reminder} onDone={close} onClose={close} />;
};

export default AddReminderScreen;
