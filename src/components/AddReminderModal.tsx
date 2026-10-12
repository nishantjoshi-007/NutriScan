import React, { useState } from "react";
import { View, Modal, ScrollView, Platform, KeyboardAvoidingView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import {
  Reminder,
  ReminderCategory,
  RepeatType,
  REMINDER_CATEGORIES,
  REPEAT_OPTIONS,
  getCategoryConfig,
} from "../types/reminder";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";
import { AppText, Button, Card, Chip, FooterBar, FOOTER_SPACE, Input, ScreenHeader } from "./ui";

interface AddReminderModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (data: {
    title: string;
    category: ReminderCategory;
    dateTime: string;
    repeat: RepeatType;
    notes?: string;
  }) => void | Promise<void>;
  editingReminder?: Reminder | null;
  isFirstReminder?: boolean;
}

/** Default for a new reminder: the next full hour. */
const defaultDateTime = (): Date => {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return d;
};

/** BCP-47 tag for date formatting, derived from the active i18n language. */
const localeTag = (language: string): string => (language.startsWith("gu") ? "gu-IN" : "en-US");

/** Weekday name for the hint, derived from the chosen date (twice_weekly = that day + 3 days later). */
const weekdayName = (d: Date, offsetDays: number, locale: string): string => {
  const day = new Date(d);
  day.setDate(day.getDate() + offsetDays);
  return day.toLocaleDateString(locale, { weekday: "long" });
};

const useStyles = makeStyles((t) => ({
  backdrop: { flex: 1, backgroundColor: t.colors.overlayStrong, justifyContent: "flex-end" },
  sheet: {
    backgroundColor: t.colors.canvas,
    maxHeight: "90%",
    borderTopLeftRadius: t.radii.xl,
    borderTopRightRadius: t.radii.xl,
    overflow: "hidden",
  },
  kav: { flexShrink: 1 },
  header: { paddingTop: t.spacing.md, backgroundColor: t.colors.surface },
  content: { paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg, gap: t.spacing.xl },
  section: { gap: t.spacing.sm },
  chipRow: { flexDirection: "row", gap: t.spacing.sm, paddingVertical: t.spacing.xxs },
  dateTimeRow: { flexDirection: "row", gap: t.spacing.md },
  dateTimeCard: { flex: 1 },
  dateTimeInner: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm },
  pickerCard: { marginTop: t.spacing.sm },
  pickerDone: { alignSelf: "flex-end" },
  previewRow: { flexDirection: "row", alignItems: "center", gap: t.spacing.md },
  previewIcon: {
    width: 40,
    height: 40,
    borderRadius: t.radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  previewInfo: { flex: 1, gap: t.spacing.xxs },
}));

/**
 * The form is mounted only while the modal is visible and keyed by the reminder being edited, so its
 * initial state is derived once per open instead of being reset from an effect.
 */
const AddReminderModal: React.FC<AddReminderModalProps> = ({ visible, onClose, ...formProps }) => {
  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      {visible && <ReminderForm key={formProps.editingReminder?.id ?? "new"} onClose={onClose} {...formProps} />}
    </Modal>
  );
};

type ReminderFormProps = Omit<AddReminderModalProps, "visible">;

