import React, { useState, useEffect } from "react";
import {
  View,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { Text } from "@ui-kitten/components";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import {
  Reminder,
  ReminderCategory,
  RepeatType,
  REMINDER_CATEGORIES,
  REPEAT_OPTIONS,
  getCategoryConfig,
} from "../types/reminder";

interface AddReminderModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (data: {
    title: string;
    category: ReminderCategory;
    dateTime: string;
    repeat: RepeatType;
    notes?: string;
  }) => void;
  editingReminder?: Reminder | null;
  isFirstReminder?: boolean;
}

const AddReminderModal: React.FC<AddReminderModalProps> = ({
  visible,
  onClose,
  onSave,
  editingReminder,
  isFirstReminder = false,
}) => {
  const { t } = useTranslation();

  // Form state
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ReminderCategory>("medicine");
  const [date, setDate] = useState(new Date());
  const [repeat, setRepeat] = useState<RepeatType>("none");
  const [notes, setNotes] = useState("");

  // Picker visibility
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [pickerMode, setPickerMode] = useState<"date" | "time">("date");

  // Reset form when modal opens/closes or editing reminder changes
  useEffect(() => {
    if (visible) {
      if (editingReminder) {
        setTitle(editingReminder.title);
        setCategory(editingReminder.category);
        setDate(new Date(editingReminder.dateTime));
        setRepeat(editingReminder.repeat);
        setNotes(editingReminder.notes || "");
      } else {
        // Default to 1 hour from now for new reminders
        const defaultDate = new Date();
        defaultDate.setHours(defaultDate.getHours() + 1);
        defaultDate.setMinutes(0);
        defaultDate.setSeconds(0);

        setTitle("");
        setCategory("medicine");
        setDate(defaultDate);
        setRepeat("none");
        setNotes("");
      }
    }
  }, [visible, editingReminder]);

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

  const handleSave = () => {
    if (!title.trim()) return;

    onSave({
      title: title.trim(),
      category,
      dateTime: date.toISOString(),
      repeat,
      notes: notes.trim() || undefined,
    });
  };

  const formatDate = (d: Date) => {
    return d.toLocaleDateString([], {
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  const formatTime = (d: Date) => {
    return d.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const selectedCategoryConfig = getCategoryConfig(category);

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        <View style={styles.contentWrapper}>
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.keyboardView}>
            {/* Header */}
            <View style={styles.header}>
              <TouchableOpacity onPress={onClose} style={styles.headerButton}>
                <Text style={styles.cancelText}>{t("common.close")}</Text>
              </TouchableOpacity>
              <Text style={styles.headerTitle}>
                {editingReminder ? t("reminders.editReminder") : t("reminders.addReminder")}
              </Text>
              <TouchableOpacity
                onPress={handleSave}
                style={[styles.headerButton, !title.trim() && styles.disabledButton]}
                disabled={!title.trim()}
              >
                <Text style={[styles.saveText, !title.trim() && styles.disabledText]}>{t("common.save")}</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
              {/* Title Input */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t("reminders.title")}</Text>
                <TextInput
                  style={styles.titleInput}
                  placeholder={t("reminders.titlePlaceholder")}
                  placeholderTextColor="#8F9BB3"
                  value={title}
                  onChangeText={setTitle}
                  maxLength={100}
                />
              </View>

              {/* Category Selector */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t("reminders.category")}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoryScroll}>
                  {REMINDER_CATEGORIES.map((cat) => (
                    <TouchableOpacity
                      key={cat.id}
                      style={[
                        styles.categoryChip,
                        category === cat.id && { backgroundColor: cat.color + "20", borderColor: cat.color },
                      ]}
                      onPress={() => setCategory(cat.id)}
                    >
                      <Text style={styles.categoryIcon}>{cat.icon}</Text>
                      <Text
                        style={[styles.categoryLabel, category === cat.id && { color: cat.color, fontWeight: "600" }]}
                      >
                        {t(cat.labelKey)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {/* Date & Time Pickers */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t("reminders.dateTime")}</Text>
                <View style={styles.dateTimeRow}>
                  <TouchableOpacity style={styles.dateTimeButton} onPress={openDatePicker}>
                    <Text style={styles.dateTimeIcon}>📅</Text>
                    <Text style={styles.dateTimeText}>{formatDate(date)}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.dateTimeButton} onPress={openTimePicker}>
                    <Text style={styles.dateTimeIcon}>🕐</Text>
                    <Text style={styles.dateTimeText}>{formatTime(date)}</Text>
                  </TouchableOpacity>
                </View>

                {/* iOS inline pickers */}
                {Platform.OS === "ios" && (showDatePicker || showTimePicker) && (
                  <View style={styles.iosPickerContainer}>
                    <DateTimePicker
                      value={date}
                      mode={pickerMode}
                      display="spinner"
                      onChange={handleDateChange}
                      minimumDate={new Date()}
                    />
                    <TouchableOpacity
                      style={styles.pickerDoneButton}
                      onPress={() => {
                        setShowDatePicker(false);
                        setShowTimePicker(false);
                      }}
                    >
                      <Text style={styles.pickerDoneText}>{t("common.ok")}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {/* Repeat Selector */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t("reminders.repeatLabel")}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.repeatScroll}>
                  {REPEAT_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.repeatPill, repeat === opt.id && styles.repeatPillSelected]}
                      onPress={() => setRepeat(opt.id)}
                    >
                      <Text style={[styles.repeatPillText, repeat === opt.id && styles.repeatPillTextSelected]}>
                        {t(opt.labelKey)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {/* Notes Input */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t("reminders.notes")}</Text>
                <TextInput
                  style={styles.notesInput}
                  placeholder={t("reminders.notesPlaceholder")}
                  placeholderTextColor="#8F9BB3"
                  value={notes}
                  onChangeText={setNotes}
                  multiline
                  numberOfLines={3}
                  maxLength={500}
                />
              </View>

              {/* Preview - only shown for first reminder */}
              {isFirstReminder && !editingReminder && (
                <View style={styles.previewSection}>
                  <Text style={styles.previewTitle}>{t("reminders.preview")}</Text>
                  <View style={[styles.previewCard, { borderLeftColor: selectedCategoryConfig.color }]}>
                    <View style={styles.previewHeader}>
                      <Text style={styles.previewIcon}>{selectedCategoryConfig.icon}</Text>
                      <Text style={styles.previewReminderTitle}>{title || t("reminders.titlePlaceholder")}</Text>
                    </View>
                    <Text style={styles.previewDateTime}>
                      {formatDate(date)} • {formatTime(date)}
                      {repeat !== "none" ? ` • ${t(`reminders.repeat.${repeat}`)}` : ""}
                    </Text>
                  </View>
                </View>
              )}

              <View style={styles.bottomPadding} />
            </ScrollView>
          </KeyboardAvoidingView>
        </View>

        {/* Android Date/Time Pickers */}
        {Platform.OS === "android" && showDatePicker && (
          <DateTimePicker
            value={date}
            mode="date"
            display="default"
            onChange={handleDateChange}
            minimumDate={new Date()}
          />
        )}
        {Platform.OS === "android" && showTimePicker && (
          <DateTimePicker value={date} mode="time" display="default" onChange={handleDateChange} />
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 0,
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "flex-end",
  },
  contentWrapper: {
    backgroundColor: "#F5F7FA",
    maxHeight: "85%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  keyboardView: {
    // sizing based on content
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E0E0E0",
  },
  headerButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#2E7D32",
  },
  cancelText: {
    fontSize: 16,
    color: "#666",
  },
  saveText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#4CAF50",
  },
  disabledButton: {
    opacity: 0.5,
  },
  disabledText: {
    color: "#8F9BB3",
  },
  content: {
    padding: 16,
  },
  section: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2E7D32",
    marginBottom: 10,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  titleInput: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    color: "#2E2E2E",
    borderWidth: 1,
    borderColor: "#E0E0E0",
  },
  categoryScroll: {
    marginHorizontal: -4,
  },
  categoryChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginHorizontal: 4,
    borderWidth: 1.5,
    borderColor: "#E0E0E0",
  },
  categoryIcon: {
    fontSize: 18,
    marginRight: 6,
  },
  categoryLabel: {
    fontSize: 14,
    color: "#666",
  },
  dateTimeRow: {
    flexDirection: "row",
    gap: 10,
  },
  dateTimeButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#E0E0E0",
  },
  dateTimeIcon: {
    fontSize: 18,
    marginRight: 10,
  },
  dateTimeText: {
    fontSize: 15,
    color: "#2E2E2E",
    fontWeight: "500",
  },
  iosPickerContainer: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    marginTop: 12,
    padding: 8,
  },
  pickerDoneButton: {
    alignItems: "center",
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "#E0E0E0",
  },
  pickerDoneText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#4CAF50",
  },
  repeatScroll: {
    marginHorizontal: -4,
  },
  repeatPill: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#E0E0E0",
    marginHorizontal: 4,
  },
  repeatPillSelected: {
    backgroundColor: "#E8F5E8",
    borderColor: "#4CAF50",
  },
  repeatPillText: {
    fontSize: 14,
    color: "#666",
  },
  repeatPillTextSelected: {
    color: "#2E7D32",
    fontWeight: "600",
  },
  notesInput: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    color: "#2E2E2E",
    borderWidth: 1,
    borderColor: "#E0E0E0",
    minHeight: 80,
    textAlignVertical: "top",
  },
  previewSection: {
    marginTop: 8,
    marginBottom: 16,
  },
  previewTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#8F9BB3",
    marginBottom: 12,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  previewCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 16,
    borderLeftWidth: 4,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  previewHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  previewIcon: {
    fontSize: 24,
    marginRight: 12,
  },
  previewReminderTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#2E2E2E",
    flex: 1,
  },
  previewDateTime: {
    fontSize: 14,
    color: "#666",
    marginLeft: 36,
  },
  bottomPadding: {
    height: 16,
  },
});

export default AddReminderModal;
