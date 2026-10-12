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
      // React Compiler rules (eslint-config-expo 57). Fixed in Phase 5; the compiler is enabled
      // in app.json, so these stay errors: a violation means a component may be mis-memoised.
      "react-hooks/immutability": "error",
      "react-hooks/set-state-in-effect": "error",
      "react-hooks/refs": "error",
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
