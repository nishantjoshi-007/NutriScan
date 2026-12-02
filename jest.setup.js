// Jest setup for jest-expo. AsyncStorage needs an explicit mock; expo-* modules are mocked by the preset.
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);

// Config reads the key at import time; give tests a fixed dummy so the AI client is "configured".
process.env.EXPO_PUBLIC_GEMINI_API = process.env.EXPO_PUBLIC_GEMINI_API || "test-key";

// expo-network has no JS fallback in Jest; default to "online". Screen tests that need the offline
// path mock `src/network/NetworkProvider` (useIsOnline) instead of this module.
jest.mock("expo-network", () => ({
  __esModule: true,
  NetworkStateType: { NONE: "NONE", UNKNOWN: "UNKNOWN", WIFI: "WIFI", CELLULAR: "CELLULAR" },
  useNetworkState: jest.fn(() => ({ type: "WIFI", isConnected: true, isInternetReachable: true })),
  getNetworkStateAsync: jest.fn(() => Promise.resolve({ type: "WIFI", isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: jest.fn(() => ({ remove: () => {} })),
}));

// Reanimated 4 + Worklets in Jest (react-native-reanimated docs "Testing with Jest" and react-native-worklets
// docs "Testing with Jest": https://docs.swmansion.com/react-native-reanimated/docs/guides/testing,
// https://docs.swmansion.com/react-native-worklets/docs/guides/testing). Worklets uses its Jest mock;
// Reanimated runs its JS implementation, driven by Jest's fake timers.
jest.mock("react-native-worklets", () => require("react-native-worklets/lib/module/mock"));
require("react-native-reanimated").setUpTests();

// react-native-webview needs its native module at import time and has no Jest mock of its own. A View
// stands in and keeps the props, so a test can read `source` and call `onShouldStartLoadWithRequest`.
jest.mock("react-native-webview", () => {
  const React = require("react");
  const { View } = require("react-native");
  const WebView = (props) => React.createElement(View, props);
  return { __esModule: true, WebView, default: WebView };
});
