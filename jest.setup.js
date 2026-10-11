// Jest setup for jest-expo. AsyncStorage needs an explicit mock; expo-* modules are mocked by the preset.
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);
