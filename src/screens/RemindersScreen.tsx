import React, { useState, useCallback } from "react";
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, RefreshControl, Switch, Linking } from "react-native";
import { Text, Spinner } from "@ui-kitten/components";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { RemindersScreenNavigationProp } from "../types/navigation";
import { Reminder, GroupedReminders, getCategoryConfig, ReminderCategory, RepeatType } from "../types/reminder";
import reminderService from "../services/reminderService";
import AddReminderModal from "../components/AddReminderModal";
import { logger } from "../utils/logger";

const RemindersScreen: React.FC = () => {
  const navigation = useNavigation<RemindersScreenNavigationProp>();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [groupedReminders, setGroupedReminders] = useState<GroupedReminders[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingReminder, setEditingReminder] = useState<Reminder | null>(null);

  const handleGoBack = () => {
    navigation.goBack();
  };

  const loadReminders = useCallback(async () => {
    try {
      const data = await reminderService.getAllReminders();
      setReminders(data);
      setGroupedReminders(reminderService.groupRemindersByDate(data));
    } catch (error) {
      logger.error("Failed to load reminders:", error);
      Alert.alert(t("common.error"), t("reminders.failedToLoad"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  const handleClearAll = useCallback(() => {
    if (reminders.length === 0) return;

    Alert.alert(t("reminders.clearAll"), t("reminders.clearAllConfirm"), [
      { text: t("home.cancel"), style: "cancel" },
      {
        text: t("home.clearAll"),
        style: "destructive",
        onPress: async () => {
          try {
            await reminderService.clearAllReminders();
            loadReminders();
          } catch (error) {
            logger.error("Failed to clear reminders:", error);
          }
        },
      },
    ]);
  }, [reminders.length, t, loadReminders]);

  useFocusEffect(
    useCallback(() => {
      loadReminders();
    }, [loadReminders])
  );

  /**
   * Ask for notification permission right before a reminder is saved (never on focus). Returns false
   * after telling the user how to fix a denial.
   */
  const ensureNotificationPermission = async (): Promise<boolean> => {
    const { granted } = await reminderService.requestPermissions();
    if (granted) return true;

    Alert.alert(t("reminders.permissionDeniedTitle"), t("reminders.permissionDeniedBody"), [
      { text: t("home.cancel"), style: "cancel" },
      { text: t("reminders.openSettings"), onPress: () => Linking.openSettings() },
    ]);
    return false;
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadReminders();
  };

  const handleAddPress = () => {
    setEditingReminder(null);
    setModalVisible(true);
  };

  const handleEditPress = (reminder: Reminder) => {
    setEditingReminder(reminder);
    setModalVisible(true);
  };

  const handleSaveReminder = async (data: {
    title: string;
    category: ReminderCategory;
    dateTime: string;
    repeat: RepeatType;
    notes?: string;
  }) => {
    try {
      if (!(await ensureNotificationPermission())) return;

      if (editingReminder) {
        await reminderService.updateReminder(editingReminder.id, data);
      } else {
        await reminderService.addReminder(data);
      }
      setModalVisible(false);
      loadReminders();
    } catch (error) {
      logger.error("Failed to save reminder:", error);
      Alert.alert(t("common.error"), t("reminders.failedToSave"));
    }
  };

  const handleToggleReminder = async (reminder: Reminder) => {
    try {
      await reminderService.toggleReminder(reminder.id);
      loadReminders();
    } catch (error) {
      logger.error("Failed to toggle reminder:", error);
      Alert.alert(t("common.error"), t("reminders.updateFailed"));
    }
  };

  const handleDeleteReminder = (reminder: Reminder) => {
    Alert.alert(t("reminders.deleteReminder"), t("reminders.deleteConfirm", { title: reminder.title }), [
      { text: t("home.cancel"), style: "cancel" },
      {
        text: t("home.delete"),
        style: "destructive",
        onPress: async () => {
          try {
            await reminderService.deleteReminder(reminder.id);
            loadReminders();
          } catch (error) {
            logger.error("Failed to delete reminder:", error);
            Alert.alert(t("common.error"), t("reminders.failedToDelete"));
          }
        },
      },
    ]);
  };

  const renderReminderCard = (reminder: Reminder) => {
    const categoryConfig = getCategoryConfig(reminder.category);

    return (
      <TouchableOpacity
        key={reminder.id}
        style={[styles.reminderCard, !reminder.enabled && styles.reminderCardDisabled]}
        onPress={() => handleEditPress(reminder)}
        activeOpacity={0.7}
      >
        <View style={[styles.categoryIndicator, { backgroundColor: categoryConfig.color }]} />
        <View style={styles.reminderContent}>
          <View style={styles.reminderHeader}>
            <Text style={styles.categoryIcon}>{categoryConfig.icon}</Text>
            <View style={styles.reminderInfo}>
              <Text style={[styles.reminderTitle, !reminder.enabled && styles.textDisabled]} numberOfLines={1}>
                {reminder.title}
              </Text>
              <View style={styles.reminderMeta}>
                <Text style={[styles.reminderTime, !reminder.enabled && styles.textDisabled]}>
                  {reminderService.formatTime(reminder.dateTime)}
                </Text>
                {reminder.repeat !== "none" && (
                  <View style={styles.repeatBadge}>
                    <Text style={styles.repeatBadgeText}>{t(`reminders.repeat.${reminder.repeat}`)}</Text>
                  </View>
                )}
              </View>
            </View>
          </View>
          {reminder.notes && (
            <Text style={[styles.reminderNotes, !reminder.enabled && styles.textDisabled]} numberOfLines={1}>
              {reminder.notes}
            </Text>
          )}
        </View>
        <View style={styles.reminderActions}>
          <Switch
            value={reminder.enabled}
            onValueChange={() => handleToggleReminder(reminder)}
            trackColor={{ false: "#E0E0E0", true: "#C8E6C9" }}
            thumbColor={reminder.enabled ? "#4CAF50" : "#BDBDBD"}
          />
          <TouchableOpacity
            style={styles.deleteButton}
            onPress={() => handleDeleteReminder(reminder)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.deleteIcon}>🗑️</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  const renderGroup = (group: GroupedReminders) => (
    <View key={group.titleKey} style={styles.groupContainer}>
      <View style={styles.groupHeader}>
        <Text style={styles.groupTitle}>{t(group.titleKey)}</Text>
        <Text style={styles.groupCount}>{group.data.length}</Text>
      </View>
      <View style={styles.groupContent}>{group.data.map(renderReminderCard)}</View>
    </View>
  );

  if (loading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={handleGoBack}>
            <Ionicons name="chevron-back" size={24} color="#111811" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t("reminders.title")}</Text>
          <View style={styles.headerSpacer} />
        </View>
        <View style={styles.loadingContainer}>
          <Spinner size="large" status="success" />
          <Text style={styles.loadingText}>{t("reminders.loading")}</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={handleGoBack}>
          <Ionicons name="chevron-back" size={24} color="#111811" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t("reminders.title")}</Text>
        {reminders.length > 0 ? (
          <TouchableOpacity style={styles.clearAllButton} onPress={handleClearAll}>
            <Text style={styles.clearAllText}>{t("reminders.clear")}</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      <ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={["#4CAF50"]} tintColor="#4CAF50" />
        }
      >
        {reminders.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyIconContainer}>
              <Text style={styles.emptyIcon}>🔔</Text>
            </View>
            <Text style={styles.emptyTitle}>{t("reminders.noRemindersYet")}</Text>
            <Text style={styles.emptySubtitle}>{t("reminders.noRemindersSubtitle")}</Text>
            <TouchableOpacity style={styles.emptyAddButton} onPress={handleAddPress} activeOpacity={0.8}>
              <Text style={styles.emptyAddButtonText}>{t("reminders.addFirstReminder")}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.content}>{groupedReminders.map(renderGroup)}</View>
        )}

        <View style={styles.bottomPadding} />
      </ScrollView>

      <AddReminderModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onSave={handleSaveReminder}
        editingReminder={editingReminder}
        isFirstReminder={reminders.length === 0}
      />

      {/* Floating Action Button */}
      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + 24 }]}
        onPress={handleAddPress}
        activeOpacity={0.8}
      >
        <Text style={styles.fabIcon}>+</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F6F8F6",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
  },
  headerSpacer: {
    width: 40,
  },
  clearAllButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  clearAllText: {
    fontSize: 14,
    color: "#EF4444",
    fontWeight: "600",
  },
  scrollView: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: "#4CAF50",
    fontWeight: "500",
  },
  fab: {
    position: "absolute",
    bottom: 24,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#4CAF50",
    justifyContent: "center",
    alignItems: "center",
    elevation: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
  },
  fabIcon: {
    fontSize: 32,
    color: "#FFFFFF",
    fontWeight: "300",
    marginTop: -2,
  },
  content: {
    padding: 16,
  },
  groupContainer: {
    marginBottom: 20,
  },
  groupHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  groupTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#2E7D32",
  },
  groupCount: {
    fontSize: 14,
    color: "#8F9BB3",
    backgroundColor: "#E8F5E8",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  groupContent: {
    gap: 10,
  },
  reminderCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  reminderCardDisabled: {
    opacity: 0.6,
    backgroundColor: "#F8F9FA",
  },
  categoryIndicator: {
    width: 4,
    height: "100%",
    minHeight: 70,
  },
  reminderContent: {
    flex: 1,
    padding: 14,
  },
  reminderHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  categoryIcon: {
    fontSize: 24,
    marginRight: 12,
  },
  reminderInfo: {
    flex: 1,
  },
  reminderTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#2E2E2E",
    marginBottom: 4,
  },
  reminderMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  reminderTime: {
    fontSize: 14,
    color: "#666",
    fontWeight: "500",
  },
  repeatBadge: {
    backgroundColor: "#E8F5E8",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  repeatBadgeText: {
    fontSize: 11,
    color: "#2E7D32",
    fontWeight: "600",
  },
  reminderNotes: {
    fontSize: 13,
    color: "#8F9BB3",
    marginTop: 6,
    marginLeft: 36,
  },
  textDisabled: {
    color: "#BDBDBD",
  },
  reminderActions: {
    alignItems: "center",
    paddingRight: 12,
    paddingVertical: 8,
    gap: 8,
  },
  deleteButton: {
    padding: 4,
  },
  deleteIcon: {
    fontSize: 16,
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: 80,
    paddingHorizontal: 40,
  },
  emptyIconContainer: {
    marginBottom: 20,
  },
  emptyIcon: {
    fontSize: 64,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: "600",
    color: "#2E2E2E",
    marginBottom: 12,
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: 16,
    color: "#8F9BB3",
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 24,
  },
  emptyAddButton: {
    backgroundColor: "#4CAF50",
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: 25,
  },
  emptyAddButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  bottomPadding: {
    height: 20,
  },
});

export default RemindersScreen;
