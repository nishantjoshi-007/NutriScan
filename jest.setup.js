// Jest setup for jest-expo. AsyncStorage needs an explicit mock; expo-* modules are mocked by the preset.
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);

// Config reads the key at import time; give tests a fixed dummy so the AI client is "configured".
process.env.EXPO_PUBLIC_GEMINI_API = process.env.EXPO_PUBLIC_GEMINI_API || "test-key";
