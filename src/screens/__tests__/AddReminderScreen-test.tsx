import React from "react";
import { Alert, Platform } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import AddReminderScreen from "../AddReminderScreen";
import reminderService from "../../services/reminderService";
import { lightTheme } from "../../theme/theme";
import type { Reminder } from "../../types/reminder";
import type { ScreenProps } from "../../types/navigation";

/** Latest props per picker mode ("time" / "date"), so tests can read them and pick a value. */
const mockPickers: Record<string, Record<string, any>> = {};

jest.mock("@expo/ui/community/datetime-picker", () => {
  const ReactModule = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  function DateTimePicker(props: Record<string, any>) {
    mockPickers[props.mode] = props;
    return ReactModule.createElement(View, { testID: `picker-${props.mode}` });
  }
  return { __esModule: true, default: DateTimePicker, DateTimePicker };
});
jest.mock("../../services/reminderService", () => ({
  __esModule: true,
  default: {
    getReminder: jest.fn(),
    addReminder: jest.fn(),
    updateReminder: jest.fn(),
    deleteReminder: jest.fn(),
    requestPermissions: jest.fn(),
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-haptics", () => ({
  __esModule: true,
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light" },
}));

const service = reminderService as jest.Mocked<typeof reminderService>;

function makeProps(reminderId?: string) {
  const navigation = { goBack: jest.fn(), navigate: jest.fn() };
  const props = {
    navigation,
    route: { key: "AddReminder", name: "AddReminder", params: reminderId ? { reminderId } : undefined },
  } as unknown as ScreenProps<"AddReminder">;
  return { props, navigation };
}

// 2026-10-08 is a Thursday.
const dietitian: Reminder = {
  id: "r3",
  title: "Call with the dietitian",
  category: "doctor",
  dateTime: new Date(2026, 9, 8, 17, 30).toISOString(),
  repeat: "weekly",
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
};

const todayAt = (h: number, m: number) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
};

