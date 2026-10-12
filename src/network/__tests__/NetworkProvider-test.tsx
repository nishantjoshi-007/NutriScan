import React from "react";
import { render } from "@testing-library/react-native";
import { Text } from "react-native";
import * as Network from "expo-network";
import "../../i18n/i18n";
import { NetworkProvider, isOnlineState, useIsOnline } from "../NetworkProvider";
import { ThemeProvider } from "../../theme/ThemeProvider";
import { Screen } from "../../components/ui";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

function Probe() {
  return <Text>{useIsOnline() ? "online" : "offline"}</Text>;
}

describe("isOnlineState", () => {
  test("only an explicit no-connection signal counts as offline", () => {
    expect(isOnlineState({ isConnected: true, isInternetReachable: true })).toBe(true);
    expect(isOnlineState({})).toBe(true);
    expect(isOnlineState({ isConnected: true, isInternetReachable: undefined })).toBe(true);
    expect(isOnlineState({ isConnected: false })).toBe(false);
    expect(isOnlineState({ isConnected: true, isInternetReachable: false })).toBe(false);
  });
});

describe("<NetworkProvider /> and the offline banner", () => {
  const useNetworkState = Network.useNetworkState as jest.Mock;

  test("defaults to online and shows no banner", async () => {
    const screen = await render(
      <ThemeProvider>
        <NetworkProvider>
          <Screen>
            <Probe />
          </Screen>
        </NetworkProvider>
      </ThemeProvider>
    );
    screen.getByText("online");
    expect(screen.queryByTestId("offline-banner")).toBeNull();
  });

  test("offline shows the banner on every Screen unless the screen opts out", async () => {
    useNetworkState.mockReturnValue({ type: "NONE", isConnected: false, isInternetReachable: false });
    const screen = await render(
      <ThemeProvider>
        <NetworkProvider>
          <Screen>
            <Probe />
          </Screen>
          <Screen offlineBanner="none" testID="camera-like">
            <Text>no banner here</Text>
          </Screen>
        </NetworkProvider>
      </ThemeProvider>
    );
    screen.getByText("offline");
    expect(screen.getAllByTestId("offline-banner")).toHaveLength(1);
    screen.getByText("You're offline");
    screen.getByRole("alert");
    useNetworkState.mockReset();
  });
});
