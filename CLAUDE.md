# NutriScan

Expo / React Native app for people with chronic kidney disease (CKD). Photograph, type or
scan (barcode) a food; Gemini recognises it and writes a short explanation, the numbers come
from a bundled food table (or the package label, or a flagged model estimate), and the verdict
is arithmetic in app code, checked against the usual day. Keeps health reminders.
English and Gujarati. Designed for people with CKD; each install serves **exactly one person** (D-059: no
people list, no person switcher): no backend, no auth, everything on the device (AsyncStorage and two SQLite
databases).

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
npm run locales:check           # en.json keys no code in src/ references (scripts/check-locales.mjs)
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
- **Navigation is `@react-navigation/native-stack`, not Expo Router.** Screens are registered in
  `App.tsx` (every route `headerShown: false`; screens draw their own `ScreenHeader`); params are
  typed in `src/types/navigation.ts`. AddReminder and HistoryRemove are `formSheet` routes
  (`src/navigation/sheets.ts`). Do not migrate to Expo Router unless the plan says so.
- UI: an in-house kit in `src/components/ui/` on a semantic theme (`src/theme/`): `useAppTheme()`
  gives colours/spacing/radii/typography/shadows; `makeStyles(theme => styles)` replaces
  `StyleSheet.create`. Light and dark themes with the same keys; `ThemeProvider` resolves the user's
  mode (system / light / dark, `@NutriScan:Theme`) and takes `forcedScheme` for tests. No UI Kitten.
- **Icons are SVG** (D-048 reverses D-035): the kit `Icon` (`react-native-svg`) draws the
  prototype's 24-grid stroke symbols from `src/components/ui/icons/paths.ts`, which is **generated**
  by `node scripts/extract-icons.mjs` from `scripts/icons/sprite.html` (the only icon source). Kit
  components take `symbol: IconName`; there is no icon font and no `icon` prop. A missing glyph is a
  new `<symbol id="i-…">` in `scripts/icons/sprite.html` drawn on the 24 grid, then regenerate (`gear` was added
  that way).
- AI: Google Gemini via `src/services/ai/geminiClient.ts` (global `fetch`, `x-goog-api-key` header,
  timeout, retry on 429/5xx, structured output). Models are pinned in `src/config/index.ts`:
  `gemini-3.5-flash-lite` for text/vision, `gemini-3.1-flash-lite-image` for thumbnails (Imagen is
  shut down). `recognitionService` (what is this dish in a photo, D-039), `nutritionLookupService`
  (typed "Ask AI": a Google Search grounded lookup, then a structured extraction, D-061) and
  `explanationService` (a short explanation of numbers it is given) are the v2 calls; `geminiService`
  keeps the legacy prompts (recipes, the eval baseline). Every response is validated by the zod schemas in
  `src/services/ai/schemas.ts`; failures are `AiError` (`src/services/ai/errors.ts`) and screens
  map them with `aiErrorMessageKey()`. No SDK, no axios.
- Data: `expo-sqlite`. The bundled, read-only food table `assets/db/foods-<ver>.db` (FTS5 search,
  built by `npm run data:build` from `data/`, read by `foodTableService`) and the person's own
  `user.db` (limits, usual day, household recipes; `src/services/userDb.ts`, numbered migrations,
  never overwritten). Its `people` / `person_limits` / `usual_day_items` tables stay per person, but
  the app uses one row: `peopleService.ensurePerson()` returns the active person, else makes the
  earliest existing one active, else creates one; every other `peopleService` method takes no
  person id (D-059). Rows of other people from earlier builds are left untouched. Barcodes go to Open Food Facts first and USDA
  FoodData Central Branded Foods second (`barcodeService` combines them; `fdcBrandedService` is the USDA call).
- i18n: `i18next` + `react-i18next`; `src/i18n/locales/{en,gu}.json` are key-complete with
  each other and must stay so. Language is persisted under the AsyncStorage key `user-language`.
