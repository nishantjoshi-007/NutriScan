import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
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

type Screen = Awaited<ReturnType<typeof render>>;

function weightField(screen: Screen) {
  return screen.getByPlaceholderText("Enter the weight of your food");
}

/** Flip the auto-estimate Switch (a native Switch fires `valueChange`, not `press`). */
async function flipAuto(screen: Screen) {
  const toggle = screen.getByRole("switch");
  await fireEvent(toggle, "valueChange", !toggle.props.value);
}

async function renderScreen() {
  const navigation = { navigate: jest.fn(), goBack: jest.fn() } as any;
  const route = { params: { imageUri: "file:///p.jpg" } } as any;
  const screen = await render(<WeightInputScreen navigation={navigation} route={route} />);
  return { screen, navigation };
}

describe("<WeightInputScreen /> auto-estimate toggle", () => {
  beforeEach(() => {
    mockEstimateWeightFromImage.mockReset();
    mockEstimateWeightFromImage.mockResolvedValue(estimate);
  });

  test("estimates once on mount and shows the AI weight", async () => {
    const { screen } = await renderScreen();

    await waitFor(() => expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1));
    expect(mockEstimateWeightFromImage).toHaveBeenCalledWith("file:///p.jpg");
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));
    expect(screen.getByText("Detected: Apple")).toBeTruthy();
    expect(screen.getByText("Confidence: 85% confidence")).toBeTruthy();
    expect(screen.getByText("Medium apple.")).toBeTruthy();
  });

  test("Continue sends Results only the source, weight and photo", async () => {
    const { screen, navigation } = await renderScreen();
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));

    await fireEvent.press(screen.getByLabelText("Continue"));

    expect(navigation.navigate).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).toHaveBeenCalledWith("Results", {
      source: "camera",
      weight: 182,
      imageUri: "file:///p.jpg",
    });
  });

  test("toggling auto off then on reuses the cached estimate instead of calling Gemini again", async () => {
    const { screen } = await renderScreen();
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));

    await flipAuto(screen);
    await flipAuto(screen);

    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));
    expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1);
  });

  test("manual weight survives toggling: off shows what was typed, on restores the estimate", async () => {
    const { screen } = await renderScreen();
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));

    await flipAuto(screen); // auto off
    expect(weightField(screen).props.value).toBe("");

    await fireEvent.changeText(weightField(screen), "150");
    expect(weightField(screen).props.value).toBe("150");

    await flipAuto(screen); // auto on
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));

    await flipAuto(screen); // auto off again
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
    const { screen } = await renderScreen();
    await waitFor(() => expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1));

    await flipAuto(screen); // auto off while the request is pending
    await fireEvent.changeText(weightField(screen), "90");
    await act(async () => {
      resolveEstimate(estimate);
    });

    await waitFor(() => expect(screen.queryByText("Analyzing image with AI and estimating weight...")).toBeNull());
    expect(weightField(screen).props.value).toBe("90");

    // Turning auto back on restores the (now cached) estimate without another call.
    await flipAuto(screen);
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));
    expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1);
  });
});
