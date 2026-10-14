import React from "react";
import { AppState, Linking } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import i18n from "../../i18n/i18n";
import CameraScreen from "../CameraScreen";

// Read by the mock factories at call time; flipped per test.
let mockOnline = true;
const mockCamera: {
  permission: { granted: boolean; canAskAgain: boolean; status: string } | null;
  props: Record<string, any>;
  /** Fire onCameraReady on mount, like a working camera. */
  autoReady: boolean;
} = { permission: null, props: {}, autoReady: true };
const mockTakePicture = jest.fn();
const mockRequestPermission = jest.fn(() => Promise.resolve());
const mockGetPermission = jest.fn(() => Promise.resolve());

jest.mock("expo-camera", () => {
  const ReactModule = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  const CameraView = ReactModule.forwardRef((props: Record<string, any>, ref: React.Ref<unknown>) => {
    ReactModule.useImperativeHandle(ref, () => ({ takePictureAsync: mockTakePicture }));
    mockCamera.props = props;
    ReactModule.useEffect(() => {
      if (mockCamera.autoReady) props.onCameraReady?.();
    }, []);
    return ReactModule.createElement(View, { testID: "camera-view" });
  });
  return {
    __esModule: true,
    CameraView,
    useCameraPermissions: () => [mockCamera.permission, mockRequestPermission, mockGetPermission],
  };
});

jest.mock("expo-image-picker", () => ({
  __esModule: true,
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock("expo-haptics", () => ({
  __esModule: true,
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
}));

jest.mock("../../network/NetworkProvider", () => ({
  useIsOnline: () => mockOnline,
}));

// No NavigationContainer here: run the focus callback like an effect (the screen is focused on mount).
jest.mock("@react-navigation/native", () => {
  const ReactActual = jest.requireActual("react");
  return {
    useFocusEffect: (cb: () => void | (() => void)) => ReactActual.useEffect(() => cb(), [cb]),
  };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const route = { key: "c", name: "Camera", params: undefined } as any;
const granted = { granted: true, canAskAgain: true, status: "granted" };

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn() } as any;
}

beforeEach(async () => {
  mockOnline = true;
  mockCamera.permission = granted;
  mockCamera.props = {};
  mockCamera.autoReady = true;
  mockTakePicture.mockReset();
  mockRequestPermission.mockClear();
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockReset();
  (Haptics.impactAsync as jest.Mock).mockClear();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<CameraScreen /> ready", () => {
  test("shows the viewfinder, the hint and the dock actions", async () => {
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    expect(screen.getByTestId("camera-view")).toBeTruthy();
    expect(screen.getByText("Fill the frame with the plate")).toBeTruthy();
    expect(screen.getByLabelText("Take photo")).toBeTruthy();
    expect(screen.getByLabelText("Gallery")).toBeTruthy();
    expect(screen.getByLabelText("Barcode")).toBeTruthy();
    expect(screen.getByTestId("camera-dock").props.accessibilityLabel).toBe("Check a food");
  });

  test("every icon-only control has an accessibility label", async () => {
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    expect(screen.getByTestId("camera-torch").props.accessibilityLabel).toBe("Torch");
    expect(screen.getByTestId("camera-flip").props.accessibilityLabel).toBe("Flip camera");
    expect(screen.getByLabelText("Back")).toBeTruthy();
  });

  test("the shutter takes a photo with a haptic and goes to Confirm with the uri (no weight step)", async () => {
    mockTakePicture.mockResolvedValueOnce({ uri: "file:///photo.jpg", width: 1, height: 1 });
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);

    await fireEvent.press(screen.getByLabelText("Take photo"));

    await waitFor(() => expect(navigation.navigate).toHaveBeenCalledWith("Confirm", { photoUri: "file:///photo.jpg" }));
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    // Default shutter sound: the option is not passed at all; no base64 on the JS heap.
    const options = mockTakePicture.mock.calls[0][0];
    expect(options).not.toHaveProperty("shutterSound");
    expect(options).not.toHaveProperty("base64");
    expect(navigation.navigate).toHaveBeenCalledTimes(1);
  });

  test("a failed capture shows a notice in place, not an alert", async () => {
    mockTakePicture.mockRejectedValueOnce(new Error("busy"));
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);

    await fireEvent.press(screen.getByLabelText("Take photo"));

    expect(await screen.findByText("The photo wasn’t taken. Try again.")).toBeTruthy();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  test("gallery picks one image without editing and goes to Confirm", async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: "file:///picked.jpg" }],
    });
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);

    await fireEvent.press(screen.getByLabelText("Gallery"));

    await waitFor(() =>
      expect(navigation.navigate).toHaveBeenCalledWith("Confirm", { photoUri: "file:///picked.jpg" })
    );
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ["images"], allowsEditing: false })
    );
  });

  test("a cancelled gallery pick stays on the camera", async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({ canceled: true, assets: null });
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);
    await fireEvent.press(screen.getByLabelText("Gallery"));
    await waitFor(() => expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalled());
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  test("barcode opens the scanner; back leaves", async () => {
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);
    await fireEvent.press(screen.getByLabelText("Barcode"));
    expect(navigation.navigate).toHaveBeenCalledWith("Barcode");
    await fireEvent.press(screen.getByLabelText("Back"));
    expect(navigation.goBack).toHaveBeenCalled();
  });

  test("torch toggles the camera torch and reports its state; flip switches the lens", async () => {
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    const torch = screen.getByTestId("camera-torch");
    expect(torch.props.accessibilityState).toMatchObject({ checked: false });
    expect(mockCamera.props.enableTorch).toBe(false);

    await fireEvent.press(torch);
    expect(screen.getByTestId("camera-torch").props.accessibilityState).toMatchObject({ checked: true });
    expect(mockCamera.props.enableTorch).toBe(true);

    expect(mockCamera.props.facing).toBe("back");
    await fireEvent.press(screen.getByTestId("camera-flip"));
    expect(mockCamera.props.facing).toBe("front");
  });
});