- Native modules in use: expo-camera (viewfinder and barcodes), expo-image-picker, expo-image,
  expo-image-manipulator (photo pipeline), expo-file-system (object API: `File` / `Directory` /
  `Paths`; never the legacy entry point), expo-sqlite, expo-notifications, expo-network
  (one `NetworkProvider` in `App.tsx`; screens read `useIsOnline()`, D-036), expo-haptics,
  expo-system-ui, expo-updates, expo-splash-screen (config plugin, not the old `splash` key),
  expo-font (static TTFs in `assets/fonts/` via its config plugin), `@expo/ui` (the date-time picker
  only), react-native-svg, react-native-reanimated + worklets (splash and press motion),
  react-native-webview (only the kit `SearchSuggestion`: Google's search chip, scripts off, D-061).
- **Expo Go for SDK 57 is not on the app stores.** Run the app with a development build
  (`npx eas-cli build --profile development`) or install Expo Go for SDK 57 from Expo CLI on
  Android. Android edge-to-edge is mandatory; all screens use `useSafeAreaInsets()`.
- EAS project is linked (`extra.eas.projectId` in `app.json`). Android builds are APK,
  internal distribution.

## Architecture

```
App.tsx                     # providers (SafeArea, Theme, Network, SplashGate, NavigationContainer) + stack
index.ts                    # registerRootComponent
src/
  screens/                  # one file per route: Home, Camera, Barcode, Confirm, Portion, Results,
                            #   TextSearch, RecipeSearch, RecipeDetails, UsualDay, Settings,
                            #   History, HistoryRemove, Reminders, AddReminder; KitGallery (dev only)
  components/               # HistoryParts (History and HistoryRemove rows); MedicalDisclaimer
                            #   (Settings); WebSources (Portion and Results: sources + Google's chip)
    ui/                     #   the component kit (see Conventions); icons/paths.ts is generated
  services/                 # singletons, default-exported instances
    ai/                     #   geminiClient (transport), schemas (zod + units), errors (AiError)
    db/                     #   SQLite adapters (expo / node), food-table schema, search text
    recognitionService.ts   #   v2: photo → dish candidates (table hits + model reading)
    nutritionLookupService.ts #  v2: typed "Ask AI" → per-100 g estimates by state, from a web lookup (D-061)
    explanationService.ts   #   v2: short explanation of the computed numbers
    geminiService.ts        #   legacy prompts (recipes, eval baseline)
    foodTableService.ts     #   bundled food table: search, getById, scale
    peopleService.ts        #   the one person's limits and usual day (user.db), ensurePerson()
    userDb.ts               #   user.db migrations
    barcodeService.ts       #   barcode lookup: Open Food Facts, then USDA to fill gaps
    fdcBrandedService.ts    #   USDA FoodData Central Branded Foods by barcode (api.data.gov key)
    photoPipeline.ts        #   resize + JPEG before upload
    imageGenerationService.ts #  Gemini image model calls, disk cache + serial queue
    searchHistoryService.ts #   AsyncStorage, last 500 checks (v3 envelope)
    reminderService.ts      #   AsyncStorage + expo-notifications scheduling
    storage.ts              #   versioned AsyncStorage envelope + migrations (D-029)
  hooks/                    # useLoad / useFocusLoad (reads with loading / error), useFoodSearch
  navigation/               # sheets.ts (formSheet options)
  network/                  # NetworkProvider + useIsOnline (expo-network, D-036)
  splash/                   # SplashGate (native splash hand-off) + motion
  utils/                    # verdict (bands, day fit, portions, PRAL, additives), dishAnalysis,
                            #   checkHistory, highlight, foodName, reminderDisplay, logger
  types/                    # nutrition.ts (legacy analysis shape), analysis.ts, navigation.ts
  i18n/                     # i18n.ts + locales/
  theme/                    # tokens (primitives), theme (semantic AppTheme), ThemeProvider, tones
  config/index.ts           # API URLs, model names, limits
  constants/ckdLimits.ts    # CKD_DAILY_LIMITS, DAILY_LIMIT_UNITS, SERVING_BANDS
assets/                     # icon, adaptive-icon, splash, notification icon, fonts/, db/
data/                       # food-table sources (aliases, household recipes, SOURCES.md)
scripts/                    # build-food-table, extract-icons, check-locales, build-fonts
eval/                       # offline AI evaluation harness
```

**Data flow.** Camera (photo) → Confirm (recognition: food-table candidates plus the model's own
reading) → Portion (grams) → Results. TextSearch (typed dish): a table hit goes straight to Portion;
"Ask AI" (D-061) runs `nutritionLookupService` behind a waiting screen (the Confirm route, no choice
to make) and replaces itself with Portion, carrying the AI's per-100 g estimates in `aiLookup`: one
per state (dry / cooked) for a food sold dry, picked on Portion and never assumed. Barcode → Portion.
Results computes everything locally: per-serving bands and the usual-day fit come from
`utils/verdict.ts` on food-table, label or (flagged) model numbers; Gemini only writes the optional
explanation. Results saves the check to search history and can add the food to the usual day.
RecipeSearch → RecipeDetails → Results (per-serving estimate). Home shows the usual day as gauges
(or "Set up your usual day" while it is empty) and the recent checks; older history items open
through their stored `nutritionData`. No prompt carries the person's intake or limits. There is no
food log (D-042): "does this fit today" is the item on top of the usual day. Daily limits are
edited in place in Settings; the usual day in UsualDay.

**AsyncStorage keys**: `@NutriScan:SearchHistory` and `@nutriscan_reminders` are versioned envelopes
`{ schemaVersion, items }` via `src/services/storage.ts`; a shape change is a new migration in the
store definition, never an ad-hoc branch. `@NutriScan:GeneratedImageCache` (image index),
`@NutriScan:Theme` and `user-language` are plain values. `@NutriScan:FoodLog` may still exist on
devices from before the removal; nothing reads or deletes it (no destructive data action). **Reads
throw on storage failure** (D-037): never catch and return `[]` in a service, because every write
starts from a read and an empty fallback would wipe the store on the next write; a corrupt payload
is parked under `<key>:corrupt:<timestamp>` and the store starts empty. Limits and the usual day
live in `user.db`, not AsyncStorage.

## Environment

- `EXPO_PUBLIC_GEMINI_API` in `.env` (gitignored) for local dev; one `KEY=value` per line.
  Being `EXPO_PUBLIC_`, it is embedded in the JS bundle and extractable from the APK; accepted for
  a personal single-user app with the key restricted to the Gemini API and quota-capped (D-022).
  Jest gets a dummy key from `jest.setup.js`.
- EAS builds read the Gemini key from EAS environment variables: each `eas.json` profile sets
  `environment` (development / preview / production). **One key is shared by all three**
  (single-user app, no per-env keys). Set it once:
  `eas env:set --name EXPO_PUBLIC_GEMINI_API --value <key> --environment development --environment preview --environment production --visibility sensitive`
  (also how to rotate it).
  Never put the key in `eas.json`.
- `EXPO_PUBLIC_DATA_GOV_API` (optional, same `.env`, its own line): the free api.data.gov key for the
  USDA barcode lookup, sent in the `X-Api-Key` header. Embedded in the bundle like the Gemini key; it
  only reads public data. Unset, the USDA layer is skipped. Jest leaves it unset; tests that need it set
  `config.fdc.apiKey` themselves. EAS builds read it from EAS environment variables, set with the same
  `eas env:set` command as the Gemini key.
- `.github/workflows/check.yml` runs typecheck, lint, format:check and tests on push / PR.

## Medical safety rules

These override convenience. They came out of the 2026-10 audit; Phase 3 enforced them in the
screens and Phase 4 adds the validation layer.

- **Never default to "safe".** If an amount, a band, a `renalDiet` flag, a level or a score is
  missing or fails validation, show an explicit _unknown_ state (grey, neutral copy). Do not fall
  back to `"safe"`, `"low"`, a score of 8, or confidence 1. Compute with `src/utils/verdict.ts`
  (`isUsableAmount`, `nutrientBand`, `servingVerdict`, `fitsUsualDay`, `recommendedPortionGrams`,
  `pral`, `phosphateAdditiveFlag`; unknown in, unknown out) and render with the kit
  (`VerdictBlock`, `NutrientCard`, `Gauge`) or `BandTag`; never hand-roll a status → colour switch
  in a screen.
- Safety is never colour-only: pair every coloured dot or level with text or an icon.
- Potassium, phosphorus and sodium are the headline nutrients; keep them prominent.
- Units are pinned in `src/services/db/foodSchema.ts` (`NUTRIENT_COLUMNS`), `src/services/ai/schemas.ts`
  descriptions and `src/types/nutrition.ts`: kcal; macros g; minerals mg (selenium mcg); vitamins A
  and D in IU, K/B12/folate mcg, the rest mg. UI labels must match. Never mix.
- Dates are the **device's local day** (`new Date()` and the local getters), never `toISOString()`
  (UTC) for anything shown as a day. The code is timezone-agnostic by design (D-030).
- Model output is untrusted input: every call goes through `generateJson()` with a zod schema;
  a parse failure is an `AiError("invalid_response")` shown as an error, never a default. A Google
  Search grounded answer (`generateGroundedText()`) is text written from web pages: it is never shown
  or used as numbers directly, only passed (quoted as data) to a `generateJson()` extraction.
- An AI estimate for a food sold dry (pulses, rice, pasta) carries its state (`ModelEstimate.state`:
  dry / cooked). 100 g dry has about three times the minerals of 100 g cooked, so the state is shown
  with the numbers and chosen by the user; never preselect it unless the typed text states it (D-061).
  The app reads that from the text itself (`statedStateOf`, a fixed word list), never from the model;
  a lone dry or cooked estimate is offered for the user to confirm, not used. A dry and a cooked
  estimate are checked against each other (`reconcileForms`, `MIN_DRY_TO_COOKED`): energy not
  clearly apart drops the dry one, and the cooked one too when either looks like a dry good; a
  mineral not clearly apart is unknown in both. Potassium or phosphorus of 0 is unknown unless the
  food is pure fat or pure sugar (fat or carbohydrate at least 95 g per 100 g): low protein or low
  energy proves nothing (fruit, juice, coffee).
- A barcode product's values each carry a source (`NutrientSource`): `label` → `label_dv` (USDA, worked
  out from the label's % Daily Value; shown with "≈") → `off_estimate` (Open
  Food Facts, from ingredients) → `ai_estimate` (`labelEstimateService`: from the ingredient list and /
  or a web search for the product's own nutrition facts; without an ingredient list only a value whose
  number is in the search notes) → `ai_guess` (no ingredient list and no web
  page: name, brand and category only; shown as "Rough AI guess") → `unknown`. A lower layer never
  replaces a higher one (one exception, between the two label sources: a mineral on which the Open Food
  Facts and USDA labels conflict takes the higher value, `mergeLabelLayers`), every estimate shows "≈" with its source tag, and caps and the macro check
  still apply (D-060, D-062).
