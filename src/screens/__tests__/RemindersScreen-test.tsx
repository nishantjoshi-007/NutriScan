import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import RemindersScreen from "../RemindersScreen";
import reminderService from "../../services/reminderService";
import type { Reminder } from "../../types/reminder";
import type { ScreenProps } from "../../types/navigation";

jest.mock("../../services/reminderService", () => ({
  __esModule: true,
  default: {
    getAllReminders: jest.fn().mockResolvedValue([]),
    groupRemindersByDate: jest.fn().mockReturnValue([]),
    requestPermissions: jest.fn().mockResolvedValue({ granted: true, canAskAgain: true }),
    formatTime: jest.fn().mockReturnValue("09:00"),
  },
}));
jest.mock("react-native-safe-area-context", () => {
  const { View: RNView } = jest.requireActual("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: RNView,
  };
});
jest.mock("@react-navigation/native", () => {
  const ReactActual = jest.requireActual("react");
  return {
    useFocusEffect: (cb: () => void) =>
      ReactActual.useEffect(() => {
        cb();
      }, [cb]),
  };
});
jest.mock("@react-native-community/datetimepicker", () => ({
  __esModule: true,
  default: () => null,
}));

const mocked = reminderService as jest.Mocked<typeof reminderService>;

const makeProps = () =>
  ({
    navigation: { goBack: jest.fn(), navigate: jest.fn() },
    route: { key: "Reminders", name: "Reminders", params: undefined },
  }) as unknown as ScreenProps<"Reminders">;

const pills: Reminder = {
  id: "r1",
  title: "Pills",
  category: "medicine",
  dateTime: new Date(2026, 9, 5, 9, 0).toISOString(),
  repeat: "daily",
  notes: "After breakfast",
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
};

describe("<RemindersScreen />", () => {
  beforeEach(() => {
    mocked.getAllReminders.mockResolvedValue([]);
    mocked.groupRemindersByDate.mockReturnValue([]);
    mocked.requestPermissions.mockClear();
  });

  test("loads reminders on focus but does not ask for notification permission", async () => {
    const screen = await render(<RemindersScreen {...makeProps()} />);

    await screen.findByText("No Reminders Yet");
    expect(reminderService.getAllReminders).toHaveBeenCalled();
    expect(reminderService.requestPermissions).not.toHaveBeenCalled();
  });

  test("with no reminders: EmptyState with its add action, no Clear-all action", async () => {
    const screen = await render(<RemindersScreen {...makeProps()} />);

    await screen.findByText("No Reminders Yet");
    screen.getByText("Set reminders for medicine, appointments, and health activities");
    screen.getByLabelText("Add Your First Reminder");
    expect(screen.queryByLabelText("Clear all")).toBeNull();
  });

  test("with one reminder: group title, Clear-all action, a labelled Switch and a labelled delete button", async () => {
    mocked.getAllReminders.mockResolvedValue([pills]);
    mocked.groupRemindersByDate.mockReturnValue([{ titleKey: "reminders.groups.today", data: [pills] }]);

    const screen = await render(<RemindersScreen {...makeProps()} />);

    await screen.findByText("Pills");
    screen.getByText("Today");
    screen.getByText("Daily");
    screen.getByText("After breakfast");
    screen.getByLabelText("Clear all");
    // The label key is pending (src/i18n/pending/reminders.en.json) until the coordinator merges it.
    const toggle = screen.getByRole("switch");
    expect(toggle.props.accessibilityLabel).toBe(i18n.t("reminders.toggleReminder", { title: "Pills" }));
    expect(toggle.props.accessibilityLabel).toBeTruthy();
    expect(toggle.props.value).toBe(true);
    screen.getByLabelText("Delete");
    expect(screen.queryByText("No Reminders Yet")).toBeNull();
  });

  test("a storage failure shows an error with retry, never 'No Reminders Yet'; retry reloads", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    mocked.getAllReminders.mockClear();
    mocked.getAllReminders.mockRejectedValueOnce(new Error("storage")).mockResolvedValueOnce([pills]);
    mocked.groupRemindersByDate.mockReturnValue([{ titleKey: "reminders.groups.today", data: [pills] }]);

    const screen = await render(<RemindersScreen {...makeProps()} />);

    await screen.findByTestId("reminders-error");
    screen.getByText("Failed to load reminders");
    screen.getByText("Reminders");
    expect(screen.queryByText("No Reminders Yet")).toBeNull();
    expect(screen.queryByLabelText("Clear all")).toBeNull();
    expect(mocked.getAllReminders).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByText("Try again"));
    await screen.findByText("Pills");
    expect(mocked.getAllReminders).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("reminders-error")).toBeNull();
    consoleError.mockRestore();
  });
});