const ReminderForm: React.FC<ReminderFormProps> = ({ onClose, onSave, editingReminder, isFirstReminder = false }) => {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const locale = localeTag(i18n.language);

  // Form state, initialised from the reminder being edited (or defaults) when the form mounts
  const [title, setTitle] = useState(() => editingReminder?.title ?? "");
  const [category, setCategory] = useState<ReminderCategory>(() => editingReminder?.category ?? "medicine");
  const [date, setDate] = useState(() => (editingReminder ? new Date(editingReminder.dateTime) : defaultDateTime()));
  const [repeat, setRepeat] = useState<RepeatType>(() => editingReminder?.repeat ?? "none");
  const [notes, setNotes] = useState(() => editingReminder?.notes ?? "");
  const [saving, setSaving] = useState(false);

  // Picker visibility
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [pickerMode, setPickerMode] = useState<"date" | "time">("date");

  const handleDateChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    if (Platform.OS === "android") {
      setShowDatePicker(false);
      setShowTimePicker(false);
    }

    if (selectedDate) {
      if (pickerMode === "date") {
        const newDate = new Date(date);
        newDate.setFullYear(selectedDate.getFullYear());
        newDate.setMonth(selectedDate.getMonth());
        newDate.setDate(selectedDate.getDate());
        setDate(newDate);

        // On Android, show time picker after date
        if (Platform.OS === "android") {
          setTimeout(() => {
            setPickerMode("time");
            setShowTimePicker(true);
          }, 100);
        }
      } else {
        const newDate = new Date(date);
        newDate.setHours(selectedDate.getHours());
        newDate.setMinutes(selectedDate.getMinutes());
        setDate(newDate);
      }
    }
  };

  const openDatePicker = () => {
    setPickerMode("date");
    setShowDatePicker(true);
  };

  const openTimePicker = () => {
    setPickerMode("time");
    setShowTimePicker(true);
  };

  const closePickers = () => {
    setShowDatePicker(false);
    setShowTimePicker(false);
  };

  const hasTitle = title.trim().length > 0;
  const canSave = hasTitle && !saving;

  const handleSave = async () => {
    if (!canSave) return;

    setSaving(true);
    try {
      await onSave({
        title: title.trim(),
        category,
        dateTime: date.toISOString(),
        repeat,
        notes: notes.trim() || undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const formatDate = (d: Date) =>
    d.toLocaleDateString(locale, { weekday: "short", year: "numeric", month: "short", day: "numeric" });

  const formatTime = (d: Date) => d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  const selectedCategory = getCategoryConfig(category);
  const previewTone = toneColors(theme, selectedCategory.tone);
  const showPreview = isFirstReminder && !editingReminder;

  return (
    <View style={styles.backdrop}>
      <View style={styles.sheet}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.kav}>
          <ScreenHeader
            title={editingReminder ? t("reminders.editReminder") : t("reminders.addReminder")}
            rightIcon={{ icon: "close", label: t("common.close"), onPress: onClose }}
            style={styles.header}
          />

          <ScrollView
            contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + FOOTER_SPACE }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Input
              label={t("reminders.titleLabel")}
              placeholder={t("reminders.titlePlaceholder")}
              value={title}
              onChangeText={setTitle}
              maxLength={100}
              returnKeyType="done"
              testID="reminder-title"
            />

            <View style={styles.section}>
              <AppText variant="label" color="inkSecondary">
                {t("reminders.category")}
              </AppText>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {REMINDER_CATEGORIES.map((cat) => (
                  <Chip
                    key={cat.id}
                    label={t(cat.labelKey)}
                    icon={cat.icon}
                    selected={category === cat.id}
                    onPress={() => setCategory(cat.id)}
                    testID={`reminder-category-${cat.id}`}
                  />
                ))}
              </ScrollView>
            </View>

            <View style={styles.section}>
              <AppText variant="label" color="inkSecondary">
                {t("reminders.dateTime")}
              </AppText>
              <View style={styles.dateTimeRow}>
                <Card
                  padding="sm"
                  onPress={openDatePicker}
                  accessibilityLabel={`${t("reminders.dateTime")}: ${formatDate(date)}`}
                  style={styles.dateTimeCard}
                >
                  <View style={styles.dateTimeInner}>
                    <Ionicons name="calendar-outline" size={20} color={theme.colors.accent} />
                    <AppText variant="label" numberOfLines={1} style={{ flex: 1 }}>
                      {formatDate(date)}
                    </AppText>
                  </View>
                </Card>
                <Card
                  padding="sm"
                  onPress={openTimePicker}
                  accessibilityLabel={`${t("reminders.dateTime")}: ${formatTime(date)}`}
                  style={styles.dateTimeCard}
                >
                  <View style={styles.dateTimeInner}>
                    <Ionicons name="time-outline" size={20} color={theme.colors.accent} />
                    <AppText variant="label" numberOfLines={1} style={{ flex: 1 }}>
                      {formatTime(date)}
                    </AppText>
                  </View>
                </Card>
              </View>

              {/* iOS inline pickers */}
              {Platform.OS === "ios" && (showDatePicker || showTimePicker) ? (
                <Card padding="sm" style={styles.pickerCard}>
                  <DateTimePicker
                    value={date}
                    mode={pickerMode}
                    display="spinner"
                    onChange={handleDateChange}
                    minimumDate={new Date()}
                  />
                  <Button label={t("common.ok")} variant="ghost" onPress={closePickers} style={styles.pickerDone} />
                </Card>
              ) : null}
            </View>

            <View style={styles.section}>
              <AppText variant="label" color="inkSecondary">
                {t("reminders.repeatLabel")}
              </AppText>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {REPEAT_OPTIONS.map((opt) => (
                  <Chip
                    key={opt.id}
                    label={t(opt.labelKey)}
                    selected={repeat === opt.id}
                    onPress={() => setRepeat(opt.id)}
                    testID={`reminder-repeat-${opt.id}`}
                  />
                ))}
              </ScrollView>
              {repeat === "twice_weekly" ? (
                <AppText variant="caption" color="inkSecondary">
                  {t("reminders.twiceWeeklyHint", {
                    day1: weekdayName(date, 0, locale),
                    day2: weekdayName(date, 3, locale),
                  })}
                </AppText>
              ) : null}
            </View>

            <Input
              label={t("reminders.notes")}
              placeholder={t("reminders.notesPlaceholder")}
              value={notes}
              onChangeText={setNotes}
              multiline
              numberOfLines={3}
              maxLength={500}
              testID="reminder-notes"
            />

            {/* Preview - only shown for the first reminder */}
            {showPreview ? (
              <View style={styles.section}>
                <AppText variant="label" color="inkSecondary">
                  {t("reminders.preview")}
                </AppText>
                <Card tone="accent">
                  <View style={styles.previewRow}>
                    <View style={[styles.previewIcon, { backgroundColor: previewTone.bg }]}>
                      <Ionicons name={selectedCategory.icon} size={20} color={previewTone.fg} />
                    </View>
                    <View style={styles.previewInfo}>
                      <AppText variant="bodyStrong" numberOfLines={1}>
                        {title || t("reminders.titlePlaceholder")}
                      </AppText>
                      <AppText variant="caption" color="inkSecondary">
                        {formatDate(date)} · {formatTime(date)}
                        {repeat !== "none" ? ` · ${t(`reminders.repeat.${repeat}`)}` : ""}
                      </AppText>
                    </View>
                  </View>
                </Card>
              </View>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>

        <FooterBar variant="attached" row>
          <Button label={t("common.cancel")} variant="secondary" onPress={onClose} style={{ flex: 1 }} />
          <Button
            label={t("common.save")}
            onPress={() => void handleSave()}
            disabled={!hasTitle}
            loading={saving}
            style={{ flex: 1 }}
            testID="reminder-save"
          />
        </FooterBar>
      </View>

      {/* Android Date/Time Pickers */}
      {Platform.OS === "android" && showDatePicker ? (
        <DateTimePicker
          value={date}
          mode="date"
          display="default"
          onChange={handleDateChange}
          minimumDate={new Date()}
        />
      ) : null}
      {Platform.OS === "android" && showTimePicker ? (
        <DateTimePicker value={date} mode="time" display="default" onChange={handleDateChange} />
      ) : null}
    </View>
  );
};

export default AddReminderModal;