- Google's terms for Search grounding: the Search Suggestions chip (kit `SearchSuggestion`) is shown
  with any answer the search call produced; the chip HTML is never stored (navigation params only) and
  source links are not kept at all (`sources` is site names).
- Default daily CKD limits live in `src/constants/ckdLimits.ts` (`CKD_DAILY_LIMITS`,
  `DAILY_LIMIT_UNITS`, per-serving `SERVING_BANDS`); the person's own limits are in `user.db`
  (`peopleService.getLimits()` / `setLimits()`). Never hardcode 2000 / 800 / 1500 in a screen or prompt again.

## Conventions

- Every user-facing string goes through `t("namespace.key")`; add the key to **both**
  `en.json` and `gu.json` in the same change. Namespaces: `common`, `home`, `camera`, `barcode`,
  `confirm`, `portion`, `textSearch`, `results`, `verdict`, `recipeSearch`, `recipeDetails`,
  `usualDay`, `settings`, `history`, `reminders`, `safety` (the disclaimer), `kit`, `kitGallery`,
  `ai`. Dynamic keys use a literal prefix (``t(`results.source.${kind}`)``) so
  `npm run locales:check` can see them; it reports keys nothing references.
- Services never call `Alert.alert`; they throw, screens decide what to show.
- Error presentation (D-038): load failures render `ErrorState` (`inline` for one section) with
  `Try again` and, off the root screen, `Back`; non-blocking problems (offline, a secondary save
  that failed, a failed add to the usual day) render the kit `Notice` where the user is looking; success is
  shown in place (button flips to "Added", a success `Notice`), never an alert. `Alert.alert` is
  only for confirmations (delete, clear all) and failures of an already-confirmed action. Every
  loading or error state has a way back (a `ScreenHeader` with `onBack`).
