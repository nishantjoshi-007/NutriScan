import React from "react";
import { render } from "@testing-library/react-native";
import "../../i18n/i18n";
import RemindersScreen from "../RemindersScreen";
import reminderService from "../../services/reminderService";

jest.mock("../../services/reminderService", () => ({
  __esModule: true,
  default: {
    getAllReminders: jest.fn().mockResolvedValue([]),
    groupRemindersByDate: jest.fn().mockReturnValue([]),
    requestPermissions: jest.fn().mockResolvedValue({ granted: true, canAskAgain: true }),
    formatTime: jest.fn().mockReturnValue(""),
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
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => true }),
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

describe("<RemindersScreen />", () => {
  test("loads reminders on focus but does not ask for notification permission", async () => {
    const screen = await render(<RemindersScreen />);

    await screen.findByText("No Reminders Yet");
    expect(reminderService.getAllReminders).toHaveBeenCalled();
    expect(reminderService.requestPermissions).not.toHaveBeenCalled();
  });
});
