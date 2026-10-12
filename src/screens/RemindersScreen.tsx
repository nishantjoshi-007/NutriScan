import React, { useState, useCallback } from "react";
import { View, Alert, RefreshControl, Switch, Linking, ScrollView } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import type { ScreenProps } from "../types/navigation";
import { Reminder, GroupedReminders, getCategoryConfig, ReminderCategory, RepeatType } from "../types/reminder";
import reminderService from "../services/reminderService";
import AddReminderModal from "../components/AddReminderModal";
import { logger } from "../utils/logger";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";
import {
  AppText,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  FAB,
  IconButton,
  LoadingState,
  Screen,
  ScreenHeader,
  SectionHeader,
} from "../components/ui";

const FAB_SPACE = 88;

const useStyles = makeStyles((t) => ({
  scroll: { flex: 1 },
  content: { paddingHorizontal: t.spacing.lg, gap: t.spacing.xl },
  group: { gap: t.spacing.md },
  groupHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: t.spacing.sm },
  groupTitle: { flex: 1, marginBottom: 0 },
  groupList: { gap: t.spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: t.spacing.md },
  rowDisabled: { opacity: 0.6 },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: t.radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  info: { flex: 1, gap: t.spacing.xxs },
  meta: { flexDirection: "row", alignItems: "center", gap: t.spacing.sm, flexWrap: "wrap" },
  actions: { alignItems: "center", gap: t.spacing.xs },
}));

const RemindersScreen = ({ navigation }: ScreenProps<"Reminders">) => {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [groupedReminders, setGroupedReminders] = useState<GroupedReminders[]>([]);
  const [loading, setLoading] = useState(true);
  /** Storage failed (D-037: the service rejects, it never resolves []). Shown with a retry, not as "no reminders". */
  const [loadError, setLoadError] = useState(false);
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
      setLoadError(false);
    } catch (error) {
      logger.error("Failed to load reminders:", error);
      setLoadError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const retryLoad = () => {
    setLoading(true);
    void loadReminders();
  };

  const handleClearAll = useCallback(() => {
    if (reminders.length === 0) return;

    Alert.alert(t("reminders.clearAll"), t("reminders.clearAllConfirm"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.clearAll"),
        style: "destructive",
        onPress: async () => {
          try {
            await reminderService.clearAllReminders();
            loadReminders();
          } catch (error) {
            logger.error("Failed to clear reminders:", error);
            Alert.alert(t("common.error"), t("reminders.failedToClear"));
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
      { text: t("common.cancel"), style: "cancel" },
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
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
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
    const category = getCategoryConfig(reminder.category);
    const tone = toneColors(theme, category.tone);
    const textColor = reminder.enabled ? "ink" : "inkMuted";

    return (
      <Card
        key={reminder.id}
        padding="sm"
        elevated
        onPress={() => handleEditPress(reminder)}
        accessibilityLabel={`${reminder.title}, ${reminderService.formatTime(reminder.dateTime)}`}
        style={!reminder.enabled && styles.rowDisabled}
      >
        <View style={styles.row}>
          <View style={[styles.iconCircle, { backgroundColor: tone.bg }]}>
            <Ionicons name={category.icon} size={22} color={tone.fg} />
          </View>
          <View style={styles.info}>
            <AppText variant="bodyStrong" color={textColor} numberOfLines={1}>
              {reminder.title}
            </AppText>
            <View style={styles.meta}>
              <AppText variant="label" color={reminder.enabled ? "inkSecondary" : "inkMuted"}>
                {reminderService.formatTime(reminder.dateTime)}
              </AppText>
              {reminder.repeat !== "none" ? (
                <Chip size="sm" label={t(`reminders.repeat.${reminder.repeat}`)} selected={reminder.enabled} />
              ) : null}
            </View>
            {reminder.notes ? (
              <AppText variant="caption" color="inkMuted" numberOfLines={1}>
                {reminder.notes}
              </AppText>
            ) : null}
          </View>
          <View style={styles.actions}>
            <Switch
              value={reminder.enabled}
              onValueChange={() => handleToggleReminder(reminder)}
              trackColor={{ false: theme.colors.borderStrong, true: theme.colors.accentSoft }}
              thumbColor={reminder.enabled ? theme.colors.accent : theme.colors.surface}
              ios_backgroundColor={theme.colors.borderStrong}
              accessibilityLabel={t("reminders.toggleReminder", { title: reminder.title })}
            />
            <IconButton
              icon="trash-outline"
              size={20}
              color={theme.colors.danger}
              accessibilityLabel={t("common.delete")}
              onPress={() => handleDeleteReminder(reminder)}
            />
          </View>
        </View>
      </Card>
    );
  };

  const renderGroup = (group: GroupedReminders) => (
    <View key={group.titleKey} style={styles.group}>
      <View style={styles.groupHeader}>
        <SectionHeader title={t(group.titleKey)} style={styles.groupTitle} />
        <AppText variant="label" color="inkSecondary">
          {String(group.data.length)}
        </AppText>
      </View>
      <View style={styles.groupList}>{group.data.map(renderReminderCard)}</View>
    </View>
  );

  const header = (
    <ScreenHeader
      title={t("reminders.title")}
      onBack={handleGoBack}
      action={
        reminders.length > 0 ? { label: t("common.clearAll"), onPress: handleClearAll, tone: "danger" } : undefined
      }
    />
  );

  if (loading) {
    return (
      <Screen scroll={false}>
        {header}
        <LoadingState title={t("reminders.loading")} />
      </Screen>
    );
  }

  if (loadError) {
    return (
      <Screen scroll={false}>
        {header}
        <ErrorState message={t("reminders.failedToLoad")} onRetry={retryLoad} testID="reminders-error" />
      </Screen>
    );
  }

  return (
    <Screen scroll={false}>
      {header}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + FAB_SPACE, flexGrow: reminders.length === 0 ? 1 : undefined },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.colors.accent]}
            tintColor={theme.colors.accent}
          />
        }
      >
        {reminders.length === 0 ? (
          <EmptyState
            icon="notifications-outline"
            title={t("reminders.noRemindersYet")}
            subtitle={t("reminders.noRemindersSubtitle")}
            action={{ label: t("reminders.addFirstReminder"), onPress: handleAddPress, icon: "add" }}
          />
        ) : (
          groupedReminders.map(renderGroup)
        )}
      </ScrollView>

      <AddReminderModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onSave={handleSaveReminder}
        editingReminder={editingReminder}
        isFirstReminder={reminders.length === 0}
      />

      <FAB accessibilityLabel={t("reminders.addReminder")} onPress={handleAddPress} />
    </Screen>
  );
};

export default RemindersScreen;