- Offline (D-036): `Screen` shows the offline banner by itself (`offlineBanner="inset"` on hero
  screens with `safeTop={false}`, `"none"` on the camera). AI actions check `useIsOnline()`:
  disabled control + `Notice tone="warning"` with `common.offlineAction`; image generation uses
  the disk cache only. History, the usual day, limits and reminders work offline. Results and RecipeDetails
  retry once when the connection returns.
- Screens compose the kit (`Screen`, `ScreenHeader` / `BackButton`, `AppText`, `Button`,
  `IconButton`, `Icon`, `Card`, `Chip`, `Input`, `Segmented`, `Toggle`, `ThemeToggle` /
  `ThemeModePicker`, `LanguageToggle`, `Notice`, `OfflineBanner`, `LoadingState` / `Skeleton` /
  `Spinner`, `EmptyState`, `ErrorState`, `FooterBar`, `Dock`, `Gauge` / `GaugeLegend`,
  `NutrientCard`, `VerdictBlock`, `SourceLine`, `BrandMark`, `ListRow`, `BandTag` / `SourceTag`,
  `Tile`, `Thumb`, `SearchSuggestion`); there is no person chip, avatar or person row (D-059). They never define
  their own header, footer, card, chip, spinner, empty state or nutrient card. Missing variant →
  extend the kit, used from at least two places. Icons are kit `symbol` names only (no icon font).
