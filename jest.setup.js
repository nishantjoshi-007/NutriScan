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
