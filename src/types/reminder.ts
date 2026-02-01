/**
 * Reminder category types for health-related reminders
 */
export type ReminderCategory =
  | 'medicine'
  | 'doctor'
  | 'labTest'
  | 'exercise'
  | 'hydration'
  | 'checkup'
  | 'other';

/**
 * Repeat frequency options for reminders
 */
export type RepeatType =
  | 'none'
  | 'daily'
  | 'every_other_day'
  | 'twice_weekly'
  | 'weekly'
  | 'biweekly'
  | 'monthly';

/**
 * Category configuration with display properties
 */
export interface CategoryConfig {
  id: ReminderCategory;
  icon: string;
  color: string;
  labelKey: string;
}

/**
 * Main reminder data structure
 */
export interface Reminder {
  id: string;
  title: string;
  category: ReminderCategory;
  dateTime: string; // ISO string
  repeat: RepeatType;
  notes?: string;
  enabled: boolean;
  notificationId?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Data for creating a new reminder (without auto-generated fields)
 */
export interface CreateReminderData {
  title: string;
  category: ReminderCategory;
  dateTime: string;
  repeat: RepeatType;
  notes?: string;
}

/**
 * Data for updating an existing reminder
 */
export interface UpdateReminderData {
  title?: string;
  category?: ReminderCategory;
  dateTime?: string;
  repeat?: RepeatType;
  notes?: string;
  enabled?: boolean;
}

/**
 * Grouped reminders by date section
 */
export interface GroupedReminders {
  title: string;
  titleKey: string;
  data: Reminder[];
}

/**
 * Category configurations with icons and colors
 */
export const REMINDER_CATEGORIES: CategoryConfig[] = [
  { id: 'medicine', icon: '💊', color: '#E91E63', labelKey: 'reminders.categories.medicine' },
  { id: 'doctor', icon: '🏥', color: '#2196F3', labelKey: 'reminders.categories.doctor' },
  { id: 'labTest', icon: '🧪', color: '#9C27B0', labelKey: 'reminders.categories.labTest' },
  { id: 'exercise', icon: '🏃', color: '#FF9800', labelKey: 'reminders.categories.exercise' },
  { id: 'hydration', icon: '💧', color: '#00BCD4', labelKey: 'reminders.categories.hydration' },
  { id: 'checkup', icon: '❤️', color: '#F44336', labelKey: 'reminders.categories.checkup' },
  { id: 'other', icon: '📋', color: '#607D8B', labelKey: 'reminders.categories.other' },
];

/**
 * Get category configuration by ID
 */
export const getCategoryConfig = (categoryId: ReminderCategory): CategoryConfig => {
  return REMINDER_CATEGORIES.find(c => c.id === categoryId) || REMINDER_CATEGORIES[6]; // Default to 'other'
};

/**
 * Repeat type configurations
 */
export const REPEAT_OPTIONS: { id: RepeatType; labelKey: string }[] = [
  { id: 'none', labelKey: 'reminders.repeat.none' },
  { id: 'daily', labelKey: 'reminders.repeat.daily' },
  { id: 'every_other_day', labelKey: 'reminders.repeat.every_other_day' },
  { id: 'twice_weekly', labelKey: 'reminders.repeat.twice_weekly' },
  { id: 'weekly', labelKey: 'reminders.repeat.weekly' },
  { id: 'biweekly', labelKey: 'reminders.repeat.biweekly' },
  { id: 'monthly', labelKey: 'reminders.repeat.monthly' },
];