- No hex / rgba literals in `src/screens` or `src/components` (ESLint `no-restricted-syntax`):
  colours come from `useAppTheme().colors` or `toneColors(theme, tone)`. Text only via `AppText`
  variants (nothing below `tiny` = 12 pt). Shadows only `theme.shadows`. Touch targets ≥ 44;
  icon-only controls take an `accessibilityLabel` (IconButton requires it).
- Numbers render through `formatNumber` (`APPROX` "≈" before estimates) with the unit from
  `common.units.*`; a missing amount renders "Not available" (`NutrientCard`, `verdict.notAvailable`),
  never 0. Status colours come from a `Tone` (`toTone` / `BAND_PRESENTATION` in `utils/verdict`),
  never a switch.
- Navigation: every screen is `ScreenProps<"Name">` from `src/types/navigation.ts`; Results takes
  `ResultsParams` (`source`, `grams`, `foodId`, `modelEstimate?`, `barcode?`, `photoUri?`,
  `historyId?`; history items saved before the rebuild open with `weight` + `nutritionData`), never
  calories/confidence/summary at the top level. `ResultsSource` keeps `"foodLog"` only because
  older history items may carry it; Results treats it like `"history"`.
- Imports: `import geminiService from ".../geminiService"` (camelCase instance); image helpers are
  named exports (`import { generateFoodImage } from ".../imageGenerationService"`).
- Use `useSafeAreaInsets()` for top and bottom spacing (Android edge-to-edge is on);
  do not hardcode status-bar or nav-bar paddings.
- Prompts live only in the AI services (`recognitionService`, `nutritionLookupService`,
  `explanationService`, `geminiService`). They do not spell out JSON shapes: the zod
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
