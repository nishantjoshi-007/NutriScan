# NutriScan

Expo / React Native app for people with chronic kidney disease (CKD). Scans or
describes food, asks Gemini for nutrition plus a renal-diet assessment, keeps a
daily food log and health reminders. English and Gujarati. Private app for family:
no backend, no auth, everything in AsyncStorage on the device.

**It is a health app.** Wrong output can hurt someone. See "Medical safety rules".

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. Before touching any Expo, EAS or
React Native API:

1. Read the `expo` major version in `package.json` (currently **57**).
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. Otherwise fetch `https://docs.expo.dev/llms.txt` and follow its links. Never answer from memory.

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
npx expo-doctor                 # dependency / config diagnostics
npx eas-cli build --profile development   # dev client build (eas.json profiles: development, preview, production)
```

Run `npm run check` before declaring any task done. Lint is at 0 errors / 0 warnings; keep it
there. The React
Compiler is **on** (`experiments.reactCompiler` in app.json, Babel is automatic on SDK 57) and the
`react-hooks/immutability|set-state-in-effect|refs` rules are errors: do not call setState
synchronously inside an effect body (fetch inside the effect with a `cancelled` flag and set state
after the await), do not read refs during render, declare functions before the effects that use them. Tests live in `__tests__/` folders next to the code as `*-test.ts(x)`.
Screen tests use @testing-library/react-native 14: `render` **and** `fireEvent` are async
(`await render(...)`, `await fireEvent.press(...)`); `jest.mock` factories cannot reference
imported bindings (use `require` inside) and out-of-scope fns must be named `mock*`.

## Stack facts that matter

- Expo SDK 57, React Native 0.86, React 19.2, New Architecture (the only architecture now),
  Hermes V1, TypeScript 6 strict, i18next 26 / react-i18next 17.
- **Managed / CNG**: there are no `ios/` or `android/` folders. Never create or edit them;
  configure native behaviour in `app.json` and config plugins.
- **Navigation is `@react-navigation/native-stack` (react-native-screens), not Expo Router.** Screens are registered in
  `App.tsx`; params are typed in `src/types/navigation.ts`. Do not migrate to Expo Router
  unless the plan says so.
- UI: an in-house kit in `src/components/ui/` on a semantic theme (`src/theme/`): `useAppTheme()`
  gives colours/spacing/radii/typography/shadows; `makeStyles(theme => styles)` replaces
  `StyleSheet.create`. Light theme today, dark theme in Phase 9 (same keys). No UI Kitten.
- AI: Google Gemini via `src/services/ai/geminiClient.ts` (global `fetch`, `x-goog-api-key` header,
  timeout, retry on 429/5xx, structured output). Models are pinned in `src/config/index.ts`:
  `gemini-3.5-flash-lite` for text/vision, `gemini-3.1-flash-lite-image` for thumbnails (Imagen is
  shut down). Every response is validated by the zod schemas in `src/services/ai/schemas.ts`; failures
  are `AiError` (`src/services/ai/errors.ts`) and screens map them with `aiErrorMessageKey()`.
  No SDK, no axios.
- i18n: `i18next` + `react-i18next`; `src/i18n/locales/{en,gu}.json` are key-complete with
  each other and must stay so. Language is persisted under the AsyncStorage key `user-language`.
- Native modules in use: expo-camera, expo-image-picker, expo-file-system (object API:
  `File` / `Directory` / `Paths`; never the legacy entry point), expo-notifications, expo-network
  (one `NetworkProvider` in `App.tsx`; screens read `useIsOnline()`, D-036),
  expo-splash-screen (config plugin, not the old `splash` key), @react-native-community/datetimepicker,
  `@react-native-vector-icons/ionicons` + `/material-design-icons` with **static** fonts (import
  from `.../static`, config plugins in app.json; icon fonts ship in the native build, so adding an
  icon set means a new build), react-native-screens (native stack and form sheets).
- **Expo Go for SDK 57 is not on the app stores.** Run the app with a development build
  (`npx eas-cli build --profile development`) or install Expo Go for SDK 57 from Expo CLI on
  Android. Android edge-to-edge is mandatory; all screens use `useSafeAreaInsets()`.
- EAS project is linked (`extra.eas.projectId` in `app.json`). Android builds are APK,
  internal distribution.

## Architecture

```
App.tsx                     # providers (SafeArea, Theme, Network, NavigationContainer) + stack
index.ts                    # registerRootComponent
src/
  screens/                  # one file per route (Home, Camera, WeightInput, TextSearch,
                            #   Results, RecipeSearch, RecipeDetails, FoodLog, Reminders)
  components/               # AddFoodModal, AddReminderModal, SearchHistoryModal, LanguageSwitcher,
                            #   SafetyBadge, MedicalDisclaimer
    ui/                     #   the component kit (see Conventions)
  services/                 # singletons, default-exported instances
    ai/                     #   geminiClient (transport), schemas (zod + units), errors (AiError)
    geminiService.ts        #   prompts + mapping to app types (food, text, weight, recipes)
    imageGenerationService.ts #  Gemini image model calls, disk cache + serial queue
    searchHistoryService.ts #   AsyncStorage, last 50 analyses
    foodLogService.ts       #   AsyncStorage, daily entries + totals
    reminderService.ts      #   AsyncStorage + expo-notifications scheduling
    storage.ts              #   versioned AsyncStorage envelope + migrations (D-029)
  network/                  # NetworkProvider + useIsOnline (expo-network, D-036)
  utils/                    # date (local day keys), weight, foodName, safety, logger
  types/                    # nutrition.ts is the core shape; navigation.ts the param list
  i18n/                     # i18n.ts + locales/
  theme/                    # tokens (primitives), theme (semantic AppTheme), ThemeProvider, tones
  config/index.ts           # API URLs, model names, limits, a colour set (one of several)
  constants/ckdLimits.ts    # CKD_DAILY_LIMITS, percentOfLimit
