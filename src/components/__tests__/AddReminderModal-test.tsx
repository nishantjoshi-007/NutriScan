import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import "../../i18n/i18n";
import AddReminderModal from "../AddReminderModal";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@react-native-community/datetimepicker", () => ({
  __esModule: true,
  default: () => null,
}));

const noop = () => {};

describe("<AddReminderModal />", () => {
  test("renders the form when visible and nothing when hidden", async () => {
    const hidden = await render(<AddReminderModal visible={false} onClose={noop} onSave={noop} />);
    expect(hidden.queryByText("Add Reminder")).toBeNull();

    const shown = await render(<AddReminderModal visible onClose={noop} onSave={noop} />);
    shown.getByText("Add Reminder");
    shown.getByLabelText("Close");
    shown.getByTestId("reminder-title");
    shown.getByTestId("reminder-notes");
  });

  test("Save is disabled until a title is typed", async () => {
    const screen = await render(<AddReminderModal visible onClose={noop} onSave={noop} />);
    const save = screen.getByTestId("reminder-save");
    expect(save.props.accessibilityState.disabled).toBe(true);

    await fireEvent.changeText(screen.getByTestId("reminder-title"), "   ");
    expect(screen.getByTestId("reminder-save").props.accessibilityState.disabled).toBe(true);

    await fireEvent.changeText(screen.getByTestId("reminder-title"), "Take pills");
    expect(screen.getByTestId("reminder-save").props.accessibilityState.disabled).toBe(false);
  });

  test("pressing Save twice while the first save is pending calls onSave once", async () => {
    const onSave = jest.fn(() => new Promise<void>(() => {}));
    const screen = await render(<AddReminderModal visible onClose={noop} onSave={onSave} />);

    await fireEvent.changeText(screen.getByTestId("reminder-title"), "Take pills");
    await fireEvent.press(screen.getByTestId("reminder-save"));
    await fireEvent.press(screen.getByTestId("reminder-save"));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Take pills", category: "medicine", repeat: "none", notes: undefined })
    );
    expect(screen.getByTestId("reminder-save").props.accessibilityState).toEqual({ disabled: true, busy: true });
  });

  test("category chips expose their selection state", async () => {
    const screen = await render(<AddReminderModal visible onClose={noop} onSave={noop} />);

    expect(screen.getByTestId("reminder-category-medicine").props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId("reminder-category-doctor").props.accessibilityState.selected).toBe(false);

    await fireEvent.press(screen.getByTestId("reminder-category-doctor"));
    expect(screen.getByTestId("reminder-category-doctor").props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId("reminder-category-medicine").props.accessibilityState.selected).toBe(false);
  });

  test("twice-weekly shows the weekday hint and editing pre-fills the form", async () => {
    const screen = await render(<AddReminderModal visible onClose={noop} onSave={noop} />);
    await fireEvent.press(screen.getByTestId("reminder-repeat-twice_weekly"));
    screen.getByText(/^Repeats every /);

    const editing = await render(
      <AddReminderModal
        visible
        onClose={noop}
        onSave={noop}
        editingReminder={{
          id: "r1",
          title: "Lab visit",
          category: "labTest",
          dateTime: new Date(2026, 9, 5, 9, 0).toISOString(),
          repeat: "weekly",
          enabled: true,
          createdAt: 1,
          updatedAt: 1,
        }}
      />
    );
    editing.getByText("Edit Reminder");
    expect(editing.getByTestId("reminder-title").props.value).toBe("Lab visit");
    expect(editing.getByTestId("reminder-category-labTest").props.accessibilityState.selected).toBe(true);
    expect(editing.getByTestId("reminder-repeat-weekly").props.accessibilityState.selected).toBe(true);
  });
});
