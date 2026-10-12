import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import AddFoodModal from "../AddFoodModal";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

let mockOnline = true;
jest.mock("../../network/NetworkProvider", () => ({
  useIsOnline: () => mockOnline,
}));

const noop = () => {};

describe("<AddFoodModal />", () => {
  const changeLanguage = (lng: string) =>
    act(async () => {
      await i18n.changeLanguage(lng);
    });

  afterEach(() => {
    mockOnline = true;
    return changeLanguage("en");
  });

  test("unit labels come from i18n, not hardcoded English", async () => {
    const screen = await render(<AddFoodModal visible onClose={noop} onSubmit={noop} />);

    // Grams shows as the selected unit chip and as the amount field's adornment.
    expect(screen.getAllByText(i18n.t("addFoodModal.units.grams")).length).toBeGreaterThan(0);
    expect(screen.getByTestId("add-food-unit-g").props.accessibilityState.selected).toBe(true);
    expect(screen.getByText(i18n.t("addFoodModal.units.pieces"))).toBeTruthy();
    expect(screen.getByText(i18n.t("weight.quick.medium"))).toBeTruthy();

    await changeLanguage("gu");
    await screen.rerender(<AddFoodModal visible onClose={noop} onSubmit={noop} />);
    expect(screen.getAllByText("ગ્રામ (g)").length).toBeGreaterThan(0);
    expect(screen.getByText("ટુકડા")).toBeTruthy();
    expect(screen.queryByText("Grams (g)")).toBeNull();
    expect(screen.queryByText("Pieces")).toBeNull();
    expect(screen.queryByText("(Optional)")).toBeNull();
  });

  test("rejects an invalid gram weight with the shared error text and does not submit", async () => {
    const onSubmit = jest.fn();
    const screen = await render(<AddFoodModal visible onClose={noop} onSubmit={onSubmit} />);

    await fireEvent.changeText(screen.getByTestId("add-food-description"), "Boiled rice");
    await fireEvent.changeText(screen.getByTestId("add-food-amount"), ".");
    await fireEvent.press(screen.getByTestId("add-food-submit"));

    expect(screen.getByText("Enter a weight in grams.")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId("add-food-amount"), "0");
    await fireEvent.press(screen.getByTestId("add-food-submit"));
    expect(screen.getByText("Weight must be at least 1 g.")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test("submits grams for a valid weight and passes other units through unconverted", async () => {
    const onSubmit = jest.fn();
    const screen = await render(<AddFoodModal visible onClose={noop} onSubmit={onSubmit} />);

    await fireEvent.changeText(screen.getByTestId("add-food-description"), "Boiled rice");
    await fireEvent.press(screen.getByText(i18n.t("weight.quick.large")));
    await fireEvent.press(screen.getByTestId("add-food-submit"));
    expect(onSubmit).toHaveBeenLastCalledWith("Boiled rice", 150, "g");

    await fireEvent.press(screen.getByTestId("add-food-unit-cup"));
    expect(screen.getByTestId("add-food-unit-cup").props.accessibilityState.selected).toBe(true);
    await fireEvent.changeText(screen.getByTestId("add-food-amount"), "2");
    await fireEvent.press(screen.getByTestId("add-food-submit"));
    expect(onSubmit).toHaveBeenLastCalledWith("Boiled rice", 2, "cup");
  });

  test("quick suggestions append to the description; submit is disabled while empty or loading", async () => {
    const onSubmit = jest.fn();
    const screen = await render(<AddFoodModal visible onClose={noop} onSubmit={onSubmit} />);

    expect(screen.getByTestId("add-food-submit").props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId("add-food-suggestion-Rice"));
    await fireEvent.press(screen.getByTestId("add-food-suggestion-Dal"));
    expect(screen.getByTestId("add-food-description").props.value).toBe("Rice, Dal");
    expect(screen.getByTestId("add-food-submit").props.accessibilityState.disabled).toBe(false);

    await screen.rerender(<AddFoodModal visible onClose={noop} onSubmit={onSubmit} loading />);
    await fireEvent.press(screen.getByTestId("add-food-submit"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test("close control is labelled and calls onClose", async () => {
    const onClose = jest.fn();
    const screen = await render(<AddFoodModal visible onClose={onClose} onSubmit={noop} />);
    const close = screen.getByTestId("add-food-close");
    expect(close.props.accessibilityLabel).toBe(i18n.t("common.close"));
    await fireEvent.press(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("reopening after close shows an empty form", async () => {
    const screen = await render(<AddFoodModal visible onClose={noop} onSubmit={noop} />);

    await fireEvent.changeText(screen.getByTestId("add-food-description"), "Dal");
    await fireEvent.changeText(screen.getByTestId("add-food-amount"), "250");
    expect(screen.getByTestId("add-food-description").props.value).toBe("Dal");

    await screen.rerender(<AddFoodModal visible={false} onClose={noop} onSubmit={noop} />);
    expect(screen.queryByTestId("add-food-description")).toBeNull();

    await screen.rerender(<AddFoodModal visible onClose={noop} onSubmit={noop} />);
    expect(screen.getByTestId("add-food-description").props.value).toBe("");
    expect(screen.getByTestId("add-food-amount").props.value).toBe("100");
  });

  test("offline: the form stays editable but submit is disabled and says why", async () => {
    mockOnline = false;
    const onSubmit = jest.fn();
    const screen = await render(<AddFoodModal visible onClose={noop} onSubmit={onSubmit} />);

    expect(screen.getByTestId("add-food-offline")).toBeTruthy();
    expect(screen.getByText(i18n.t("common.offlineAction"))).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId("add-food-description"), "Boiled rice");
    await fireEvent.changeText(screen.getByTestId("add-food-amount"), "150");
    expect(screen.getByTestId("add-food-description").props.value).toBe("Boiled rice");
    expect(screen.getByTestId("add-food-amount").props.value).toBe("150");
    expect(screen.getByTestId("add-food-submit").props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(screen.getByTestId("add-food-submit"));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.queryByTestId("add-food-error")).toBeNull();
  });

  test("renders the submit error from the screen inside the sheet", async () => {
    const screen = await render(<AddFoodModal visible onClose={noop} onSubmit={noop} error={null} />);
    expect(screen.queryByTestId("add-food-error")).toBeNull();
    expect(screen.queryByTestId("add-food-offline")).toBeNull();

    await screen.rerender(<AddFoodModal visible onClose={noop} onSubmit={noop} error="Too many requests right now." />);
    expect(screen.getByTestId("add-food-error")).toBeTruthy();
    expect(screen.getByText("Too many requests right now.")).toBeTruthy();
    // The form is still there behind the notice.
    expect(screen.getByTestId("add-food-description")).toBeTruthy();
  });
});