/** A synthetic touch event with fingers at these x positions. */
function fingers(...xs: number[]) {
  return { nativeEvent: { touches: xs.map((x, i) => ({ pageX: x, pageY: 300, identifier: i })) } };
}

describe("<CameraScreen /> pinch to zoom (D-060)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("opens unzoomed, with the pinch hint on the viewfinder and no readout", async () => {
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    expect(mockCamera.props.zoom).toBe(0);
    expect(screen.queryByTestId("camera-zoom")).toBeNull();
    expect(screen.getByText("Fill the frame with the plate").props.accessibilityHint).toBe("Pinch to zoom");
  });

  test("a two-finger spread zooms the camera and shows the level, which fades after the pinch", async () => {
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    const viewfinder = screen.getByTestId("camera-viewfinder");

    await fireEvent(viewfinder, "touchStart", fingers(100, 200));
    await fireEvent(viewfinder, "touchMove", fingers(50, 250)); // ratio 2: half the range
    await act(async () => {
      jest.advanceTimersByTime(32);
    });

    expect(mockCamera.props.zoom).toBeCloseTo(0.5);
    expect(screen.getByText("Zoom 50%")).toBeTruthy();

    await fireEvent(viewfinder, "touchEnd", fingers());
    await act(async () => {
      jest.advanceTimersByTime(700);
    });
    expect(screen.getByTestId("camera-zoom")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(screen.queryByTestId("camera-zoom")).toBeNull();
    expect(mockCamera.props.zoom).toBeCloseTo(0.5); // the zoom stays; only the readout goes
  });

  test("one finger on the viewfinder does not zoom, and the controls on the pinch layer still press", async () => {
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);
    const viewfinder = screen.getByTestId("camera-viewfinder");
    // The pinch layer itself takes touches ("auto", not "none" / "box-none"), and so do its children.
    expect(viewfinder.props.pointerEvents).toBe("auto");

    await fireEvent(viewfinder, "touchStart", fingers(100));
    await fireEvent(viewfinder, "touchMove", fingers(300));
    await act(async () => {
      jest.advanceTimersByTime(32);
    });
    expect(mockCamera.props.zoom).toBe(0);
    expect(screen.queryByTestId("camera-zoom")).toBeNull();

    await fireEvent.press(screen.getByTestId("camera-torch"));
    expect(mockCamera.props.enableTorch).toBe(true);
    await fireEvent.press(screen.getByLabelText("Back"));
    expect(navigation.goBack).toHaveBeenCalled();
  });
});

describe("<CameraScreen /> pinch vs presses (D-060)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("a pinch starting on Back does not navigate, nor does the lift that ends it", async () => {
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);
    const viewfinder = screen.getByTestId("camera-viewfinder");
    const back = screen.getByLabelText("Back");

    // One finger lands on Back, the second on the viewfinder: the touches bubble to the pinch layer.
    await fireEvent(back, "touchStart", fingers(20, 220));
    await fireEvent(viewfinder, "touchMove", fingers(10, 300));
    await fireEvent.press(back);
    expect(navigation.goBack).not.toHaveBeenCalled();

    // Fingers up: the release over Back right after the pinch is still not a tap.
    await fireEvent(viewfinder, "touchEnd", fingers());
    await fireEvent.press(back);
    expect(navigation.goBack).not.toHaveBeenCalled();
    // The shutter and the dock are guarded the same way.
    await fireEvent.press(screen.getByTestId("camera-barcode"));
    expect(navigation.navigate).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    await fireEvent.press(back);
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  test("flip resets the zoom to none", async () => {
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    const viewfinder = screen.getByTestId("camera-viewfinder");
    await fireEvent(viewfinder, "touchStart", fingers(100, 200));
    await fireEvent(viewfinder, "touchMove", fingers(50, 250));
    await fireEvent(viewfinder, "touchEnd", fingers());
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(mockCamera.props.zoom).toBeCloseTo(0.5);

    await fireEvent.press(screen.getByTestId("camera-flip"));
    expect(mockCamera.props.facing).toBe("front");
    expect(mockCamera.props.zoom).toBe(0);
  });
});

