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
      // React Compiler rules shipped with eslint-config-expo 57. The findings are real
      // (effects calling setState, functions used before declaration, refs read in render)
      // and are fixed in plan.md Phase 5; until then they stay visible as warnings.
      // Restore to "error" and enable the React Compiler once Phase 5 lands.
      "react-hooks/immutability": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
    },
  },
  {
    files: ["src/utils/logger.ts", "jest.setup.js", "eslint.config.js"],
    rules: { "no-console": "off" },
  },
  {
    files: ["jest.setup.js", "**/__tests__/**"],
    languageOptions: { globals: { jest: "readonly" } },
  },
]);
