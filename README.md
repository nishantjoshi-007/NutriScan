# NutriScan

NutriScan is an Expo / React Native app designed for people with chronic kidney disease (CKD) who follow a renal diet. It helps the person judge a food: photograph it or describe it, and the app shows potassium, phosphorus and sodium per serving and against the person's usual day, and it sets health reminders. The interface is in English and Gujarati.

There is no backend and no sign-in. Everything is stored on the device: AsyncStorage for history, reminders and settings, and SQLite for the bundled food table and the family's own `user.db` (the one person's limits and usual day). Gemini is used to recognise a food and explain the result. The nutrition numbers come from a bundled table; for a food the table does not have, “Ask AI” looks the values up online and shows them as a flagged, unverified estimate.

**This is a health app.** Wrong output can hurt someone. It is not medical advice, it has not been clinically validated, and it must not replace the person's dietitian or nephrologist. The rules the code follows are in "Medical safety rules" in `CLAUDE.md`; read them before changing anything that shows a status, a level or a number.

## Requirements

- Node 24 and npm. There is no bun, yarn or pnpm lockfile.
- An Expo / EAS account, with the EAS project already linked (`extra.eas.projectId` in `app.json`).
- A development build. Expo Go for SDK 57 is not on the app stores, so the app does not run in the store version of Expo Go. On Android you can install Expo Go for SDK 57 from Expo CLI instead.
- A Gemini API key from Google AI Studio.

## Setup

```bash
npm install
```

Create `.env` in the project root, one `KEY=value` per line, no quotes:

```
EXPO_PUBLIC_GEMINI_API=your-key-here
```

`.env` is gitignored. Never commit the key and never put it in `eas.json`. Because it is an `EXPO_PUBLIC_` variable it is embedded in the JS bundle and can be extracted from the APK. That is accepted for a personal, single-user app, with the key restricted to the Gemini API and capped on quota (D-022, D-040). If you build it for yourself, use your own key.

EAS builds read the key from EAS environment variables. One key is shared by all three profiles. Set it once, and use the same command to rotate it:

```bash
eas env:set --name EXPO_PUBLIC_GEMINI_API --value <key> --environment development --environment preview --environment production --visibility sensitive
```

Jest gets a dummy key from `jest.setup.js`.

