import React from "react";
import { Linking } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import RemindersScreen from "../RemindersScreen";
import reminderService from "../../services/reminderService";
import type { Reminder } from "../../types/reminder";
import type { ScreenProps } from "../../types/navigation";

jest.mock("../../services/reminderService", () => ({
  __esModule: true,
  default: {
    getAllReminders: jest.fn(),
    updateReminder: jest.fn(),
    getPermissionStatus: jest.fn(),
    scheduleMissingNotifications: jest.fn(),
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@react-navigation/native", () => {
  const ReactActual = jest.requireActual<typeof import("react")>("react");
  return {
    useFocusEffect: (cb: () => void | (() => void)) => ReactActual.useEffect(cb, [cb]),
  };
});
jest.mock("expo-haptics", () => ({
  __esModule: true,
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light" },
}));

const service = reminderService as jest.Mocked<typeof reminderService>;

const makeProps = () => {
  const navigation = { goBack: jest.fn(), navigate: jest.fn() };
  const props = {
    navigation,
    route: { key: "Reminders", name: "Reminders", params: undefined },
  } as unknown as ScreenProps<"Reminders">;
  return { props, navigation };
};

const reminder = (overrides: Partial<Reminder>): Reminder => ({
  id: "r",
  title: "Pills",
  category: "medicine",
  dateTime: new Date(2026, 9, 5, 8, 0).toISOString(),
  repeat: "daily",
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

// 2026-10-08 is a Thursday.
const amlodipine = reminder({ id: "r1", title: "Amlodipine 5 mg", dateTime: new Date(2026, 9, 5, 8, 0).toISOString() });
const water = reminder({
  id: "r2",
  title: "One cup of water (150 ml)",
  category: "hydration",
  dateTime: new Date(2026, 9, 5, 15, 30).toISOString(),
  enabled: false,
});
const dietitian = reminder({
  id: "r3",
  title: "Call with the dietitian",
  category: "doctor",
  dateTime: new Date(2026, 9, 8, 17, 30).toISOString(),
  repeat: "weekly",
});
const sevelamer = reminder({
  id: "r4",
  title: "Sevelamer 800 mg, with breakfast",
  dateTime: new Date(2026, 9, 1, 7, 30).toISOString(),
});

beforeEach(async () => {
  jest.clearAllMocks();
  service.getAllReminders.mockResolvedValue([amlodipine, water, dietitian, sevelamer]);
  service.getPermissionStatus.mockResolvedValue({ granted: true, canAskAgain: true });
  service.scheduleMissingNotifications.mockResolvedValue(0);
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<RemindersScreen />", () => {
  test("shows a skeleton with a status line while reading, then the list", async () => {
    let resolve: (value: Reminder[]) => void = () => {};
    service.getAllReminders.mockReturnValue(new Promise((r) => (resolve = r)));
    const { props } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);

    expect(screen.getByTestId("reminders-loading")).toBeTruthy();
    expect(screen.getByText("Loading reminders…")).toBeTruthy();
    expect(screen.getByText("Reminders")).toBeTruthy();
    expect(screen.getByText("They ring on this phone, even without a connection.")).toBeTruthy();

    await act(async () => resolve([amlodipine]));
    expect(await screen.findByText("Amlodipine 5 mg")).toBeTruthy();
    expect(screen.queryByTestId("reminders-loading")).toBeNull();
  });

  test("groups by time of day, sorted by clock time, with time and repeat in the caption", async () => {
    const { props } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);
    await screen.findByText("Amlodipine 5 mg");

    expect(screen.getByText("Morning")).toBeTruthy();
    expect(screen.getByText("Afternoon")).toBeTruthy();
    expect(screen.getByText("Evening")).toBeTruthy();

    const morning = screen.getByTestId("reminders-group-morning");
    const titles = screen
      .getAllByText(/Sevelamer 800 mg, with breakfast|Amlodipine 5 mg/)
      .map((node) => node.props.children);
    expect(titles).toEqual(["Sevelamer 800 mg, with breakfast", "Amlodipine 5 mg"]);
    expect(morning).toBeTruthy();

    expect(screen.getByText("08:00 · Every day")).toBeTruthy();
    expect(screen.getByText("17:30 · Every Thursday")).toBeTruthy();
    // The off state is in words as well as on the switch.
    expect(screen.getByText("15:30 · Every day · Off")).toBeTruthy();
    expect(screen.getByTestId("reminders-add")).toBeTruthy();
  });

  test("rows and switches are labelled; the switch reports its state", async () => {
    const { props } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);
    await screen.findByText("Amlodipine 5 mg");

    const onSwitch = screen.getByTestId("reminder-toggle-r1");
    expect(onSwitch.props.accessibilityRole).toBe("switch");
    expect(onSwitch.props.accessibilityLabel).toBe("Amlodipine 5 mg");
    expect(onSwitch.props.accessibilityState).toEqual({ checked: true, disabled: false });
    expect(screen.getByTestId("reminder-toggle-r2").props.accessibilityState.checked).toBe(false);

    const row = screen.getByTestId("reminder-row-r2");
    expect(row.props.accessibilityRole).toBe("button");
    expect(row.props.accessibilityLabel).toBe("One cup of water (150 ml), 15:30, Every day, Off");
    expect(row.props.accessibilityHint).toBe("Opens the reminder to change it");
    expect(screen.getByRole("header", { name: "Reminders" })).toBeTruthy();
    expect(screen.getByRole("header", { name: "Morning" })).toBeTruthy();
  });

  test("tapping a row opens the sheet with its id; Add reminder opens an empty sheet", async () => {
    const { props, navigation } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);
    await screen.findByText("Amlodipine 5 mg");

    await fireEvent.press(screen.getByTestId("reminder-row-r3"));
    expect(navigation.navigate).toHaveBeenCalledWith("AddReminder", { reminderId: "r3" });

    await fireEvent.press(screen.getByTestId("reminders-add"));
    expect(navigation.navigate).toHaveBeenLastCalledWith("AddReminder");
  });

  test("a toggle flips at once and keeps the saved reminder", async () => {
    let finish: (value: Reminder) => void = () => {};
    service.updateReminder.mockReturnValue(new Promise((r) => (finish = r)));
    const { props } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);
    await screen.findByText("Amlodipine 5 mg");

    await fireEvent.press(screen.getByTestId("reminder-toggle-r1"));
    expect(service.updateReminder).toHaveBeenCalledWith("r1", { enabled: false });
    expect(screen.getByTestId("reminder-toggle-r1").props.accessibilityState.checked).toBe(false);
    expect(screen.getByText("08:00 · Every day · Off")).toBeTruthy();

    await act(async () => finish({ ...amlodipine, enabled: false }));
    expect(screen.getByTestId("reminder-toggle-r1").props.accessibilityState.checked).toBe(false);
    expect(screen.queryByTestId("reminders-toggle-failed")).toBeNull();
  });

  test("a failed toggle rolls back and says so in a danger notice", async () => {
    service.updateReminder.mockRejectedValue(new Error("disk full"));
    const { props } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);
    await screen.findByText("Amlodipine 5 mg");

    await fireEvent.press(screen.getByTestId("reminder-toggle-r2"));
    await waitFor(() => expect(screen.getByTestId("reminders-toggle-failed")).toBeTruthy());
    expect(screen.getByText("The reminder could not be changed. Try again.")).toBeTruthy();
    expect(screen.getByTestId("reminder-toggle-r2").props.accessibilityState.checked).toBe(false);
    expect(screen.getByText("15:30 · Every day · Off")).toBeTruthy();
  });

  test("an empty list shows one sentence and one action, and no footer button", async () => {
    service.getAllReminders.mockResolvedValue([]);
    const { props, navigation } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);

    expect(await screen.findByText("No reminders yet")).toBeTruthy();
    expect(screen.getByText("Add one for a medicine, a cup of water, a test or a doctor visit.")).toBeTruthy();
    expect(screen.queryByTestId("reminders-add")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Add reminder"));
    expect(navigation.navigate).toHaveBeenCalledWith("AddReminder");
  });

  test("a storage failure shows the error with Try again and Back, never the empty state", async () => {
    service.getAllReminders.mockRejectedValueOnce(new Error("corrupt"));
    const { props, navigation } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);

    expect(await screen.findByText("Reminders could not be read from this phone’s storage.")).toBeTruthy();
    expect(screen.queryByText("No reminders yet")).toBeNull();

    // The header's Back pill and the error state's Back button both leave the screen.
    const backs = screen.getAllByLabelText("Back");
    expect(backs).toHaveLength(2);
    await fireEvent.press(backs[1]);
    expect(navigation.goBack).toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByText("Amlodipine 5 mg")).toBeTruthy();
    expect(service.getAllReminders).toHaveBeenCalledTimes(2);
  });

  test("notifications off: a warning notice with Open settings; nothing is prompted", async () => {
    service.getPermissionStatus.mockResolvedValue({ granted: false, canAskAgain: false });
    const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
    const { props } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);

    expect(
      await screen.findByText("Notifications are off for NutriScan, so these reminders will not ring.")
    ).toBeTruthy();
    expect(service.scheduleMissingNotifications).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Open settings"));
    expect(openSettings).toHaveBeenCalled();
  });

  test("notifications allowed: no notice, and reminders waiting for permission are scheduled", async () => {
    const { props } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);
    await screen.findByText("Amlodipine 5 mg");

    expect(screen.queryByTestId("reminders-permission")).toBeNull();
    expect(service.scheduleMissingNotifications).toHaveBeenCalledTimes(1);
  });

  test("Gujarati: title, groups, captions and the off word", async () => {
    await i18n.changeLanguage("gu");
    const { props } = makeProps();
    const screen = await render(<RemindersScreen {...props} />);
    await screen.findByText("Amlodipine 5 mg");

    expect(screen.getByText("રિમાઇન્ડર")).toBeTruthy();
    expect(screen.getByText("આ ફોન પર વાગે છે, કનેક્શન વગર પણ.")).toBeTruthy();
    expect(screen.getByText("સવાર")).toBeTruthy();
    expect(screen.getByText("બપોર")).toBeTruthy();
    expect(screen.getByText("સાંજ")).toBeTruthy();
    expect(screen.getByText("08:00 · દરરોજ")).toBeTruthy();
    expect(screen.getByText("15:30 · દરરોજ · બંધ")).toBeTruthy();
    expect(screen.getByText("17:30 · દર ગુરુવારે")).toBeTruthy();
    expect(screen.getByLabelText("રિમાઇન્ડર ઉમેરો")).toBeTruthy();
  });
});
