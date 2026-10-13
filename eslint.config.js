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
    // Design tokens only: no raw colour literals in UI code (src/theme is the single source).
    files: ["src/screens/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}", "App.tsx"],
    ignores: ["**/__tests__/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/^#[0-9A-Fa-f]{3,8}$/]",
          message: "Use theme colours from useAppTheme() instead of hex literals.",
        },
        {
          selector: "Literal[value=/^rgba?\\(/]",
          message: "Use theme colours from useAppTheme() instead of rgba literals.",
        },
        {
          selector: "TemplateLiteral > TemplateElement[value.raw=/^#[0-9A-Fa-f]{3,8}$/]",
          message: "Use theme colours from useAppTheme() instead of hex literals.",
        },
      ],
    },
  },
  {
    files: ["src/utils/logger.ts", "jest.setup.js", "eslint.config.js"],
    rules: { "no-console": "off" },
  },
  {
    // eval/ and scripts/ are Node CLIs outside the app bundle (eval/README.md, scripts/build-food-table.ts):
    // they print their reports.
    files: ["eval/**", "scripts/**"],
    rules: { "no-console": "off" },
  },
  {
    files: ["jest.setup.js", "**/__tests__/**"],
    languageOptions: { globals: { jest: "readonly" } },
  },
]);
