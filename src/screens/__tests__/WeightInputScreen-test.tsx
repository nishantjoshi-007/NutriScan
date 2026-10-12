import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import * as eva from "@ui-kitten/eva";
import { ApplicationProvider } from "@ui-kitten/components";
import "../../i18n/i18n";
import WeightInputScreen from "../WeightInputScreen";

const mockEstimateWeightFromImage = jest.fn();

jest.mock("../../services/geminiService", () => ({
  __esModule: true,
  default: { estimateWeightFromImage: (...args: unknown[]) => mockEstimateWeightFromImage(...args) },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

const estimate = { weight: 182, confidence: 0.85, detectedFood: "Apple", reasoning: "Medium apple." };

// UI Kitten namespaces testIDs (`@weight-input/input`), so find the field by its placeholder.
function weightField(screen: Awaited<ReturnType<typeof render>>) {
  return screen.getByPlaceholderText("Enter the weight of your food");
}

function renderScreen() {
  const navigation = { navigate: jest.fn(), goBack: jest.fn() } as any;
  const route = { params: { imageUri: "file:///p.jpg" } } as any;
  return render(
    <ApplicationProvider {...eva} theme={eva.light}>
      <WeightInputScreen navigation={navigation} route={route} />
    </ApplicationProvider>
  );
}

describe("<WeightInputScreen /> auto-estimate toggle", () => {
  beforeEach(() => {
    mockEstimateWeightFromImage.mockReset();
    mockEstimateWeightFromImage.mockResolvedValue(estimate);
  });

  test("estimates once on mount and shows the AI weight", async () => {
    const screen = await renderScreen();

    await waitFor(() => expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1));
    expect(mockEstimateWeightFromImage).toHaveBeenCalledWith("file:///p.jpg");
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));
    expect(screen.getByText("Detected: Apple")).toBeTruthy();
    expect(screen.getByText("Medium apple.")).toBeTruthy();
  });

  test("toggling auto off then on reuses the cached estimate instead of calling Gemini again", async () => {
    const screen = await renderScreen();
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));

    const toggle = screen.getByRole("switch");
    await fireEvent.press(toggle);
    await fireEvent.press(toggle);

    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));
    expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1);
  });

  test("manual weight survives toggling: off shows what was typed, on restores the estimate", async () => {
    const screen = await renderScreen();
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));

    const toggle = screen.getByRole("switch");
    await fireEvent.press(toggle); // auto off
    expect(weightField(screen).props.value).toBe("");

    await fireEvent.changeText(weightField(screen), "150");
    expect(weightField(screen).props.value).toBe("150");

    await fireEvent.press(toggle); // auto on
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));

    await fireEvent.press(toggle); // auto off again
    expect(weightField(screen).props.value).toBe("150");
    expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1);
  });

  test("ignores an in-flight result if auto was turned off before it resolved", async () => {
    let resolveEstimate: (value: typeof estimate) => void = () => {};
    mockEstimateWeightFromImage.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveEstimate = resolve;
        })
    );
    const screen = await renderScreen();
    await waitFor(() => expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1));

    await fireEvent.press(screen.getByRole("switch")); // auto off while the request is pending
    await fireEvent.changeText(weightField(screen), "90");
    await act(async () => {
      resolveEstimate(estimate);
    });

    await waitFor(() => expect(screen.queryByText("Analyzing image with AI and estimating weight...")).toBeNull());
    expect(weightField(screen).props.value).toBe("90");

    // Turning auto back on restores the (now cached) estimate without another call.
    await fireEvent.press(screen.getByRole("switch"));
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));
    expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1);
  });
});