describe("<CameraScreen /> starting", () => {
  test("before the camera is ready the shutter, torch and flip are off", async () => {
    mockCamera.autoReady = false;
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    expect(screen.getByText("Starting the camera…")).toBeTruthy();
    expect(screen.getByLabelText("Take photo").props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId("camera-torch").props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId("camera-flip").props.accessibilityState).toMatchObject({ disabled: true });
    // Gallery does not need the camera.
    expect(screen.getByLabelText("Gallery").props.accessibilityState).toMatchObject({ disabled: false });

    await act(async () => mockCamera.props.onCameraReady());
    expect(screen.getByLabelText("Take photo").props.accessibilityState).toMatchObject({ disabled: false });
  });

  test("while the permission is being read there is no camera yet, and a way back", async () => {
    mockCamera.permission = null;
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    expect(screen.queryByTestId("camera-view")).toBeNull();
    expect(screen.getByText("Starting the camera…")).toBeTruthy();
    expect(screen.getByLabelText("Back")).toBeTruthy();
  });
});

describe("<CameraScreen /> offline (D-036)", () => {
  test("shutter and gallery are disabled with a warning notice; barcode stays available", async () => {
    mockOnline = false;
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);

    expect(screen.getByTestId("camera-offline")).toBeTruthy();
    expect(screen.getByText("Connect to the internet to use this.")).toBeTruthy();
    expect(screen.getByLabelText("Take photo").props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByLabelText("Gallery").props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(screen.getByLabelText("Take photo"));
    expect(mockTakePicture).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Barcode"));
    expect(navigation.navigate).toHaveBeenCalledWith("Barcode");
  });
});

describe("<CameraScreen /> permission", () => {
  test("denied for good: explains, opens settings, offers typing and Back", async () => {
    mockCamera.permission = { granted: false, canAskAgain: false, status: "denied" };
    const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);

    expect(screen.getByText("The camera is off for NutriScan")).toBeTruthy();
    expect(screen.queryByTestId("camera-view")).toBeNull();

    await fireEvent.press(screen.getByText("Open settings"));
    expect(openSettings).toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Type a dish"));
    expect(navigation.navigate).toHaveBeenCalledWith("Confirm", { query: "" });

    await fireEvent.press(screen.getByLabelText("Back"));
    expect(navigation.goBack).toHaveBeenCalled();
  });

  test("coming back from the phone's settings re-reads the permission", async () => {
    mockCamera.permission = { granted: false, canAskAgain: false, status: "denied" };
    const listeners: ((state: string) => void)[] = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, handler) => {
      listeners.push(handler as (state: string) => void);
      return { remove: jest.fn() } as any;
    });
    mockGetPermission.mockClear();
    await render(<CameraScreen navigation={makeNavigation()} route={route} />);

    await act(async () => listeners.forEach((listener) => listener("active")));
    expect(mockGetPermission).toHaveBeenCalled();
  });

  test("not yet decided: asks again instead of sending the user to settings", async () => {
    mockCamera.permission = { granted: false, canAskAgain: true, status: "denied" };
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    await fireEvent.press(screen.getByText("Allow the camera"));
    expect(mockRequestPermission).toHaveBeenCalled();
  });
});

describe("<CameraScreen /> camera failed to start", () => {
  test("shows the error with Try again (remounts) and Back", async () => {
    const navigation = makeNavigation();
    const screen = await render(<CameraScreen navigation={navigation} route={route} />);

    await act(async () => mockCamera.props.onMountError({ message: "in use" }));

    expect(screen.getByText("The camera didn’t start; close other apps that are using it and try again.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(screen.getByTestId("camera-view")).toBeTruthy();
  });
});

describe("<CameraScreen /> Gujarati", () => {
  test("renders the controls in Gujarati", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<CameraScreen navigation={makeNavigation()} route={route} />);
    expect(screen.getByText("થાળી આખી ફ્રેમમાં આવે એમ રાખો")).toBeTruthy();
    expect(screen.getByLabelText("ફોટો લો")).toBeTruthy();
    expect(screen.getByLabelText("ગૅલેરી")).toBeTruthy();
    expect(screen.getByTestId("camera-torch").props.accessibilityLabel).toBe("ટૉર્ચ");
    expect(screen.getByTestId("camera-flip").props.accessibilityLabel).toBe("કૅમેરા ફેરવો");
    // The screen is still mounted: switching back re-renders it, so let that settle inside act.
    await act(() => i18n.changeLanguage("en"));
  });
});