beforeEach(async () => {
  jest.clearAllMocks();
  for (const key of Object.keys(mockPickers)) delete mockPickers[key];
  service.requestPermissions.mockResolvedValue({ granted: true, canAskAgain: true });
  service.addReminder.mockImplementation(async (data) => ({ ...dietitian, ...data, id: "new" }));
  service.updateReminder.mockImplementation(async (id, data) => ({ ...dietitian, ...data, id }));
  service.deleteReminder.mockResolvedValue(true);
  service.getReminder.mockResolvedValue(dietitian);
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<AddReminderScreen /> adding", () => {
  test("starts empty: medicine, 09:00, every day, no Delete", async () => {
    const { props } = makeProps();
    const screen = await render(<AddReminderScreen {...props} />);

    expect(screen.getByRole("header", { name: "Add reminder" })).toBeTruthy();
    expect(screen.getByTestId("reminder-title").props.value).toBe("");
    expect(screen.getByPlaceholderText("For example, Sevelamer 800 mg")).toBeTruthy();
    expect(screen.getByTestId("reminder-kind-medicine").props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId("reminder-kind-hydration").props.accessibilityState.checked).toBe(false);
    expect(screen.getByTestId("reminder-repeat-daily").props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId("reminder-schedule").props.children).toBe("Every day · 09:00");
    expect(screen.queryByTestId("reminder-delete")).toBeNull();
    // Every day needs no date; the time picker alone.
    expect(screen.queryByTestId("picker-date")).toBeNull();
    expect(mockPickers.time.value.getHours()).toBe(9);
  });

  test("the time picker is the @expo/ui drop-in with the theme accent, locale and scheme (iOS compact)", async () => {
    const { props } = makeProps();
    await render(<AddReminderScreen {...props} />);

    expect(mockPickers.time).toMatchObject({
      mode: "time",
      display: "compact",
      accentColor: lightTheme.colors.accent,
      locale: "en-US",
      themeVariant: "light",
      is24Hour: true,
    });
  });

  test("save writes the reminder, asks for notifications first and closes the sheet", async () => {
    const { props, navigation } = makeProps();
    const screen = await render(<AddReminderScreen {...props} />);

    await fireEvent.changeText(screen.getByTestId("reminder-title"), "  One cup of water  ");
    await fireEvent.press(screen.getByTestId("reminder-kind-hydration"));
    await fireEvent.press(screen.getByTestId("reminder-repeat-weekly"));
    await act(async () => mockPickers.time.onValueChange({}, todayAt(10, 30)));
    expect(screen.getByTestId("picker-date")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("reminder-save"));

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(service.requestPermissions).toHaveBeenCalled();
    expect(service.addReminder).toHaveBeenCalledWith({
      title: "One cup of water",
      category: "hydration",
      dateTime: todayAt(10, 30).toISOString(),
      repeat: "weekly",
    });
  });

  test("a refused permission does not block the save", async () => {
    service.requestPermissions.mockResolvedValue({ granted: false, canAskAgain: false });
    const { props, navigation } = makeProps();
    const screen = await render(<AddReminderScreen {...props} />);

    await fireEvent.changeText(screen.getByTestId("reminder-title"), "Amlodipine 5 mg");
    await fireEvent.press(screen.getByTestId("reminder-save"));

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(service.addReminder).toHaveBeenCalledTimes(1);
  });

  test("validation: a missing title and a one-off time already gone are shown inline", async () => {
    const { props, navigation } = makeProps();
    const screen = await render(<AddReminderScreen {...props} />);

    await fireEvent.press(screen.getByTestId("reminder-save"));
    expect(screen.getByText("Write what the reminder is for.")).toBeTruthy();
    expect(screen.getByTestId("reminder-title-error").props.accessibilityRole).toBe("alert");
    expect(service.addReminder).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId("reminder-title"), "Blood test");
    await fireEvent.press(screen.getByTestId("reminder-repeat-none"));
    expect(screen.getByText("Day")).toBeTruthy();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    await act(async () => mockPickers.date.onValueChange({}, yesterday));
    await fireEvent.press(screen.getByTestId("reminder-save"));

    expect(screen.queryByText("Write what the reminder is for.")).toBeNull();
    expect(screen.getByText("Pick a time later than now.")).toBeTruthy();
    expect(service.addReminder).not.toHaveBeenCalled();
    expect(navigation.goBack).not.toHaveBeenCalled();

    // Changing the day clears the error until the next Save.
    await act(async () => mockPickers.date.onValueChange({}, new Date(Date.now() + 2 * 86_400_000)));
    expect(screen.queryByText("Pick a time later than now.")).toBeNull();
  });

  test("a failed save stays open with a danger notice", async () => {
    service.addReminder.mockRejectedValue(new Error("disk full"));
    const { props, navigation } = makeProps();
    const screen = await render(<AddReminderScreen {...props} />);

    await fireEvent.changeText(screen.getByTestId("reminder-title"), "Amlodipine 5 mg");
    await fireEvent.press(screen.getByTestId("reminder-save"));

    expect(await screen.findByText("The reminder could not be saved. Try again.")).toBeTruthy();
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  test("the close button leaves without saving", async () => {
    const { props, navigation } = makeProps();
    const screen = await render(<AddReminderScreen {...props} />);

    await fireEvent.press(screen.getByLabelText("Close"));
    expect(navigation.goBack).toHaveBeenCalled();
    expect(service.addReminder).not.toHaveBeenCalled();
  });
});

describe("<AddReminderScreen /> editing", () => {
  test("is prefilled from the stored reminder and saves through updateReminder", async () => {
    const { props, navigation } = makeProps("r3");
    const screen = await render(<AddReminderScreen {...props} />);

    expect(await screen.findByRole("header", { name: "Edit reminder" })).toBeTruthy();
    expect(service.getReminder).toHaveBeenCalledWith("r3");
    expect(screen.getByTestId("reminder-title").props.value).toBe("Call with the dietitian");
    expect(screen.getByTestId("reminder-kind-doctor").props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId("reminder-repeat-weekly").props.accessibilityState.selected).toBe(true);
    expect(screen.getByText("Starting")).toBeTruthy();
    expect(screen.getByTestId("reminder-schedule").props.children).toBe("Every Thursday · 17:30");
    expect(mockPickers.date.value.getDate()).toBe(8);

    await fireEvent.changeText(screen.getByTestId("reminder-title"), "Call with Dr Shah");
    await fireEvent.press(screen.getByTestId("reminder-save"));

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(service.updateReminder).toHaveBeenCalledWith("r3", {
      title: "Call with Dr Shah",
      category: "doctor",
      dateTime: new Date(2026, 9, 8, 17, 30).toISOString(),
      repeat: "weekly",
    });
    expect(service.addReminder).not.toHaveBeenCalled();
  });

  test("a kind outside the four is kept as a fifth choice", async () => {
    service.getReminder.mockResolvedValue({ ...dietitian, category: "exercise" });
    const { props } = makeProps("r3");
    const screen = await render(<AddReminderScreen {...props} />);

    expect((await screen.findByTestId("reminder-kind-exercise")).props.accessibilityState.checked).toBe(true);
    expect(screen.getByText("Exercise")).toBeTruthy();
  });

  test("Delete asks first; confirming deletes and closes", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const { props, navigation } = makeProps("r3");
    const screen = await render(<AddReminderScreen {...props} />);

    await fireEvent.press(await screen.findByTestId("reminder-delete"));
    expect(alert).toHaveBeenCalledWith(
      "Delete this reminder?",
      "“Call with the dietitian” will stop ringing and be removed from this phone.",
      expect.any(Array)
    );
    expect(service.deleteReminder).not.toHaveBeenCalled();

    const buttons = alert.mock.calls[0][2] as { text: string; style?: string; onPress?: () => void }[];
    expect(buttons.map((b) => b.text)).toEqual(["Cancel", "Delete"]);
    expect(buttons[1].style).toBe("destructive");
    await act(async () => buttons[1].onPress?.());

    expect(service.deleteReminder).toHaveBeenCalledWith("r3");
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
  });

  test("a failed delete stays open with a danger notice", async () => {
    service.deleteReminder.mockRejectedValue(new Error("disk full"));
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const { props, navigation } = makeProps("r3");
    const screen = await render(<AddReminderScreen {...props} />);

    await fireEvent.press(await screen.findByTestId("reminder-delete"));
    const buttons = alert.mock.calls[0][2] as { onPress?: () => void }[];
    await act(async () => buttons[1].onPress?.());

    expect(await screen.findByText("The reminder could not be deleted. Try again.")).toBeTruthy();
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  test("a reminder that is gone shows an error with Back; a read failure offers Try again", async () => {
    service.getReminder.mockResolvedValueOnce(null);
    const first = makeProps("gone");
    const missing = await render(<AddReminderScreen {...first.props} />);
    expect(await missing.findByText("This reminder is no longer on this phone.")).toBeTruthy();
    expect(missing.queryByLabelText("Try again")).toBeNull();
    await fireEvent.press(missing.getByLabelText("Back"));
    expect(first.navigation.goBack).toHaveBeenCalled();
    await missing.unmount();

    service.getReminder.mockRejectedValueOnce(new Error("corrupt"));
    const second = makeProps("r3");
    const failed = await render(<AddReminderScreen {...second.props} />);
    expect(await failed.findByText("Reminders could not be read from this phone’s storage.")).toBeTruthy();
    await fireEvent.press(failed.getByLabelText("Try again"));
    await waitFor(() => expect(service.getReminder).toHaveBeenCalledTimes(3));
    expect(await failed.findByRole("header", { name: "Edit reminder" })).toBeTruthy();
  });
});

describe("<AddReminderScreen /> Android and Gujarati", () => {
  test("Android: a pill shows the time and opens the Material dialog; picking a time closes it", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    const { props } = makeProps();
    const screen = await render(<AddReminderScreen {...props} />);

    expect(screen.queryByTestId("picker-time")).toBeNull();
    const pill = screen.getByTestId("reminder-time");
    expect(pill.props.accessibilityLabel).toBe("Time: 09:00");

    await fireEvent.press(pill);
    expect(mockPickers.time).toMatchObject({ presentation: "dialog", is24Hour: true });
    await act(async () => mockPickers.time.onValueChange({}, todayAt(21, 15)));

    expect(screen.queryByTestId("picker-time")).toBeNull();
    expect(screen.getByTestId("reminder-time").props.accessibilityLabel).toBe("Time: 21:15");
    expect(screen.getByText("21:15")).toBeTruthy();
  });

  test("Gujarati: labels, kinds, repeats, the picker locale and the error", async () => {
    await i18n.changeLanguage("gu");
    const { props } = makeProps();
    const screen = await render(<AddReminderScreen {...props} />);

    expect(screen.getByRole("header", { name: "રિમાઇન્ડર ઉમેરો" })).toBeTruthy();
    expect(screen.getByText("શેની યાદ અપાવવી")).toBeTruthy();
    expect(screen.getByText("પ્રકાર")).toBeTruthy();
    expect(screen.getByText("દવા")).toBeTruthy();
    expect(screen.getByText("ડૉક્ટરની મુલાકાત")).toBeTruthy();
    expect(screen.getByText("ક્યારે ફરી")).toBeTruthy();
    expect(screen.getByText("અઠવાડિયામાં બે વાર")).toBeTruthy();
    expect(mockPickers.time.locale).toBe("gu-IN");

    await fireEvent.press(screen.getByTestId("reminder-save"));
    expect(screen.getByText("સેવ કરો")).toBeTruthy();
    expect(screen.getByText("રિમાઇન્ડર શેના માટે છે તે લખો.")).toBeTruthy();
  });
});