The barcode scan also asks USDA FoodData Central (Branded Foods) for the product, to fill what Open Food Facts lacks. That needs a free [api.data.gov](https://api.data.gov/signup/) key in a second line of `.env`:

```
EXPO_PUBLIC_DATA_GOV_API=your-key-here
```

It is embedded in the bundle like the Gemini key; it only reads public data and is rate limited per hour. Set it for EAS builds the same way (`eas env:set --name EXPO_PUBLIC_DATA_GOV_API ...`). Without it the app works as before, with Open Food Facts alone. Jest runs without it.

## Commands

```bash
npm install                     # Node 24, npm (no bun/yarn/pnpm lockfiles)
npx expo start                  # dev server; press a / i for emulator, or scan with Expo Go
npx expo install <pkg>          # ALWAYS use instead of npm add — resolves SDK-compatible versions
npx expo install --fix          # fix incompatible package versions
npm run typecheck               # tsc --noEmit (strict, must stay clean)
npm run lint                    # expo lint (eslint-config-expo flat + prettier); lint:fix to auto-fix
npm run format                  # prettier --write . ; format:check in CI
npm test                        # jest (jest-expo preset, AsyncStorage mocked in jest.setup.js)
npm run check                   # typecheck + lint + test, what CI runs
npm run locales:check           # locale keys no code references
npx expo-doctor                 # dependency / config diagnostics
npx eas-cli build --profile development   # dev client build
```

Run `npm run check` before calling any change done. Lint is at 0 errors and 0 warnings. `.github/workflows/check.yml` runs typecheck, lint, `format:check` and tests on push and pull request.

## Building

The project is managed (continuous native generation): there are no `ios/` or `android/` folders, and native settings live in `app.json` and config plugins. Icon fonts and text fonts ship in the native build, so adding an icon set or a font means a new build.

```bash
npx eas-cli build --profile development   # dev client, internal distribution
npx eas-cli build --profile preview       # internal distribution
npx eas-cli build --profile production    # Android APK / iOS internal, not a store build
```

Each profile in `eas.json` sets its own `environment` and its own EAS Update `channel`, named after the profile (`development`, `preview`, `production`). `runtimeVersion` follows the app version (`policy: appVersion`), so an OTA update only reaches builds with the same version. Keep `package.json` `version` and `app.json` `expo.version` in sync. A build made without `expo-updates` can never receive an update.

Do not push, run `eas submit` or change store or EAS configuration without a deliberate decision.

## Project layout

```
App.tsx                     # providers (SafeArea, Theme, Network, SplashGate, NavigationContainer) + native stack
index.ts                    # registerRootComponent
src/
  screens/                  # one file per route
  components/               # HistoryParts (shared by History screens), MedicalDisclaimer
    ui/                     #   the component kit; icons/paths.ts is generated (scripts/extract-icons.mjs)
  services/                 # singletons
    ai/                     #   geminiClient (transport), schemas (zod + units), errors (AiError)
    db/                     #   SQLite adapters, food-table schema, search text
    recognitionService.ts, nutritionLookupService.ts, explanationService.ts, geminiService.ts
    foodTableService.ts, peopleService.ts, userDb.ts, barcodeService.ts
    searchHistoryService.ts, reminderService.ts, imageGenerationService.ts
    storage.ts              #   versioned AsyncStorage envelope + migrations
  hooks/, navigation/, splash/
  network/                  # NetworkProvider + useIsOnline
  utils/                    # verdict (the renal arithmetic), dishAnalysis, date, foodName, logger
  types/                    # analysis.ts, nutrition.ts, navigation.ts (the param list)
  i18n/                     # i18n.ts + locales/{en,gu}.json (key-complete with each other)
  theme/                    # tokens, semantic theme (light and dark), ThemeProvider, tones
  config/index.ts           # API URLs, model names, limits
  constants/ckdLimits.ts    # default daily limits and per-serving bands
assets/                     # icon, splash, notification icon, fonts/, db/ (the bundled food table)
data/                       # food-table sources
scripts/                    # build-food-table, extract-icons, check-locales, build-fonts
eval/                       # evaluation harness
```

`CLAUDE.md` holds the full architecture notes, data flow, conventions and the safety rules.

## Fonts

The design uses Bricolage Grotesque (display), Figtree (text) and Noto Sans Gujarati. Expo SDK 57 cannot load variable fonts, so `assets/fonts/` holds static TTFs, registered through the `expo-font` config plugin in `app.json`. Bricolage is cut as two families (`BricolageDisplay`, `BricolageText`) at fixed optical sizes. All three fonts are under the SIL Open Font License; the licence texts sit next to them as `OFL-*.txt`.

To regenerate the files, follow the header of `scripts/build-fonts.py`: it needs a Python venv with `fonttools` and `brotli`, and you download the upstream variable fonts by hand, because the script never uses the network. Variable fonts become usable at SDK 58 (`fontVariationSettings` arrives with React Native 0.88); revisit then.

## Data and attribution

Nutrition values are meant to come from a bundled table, read through `expo-sqlite`, so that the numbers are exact and reviewable. Gemini identifies the food and writes the explanation; it does not supply the figures (D-039). The one exception is a food the table lacks: typed “Ask AI” looks its per-100 g values up with Google Search and shows them as an unverified estimate, with the state (dry or cooked) they describe (D-061).

The table ships as `assets/db/foods-<version>.db`, built by `npm run data:build` from the downloads listed in `data/SOURCES.md` (exact versions, hashes and licence text there). Sources:

- USDA FNDDS 2021-23: public domain (CC0).
- Indian Nutrient Databank (INDB, 2024): for Gujarati dishes. No licence is stated upstream, so check before shipping.
- Household recipes for dishes neither source covers.

## Licence

Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0). See `LICENSE`.
