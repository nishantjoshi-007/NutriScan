import React from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import "../../i18n/i18n";
import WeightInputScreen from "../WeightInputScreen";

const mockEstimateWeightFromImage = jest.fn();
// Flipped per test; `rerender` after a flip simulates the device reconnecting.
let mockOnline = true;

jest.mock("../../network/NetworkProvider", () => ({
  __esModule: true,
  useIsOnline: () => mockOnline,
}));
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

const navigation = { navigate: jest.fn(), goBack: jest.fn() } as any;
const route = { params: { imageUri: "file:///p.jpg" } } as any;
const screenElement = () => <WeightInputScreen navigation={navigation} route={route} />;

async function renderScreen() {
  navigation.navigate.mockClear();
  const screen = await render(screenElement());
  return { screen, navigation };
}

describe("<WeightInputScreen /> auto-estimate toggle", () => {
  beforeEach(() => {
    mockOnline = true;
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

describe("<WeightInputScreen /> estimate failure", () => {
  beforeEach(() => {
    mockOnline = true;
    mockEstimateWeightFromImage.mockReset();
    jest.spyOn(console, "error").mockImplementation(() => {}); // logger.error is expected here
  });

  test("a failed estimate shows an inline notice with Try again and Use manual input", async () => {
    mockEstimateWeightFromImage.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(estimate);
    const { screen } = await renderScreen();

    const notice = await screen.findByTestId("estimate-error");
    expect(within(notice).getByText("Weight Estimation Failed")).toBeTruthy();
    expect(within(notice).getByText("Something went wrong. Try again.")).toBeTruthy();
    expect(screen.getByText("Try Again")).toBeTruthy();
    expect(screen.getByText("Use Manual Input")).toBeTruthy();
    // Nothing is in flight, so Continue is only gated by the (empty) weight.
    expect(screen.queryByTestId("estimate-loading")).toBeNull();

    await fireEvent.press(screen.getByText("Try Again"));

    expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));
    expect(screen.queryByTestId("estimate-error")).toBeNull();
  });

  test("Use manual input switches the toggle off and clears the notice without another call", async () => {
    mockEstimateWeightFromImage.mockRejectedValueOnce(new Error("boom"));
    const { screen } = await renderScreen();
    await screen.findByTestId("estimate-error");

    await fireEvent.press(screen.getByText("Use Manual Input"));

    expect(screen.getByRole("switch").props.value).toBe(false);
    expect(screen.queryByTestId("estimate-error")).toBeNull();
    expect(screen.getByText("Enter the weight manually")).toBeTruthy();
    expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1);
  });

  test("a failure that lands after the user switched to manual is ignored", async () => {
    let rejectEstimate: (error: Error) => void = () => {};
    mockEstimateWeightFromImage.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectEstimate = reject;
        })
    );
    const { screen } = await renderScreen();
    await waitFor(() => expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1));

    await flipAuto(screen); // manual before the failure arrives
    await act(async () => {
      rejectEstimate(new Error("late"));
    });

    await waitFor(() => expect(screen.queryByTestId("estimate-loading")).toBeNull());
    expect(screen.queryByTestId("estimate-error")).toBeNull();
  });
});

describe("<WeightInputScreen /> offline", () => {
  beforeEach(() => {
    mockEstimateWeightFromImage.mockReset();
    mockEstimateWeightFromImage.mockResolvedValue(estimate);
  });
  afterEach(() => {
    mockOnline = true;
  });

  test("offline at mount makes no model call, opens in manual input and explains why", async () => {
    mockOnline = false;
    const { screen } = await renderScreen();

    expect(mockEstimateWeightFromImage).not.toHaveBeenCalled();
    expect(
      within(screen.getByTestId("estimate-offline")).getByText(
        "The weight estimate needs a connection. Enter the weight by hand."
      )
    ).toBeTruthy();
    expect(screen.getByRole("switch").props.value).toBe(false);
    expect(screen.queryByTestId("estimate-loading")).toBeNull();
    expect(screen.queryByTestId("estimate-error")).toBeNull();

    // Typing a weight is enough to continue; nothing is in flight.
    await fireEvent.changeText(weightField(screen), "120");
    expect(screen.getByTestId("continue-button")).toBeEnabled();
  });

  test("turning auto on while offline keeps the toggle on, shows the notice and sends nothing", async () => {
    mockOnline = false;
    const { screen } = await renderScreen();

    await flipAuto(screen);

    expect(screen.getByRole("switch").props.value).toBe(true);
    expect(screen.getByTestId("estimate-offline")).toBeTruthy();
    expect(mockEstimateWeightFromImage).not.toHaveBeenCalled();
  });

  test("reconnecting with auto on and nothing cached requests exactly once", async () => {
    mockOnline = false;
    const { screen } = await renderScreen();
    await flipAuto(screen); // auto on while offline
    expect(mockEstimateWeightFromImage).not.toHaveBeenCalled();

    mockOnline = true;
    await screen.rerender(screenElement());

    await waitFor(() => expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));
    expect(screen.queryByTestId("estimate-offline")).toBeNull();

    await screen.rerender(screenElement());
    expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1);
  });

  test("reconnecting in manual input does not request; the estimate waits for the toggle", async () => {
    mockOnline = false;
    const { screen } = await renderScreen();

    mockOnline = true;
    await screen.rerender(screenElement());
    expect(mockEstimateWeightFromImage).not.toHaveBeenCalled();

    await flipAuto(screen);
    await waitFor(() => expect(weightField(screen).props.value).toBe("182"));
    expect(mockEstimateWeightFromImage).toHaveBeenCalledTimes(1);
  });
});
