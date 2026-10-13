import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import "../../i18n/i18n";
import {
  AppText,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingState,
  Notice,
  ScreenHeader,
} from "../ui";
import { lightTheme } from "../../theme/theme";
import { typography } from "../../theme/tokens";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe("ui kit", () => {
  test("Button exposes label, disabled and busy state; loading swallows presses", async () => {
    const onPress = jest.fn();
    const screen = await render(<Button label="Analyse" onPress={onPress} loading />);
    const btn = screen.getByRole("button");
    expect(btn.props.accessibilityLabel).toBe("Analyse");
    expect(btn.props.accessibilityState).toEqual({ disabled: true, busy: true });
    await fireEvent.press(btn);
    expect(onPress).not.toHaveBeenCalled();
  });

  test("IconButton requires an accessibility label and ScreenHeader names the back control", async () => {
    const onBack = jest.fn();
    const screen = await render(
      <ScreenHeader
        title="Reminders"
        onBack={onBack}
        rightIcon={{ symbol: "plus", label: "Add reminder", onPress: () => {} }}
      />
    );
    screen.getByText("Reminders");
    await fireEvent.press(screen.getByLabelText("Back"));
    expect(onBack).toHaveBeenCalled();
    screen.getByLabelText("Add reminder");
    await render(<IconButton symbol="close" accessibilityLabel="Close" />);
  });

  test("Chip reports selection; Input shows an alert-role error", async () => {
    const chip = await render(<Chip label="Low sodium" selected />);
    expect(chip.getByRole("button").props.accessibilityState.selected).toBe(true);
    const input = await render(<Input label="Weight" error="Enter a weight in grams." />);
    expect(input.getByRole("alert").props.children).toBe("Enter a weight in grams.");
  });

  test("states render their copy", async () => {
    const loading = await render(<LoadingState title="Analysing" subtitle="A moment" />);
    loading.getByText("Analysing");
    const empty = await render(
      <EmptyState title="Nothing yet" subtitle="Add one" action={{ label: "Add", onPress: () => {} }} />
    );
    empty.getByText("Nothing yet");
    empty.getByLabelText("Add");
    const err = await render(<ErrorState message="Boom" onRetry={() => {}} />);
    err.getByText("Boom");
    err.getByLabelText("Try again");
    const inline = await render(<ErrorState inline title="Scans" message="Nope" onBack={() => {}} />);
    inline.getByText("Scans");
    inline.getByLabelText("Back");
  });

  test("Notice renders tone copy with actions and is announced when it is a warning", async () => {
    const onPress = jest.fn();
    const notice = await render(
      <Notice tone="warning" title="Offline" message="Needs a connection" actions={[{ label: "Retry", onPress }]} />
    );
    notice.getByText("Offline");
    notice.getByText("Needs a connection");
    notice.getByRole("alert");
    await fireEvent.press(notice.getByLabelText("Retry"));
    expect(onPress).toHaveBeenCalledTimes(1);
    const info = await render(<Notice message="FYI" />);
    expect(info.queryByRole("alert")).toBeNull();
  });

  test("AppText uses the type scale and semantic colours; Card tone tints", async () => {
    const screen = await render(
      <Card tone="warning" testID="card">
        <AppText variant="caption" color="inkSecondary">
          hint
        </AppText>
      </Card>
    );
    const flat = Object.assign({}, ...[screen.getByTestId("card").props.style].flat(Infinity).filter(Boolean));
    expect(flat.backgroundColor).toBe(lightTheme.colors.warningSoft);
    const text = screen.getByText("hint");
    const tflat = Object.assign({}, ...[text.props.style].flat(Infinity).filter(Boolean));
    expect(tflat.fontSize).toBe(typography.caption.fontSize);
    expect(tflat.color).toBe(lightTheme.colors.inkSecondary);
  });
});