assets/                     # icon, adaptive-icon, splash
```

**Data flow.** Camera → WeightInput (Gemini weight estimate, once per visit, or manual) → Results.
TextSearch → Results. Results calls `analyzeFood` / `analyzeFoodFromText`, saves to
search history, optionally adds to the food log. RecipeSearch → RecipeDetails → Results
(per-serving nutrition). Every analysis prompt is prefixed with today's food-log totals so
Gemini can suggest a portion within the remaining daily K / P / Na allowance.

**AsyncStorage keys**: `@NutriScan:SearchHistory`, `@NutriScan:FoodLog`, `@nutriscan_reminders`
are versioned envelopes `{ schemaVersion, items }` via `src/services/storage.ts`; a shape change is
a new migration in the store definition, never an ad-hoc branch. `@NutriScan:GeneratedImageCache`
(image index) and `user-language` are plain values. **Reads throw on storage failure** (D-037):
never catch and return `[]` in a service, because every write starts from a read and an empty
fallback would wipe the store on the next write; a corrupt payload is parked under
`<key>:corrupt:<timestamp>` and the store starts empty.

## Environment

- `EXPO_PUBLIC_GEMINI_API` in `.env` (gitignored) for local dev; one `KEY=value` line only.
  Being `EXPO_PUBLIC_`, it is embedded in the JS bundle and extractable from the APK; accepted for
  the private family app with the key restricted to the Gemini API and quota-capped (D-022).
  Jest gets a dummy key from `jest.setup.js`.
- EAS builds read it from EAS environment variables: each `eas.json` profile sets
  `environment` (development / preview / production). **One key is shared by all three**
  (private app, no per-env keys). Set it once:
  `eas env:set --name EXPO_PUBLIC_GEMINI_API --value <key> --environment development --environment preview --environment production --visibility sensitive`
  (also how to rotate it).
  Never put the key in `eas.json`.
- `.github/workflows/check.yml` runs typecheck, lint, format:check and tests on push / PR.

## Medical safety rules

These override convenience. They came out of the 2026-10 audit; Phase 3 enforced them in the
screens and Phase 4 adds the validation layer.

- **Never default to "safe".** If `renalDiet`, a level, a score or a confidence is missing
  or fails validation, show an explicit _unknown_ state (grey, neutral copy). Do not fall
  back to `"safe"`, `"low"`, a score of 8, or confidence 1. Use `src/utils/safety.ts`
  (`overallSafety`, `nutrientLevel`, `acidLoad`, `confidencePercent`, `fluidContentPercent`,
  `kidneyScore`, `dialysisFriendly`) and render with `<SafetyBadge>`; never hand-roll a
  status → colour switch in a screen.
- Safety is never colour-only: pair every coloured dot or level with text or an icon.
- Potassium, phosphorus and sodium are the headline nutrients; keep them prominent.
- Units are pinned in `src/services/ai/schemas.ts` descriptions and `src/types/nutrition.ts`:
  kcal; macros g; minerals mg (selenium mcg); vitamins A and D in IU, K/B12/folate mcg, the rest mg.
  UI labels must match. Never mix.
- Dates for the food log are the **device's local day** via `src/utils/date.ts`
  (`toLocalDateString`, `addDays`, …), never `toISOString()` (UTC). The family is in New York; the
  code is timezone-agnostic by design (D-030).
- Model output is untrusted input: every call goes through `generateJson()` with a zod schema;
  a parse failure is an `AiError("invalid_response")` shown as an error, never a default.
- Daily CKD limits live in `src/constants/ckdLimits.ts` (`CKD_DAILY_LIMITS`, `percentOfLimit`);
  never hardcode 2000 / 800 / 1500 in a screen or prompt again.

## Conventions

- Every user-facing string goes through `t("namespace.key")`; add the key to **both**
  `en.json` and `gu.json` in the same change. Namespaces: `common`, `home`, `camera`,
  `weightInput`, `textSearch`, `results`, `recipeSearch`, `recipeDetails`, `foodLog`, `verdict`,
  `addFoodModal`, `reminders`, `searchHistory`, `language`, `ai`.
- Services never call `Alert.alert`; they throw, screens decide what to show.
- Error presentation (D-038): load failures render `ErrorState` (`inline` for one section) with
  `Try again` and, off the root screen, `Back`; non-blocking problems (offline, a secondary save
  that failed, a failed add-to-log) render the kit `Notice` where the user is looking; success is
  shown in place (button flips to "Added", a success `Notice`), never an alert. `Alert.alert` is
  only for confirmations (delete, clear all) and failures of an already-confirmed action. Every
  loading or error state has a way back (a `ScreenHeader` with `onBack`).
- Offline (D-036): `Screen` shows the offline banner by itself (`offlineBanner="inset"` on hero
  screens with `safeTop={false}`, `"none"` on the camera). AI actions check `useIsOnline()`:
  disabled control + `Notice tone="warning"` with `common.offlineAction`; image generation uses
  the disk cache only. History, food log and reminders work offline. Results and RecipeDetails
  retry once when the connection returns.
- Screens compose the kit (`Screen`, `ScreenHeader`, `AppText`, `Button`, `IconButton`,
  `FooterBar`, `FAB`, `Card`, `Chip`, `Input`, `LoadingState`, `EmptyState`, `ErrorState`,
  `Notice`, `OfflineBanner`, `SectionHeader`, `NutrientRow`, `NutrientLevelCard`, `LimitBar`,
  `LimitRing`); they never
  define their own header, footer, card, chip, spinner, empty state or nutrient row. Missing
  variant → extend the kit, used from at least two places.
- No hex / rgba literals in `src/screens` or `src/components` (ESLint `no-restricted-syntax`):
  colours come from `useAppTheme().colors` or `toneColors(theme, tone)`. Text only via `AppText`
  variants (nothing below `tiny` = 12 pt). Shadows only `theme.shadows`. Touch targets ≥ 44;
  icon-only controls take an `accessibilityLabel` (IconButton requires it).
- Units render through `useFormatAmount(value, unit)` (`common.units.*`); null renders
  "Not available". Status colours come from a `Tone` (`utils/safety` presentation), never a switch.
- Navigation: every screen is `ScreenProps<"Name">` from `src/types/navigation.ts`; Results takes
  `ResultsParams` (`source`, `weight`, `nutritionData?`, `foodName?`, `historyId?`…), never
  calories/confidence/summary at the top level.
- Imports: `import geminiService from ".../geminiService"` (camelCase instance); image helpers are
  named exports (`import { generateFoodImage } from ".../imageGenerationService"`).
- Use `useSafeAreaInsets()` for top and bottom spacing (Android edge-to-edge is on);
  do not hardcode status-bar or nav-bar paddings.
- Prompts live only in `geminiService.ts`. They do not spell out JSON shapes any more: the zod
  schema is sent as `generationConfig.responseFormat`, so change the schema (and the mapping to app
  types), not the prompt, when a field changes.
- Keep `package.json` `version` and `app.json` `expo.version` in sync.
- No `console.*` in app code (ESLint `no-console` is an error). Use `logger` from
  `src/utils/logger`: `debug`/`info` are dev-only no-ops, `warn`/`error` always log.
  Never log keys, base64 image payloads or full model responses.

## Claude Code workflow

### Start of every session

1. Read `plan.md`: find the first phase with unticked tasks; that is the current work.
2. Read `decisions.md`: do not reopen a decision marked **final**; respect **provisional**
   ones until their gate; do not write code inside a **DECISION GATE** phase until its
   decision entry exists.
3. Tick tasks in `plan.md` as they land; add a `D-xxx` entry to `decisions.md` for every
   non-trivial choice (options, pros / cons, choice, why), whether Nishant or Claude made it.

### Skills to load, by task

| Task                                                       | Load first                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Anything touching Expo / EAS / expo-* packages             | `expo-overview` (it routes to the leaf skill)                                   |
| SDK upgrade                                                | `expo-upgrade` (done: 53 → 57 on 2026-10-11)                                    |
| Screens, native controls, sheets, pickers                  | `expo-native-ui`, then `expo-ui` for component choice                           |
| Any UI, palette, tokens, redesign, copy, icon              | `brand-ui-playbook` (overrides other design skills); tokens live in `src/theme` |
| Motion, gestures, press feedback                           | `expo-animation`                                                                |
| Jank, re-renders, startup, bundle size                     | `react-native-best-practices`                                                   |
| Builds, TestFlight, Play tracks, store metadata (Phase 12) | `eas-app-stores`; `eas-update` for OTA                                          |
| Dev client builds                                          | `expo-dev-client`                                                               |
| Third-party integration pattern                            | `expo-examples`                                                                 |
| Before the push (Phase 10)                                 | `/security-review` on the whole branch                                          |
| Hard bug or regression                                     | `diagnosing-bugs`                                                               |

The Expo MCP server (`mcp__expo__*`) is available for versioned docs search, EAS build
status and logs; prefer `search_documentation` / `read_documentation` over memory.

### Verification bar before "done"

- `npm run check` green (typecheck + lint + tests); no new lint warnings.
- For screen, camera, notification or storage changes: run on a device or emulator and
  say what was exercised. Do not report "done" from a type-check alone.
- Both locale files updated together; no new hardcoded English in screens.
- No new `"safe"` / `"low"` / score / confidence fallbacks (see Medical safety rules).

### Communication

- Lead with the outcome; cite code as `path:line`.
- Finish a phase with a short recap of what changed, what was verified, and what is next,
  then stop and wait; do not start the next phase unasked.

### Working rules

- Do not guess file contents or APIs; read the file, fetch the versioned doc.
- Verify before finishing: `npx tsc --noEmit` clean, app runs on a device or emulator
  for anything touching screens, camera, notifications or storage.
- Commits are authored by the owner alone: no AI attribution, no `Co-Authored-By`.
- Never push, open a PR, run `eas submit`, or change store/EAS config without an
  explicit OK in the current conversation.
- Ask before anything destructive to stored data (clearing AsyncStorage keys, cache dirs).
