// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const eslintPluginPrettierRecommended = require("eslint-plugin-prettier/recommended");

module.exports = defineConfig([
  expoConfig,
  eslintPluginPrettierRecommended,
  {
    ignores: ["dist/*", "coverage/*", ".expo/*"],
  },
  {
    rules: {
      // Logging goes through src/utils/logger so production builds stay silent.
      "no-console": "error",
      "prettier/prettier": "warn",
    },
  },
  {
    files: ["src/utils/logger.ts", "jest.setup.js", "eslint.config.js"],
    rules: { "no-console": "off" },
  },
]);
