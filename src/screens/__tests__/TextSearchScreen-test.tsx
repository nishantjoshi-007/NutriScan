import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import "../../i18n/i18n";
import TextSearchScreen from "../TextSearchScreen";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

async function renderScreen() {
  const navigation = { navigate: jest.fn(), goBack: jest.fn() } as any;
  const route = { params: undefined } as any;
  const screen = await render(<TextSearchScreen navigation={navigation} route={route} />);
  return { screen, navigation };
}

describe("<TextSearchScreen />", () => {
  test("an invalid weight shows the validation error and does not navigate", async () => {
    const { screen, navigation } = await renderScreen();

    await fireEvent.changeText(screen.getByTestId("food-description-input"), "rice");
    // Letters are stripped while typing, so a lone "." is the way to get a non-numeric value through.
    await fireEvent.changeText(screen.getByTestId("weight-input"), ".");
    await fireEvent.press(screen.getByTestId("analyze-button"));

    expect(screen.getByText("Enter a weight in grams.")).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  test("a valid description and weight navigate to Results with only the analysis inputs", async () => {
    const { screen, navigation } = await renderScreen();

    await fireEvent.changeText(screen.getByTestId("food-description-input"), "rice");
    await fireEvent.changeText(screen.getByTestId("weight-input"), "150");
    await fireEvent.press(screen.getByTestId("analyze-button"));

    expect(navigation.navigate).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).toHaveBeenCalledWith("Results", { source: "text", weight: 150, searchText: "rice" });
  });

  test("an empty description blocks the button and a quick suggestion fills it", async () => {
    const { screen, navigation } = await renderScreen();

    const button = screen.getByTestId("analyze-button");
    expect(button.props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(screen.getByTestId("quick-rice"));
    expect(screen.getByTestId("food-description-input").props.value).toBe("Rice");

    await fireEvent.press(button);
    expect(navigation.navigate).toHaveBeenCalledWith("Results", { source: "text", weight: 100, searchText: "Rice" });
  });
});
