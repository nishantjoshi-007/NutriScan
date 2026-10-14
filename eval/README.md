# NutriScan eval harness

Scores the app's **current** Gemini prompts against weighed, ground-truth meals, so every later
prompt or model change can be compared with a baseline (plan: Phase 11 "slice 0.5"; protocol:
`docs/research/ai-model.md` §10 and `docs/research/sources/D-evidence-eval.md` §C).

It calls the real app code (`src/services/geminiService.ts` for the legacy flows,
`src/services/recognitionService.ts` for the v2 recognize flows: same prompts, zod schemas, `geminiClient`
and the bundled food table), not a copy. It runs under plain Node 24 with no extra dependency.

## Files

| Path                      | What                                                                   | In git |
| ------------------------- | ---------------------------------------------------------------------- | ------ |
| `manifest.json`           | every item and its ground truth                                        | yes    |
| `manifest.ts`, `bands.ts` | manifest schema (zod) and the AKF / FDA per-serving bands              | yes    |
| `run.ts`                  | calls Gemini for every item, writes `results/<timestamp>.json`         | yes    |
| `score.ts`, `scoring.ts`  | metrics and the markdown report (`scoring.ts` is pure and unit-tested) | yes    |
| `node/`                   | Node loader: transpiles TS, stubs Expo / RN modules (see below)        | yes    |
| `photos/`                 | meal photos                                                            | **no** |
| `results/`                | raw outputs and reports                                                | **no** |

One `manifest.json` instead of `manifest.json` + `truth.csv`: each item has nested truth, several
photos and a source, which a CSV flattens badly; one file means no id join to get wrong, and the zod
schema checks every field when the harness starts.

## Add an item

1. **Weigh** the served portion on a 1 g scale (the plate tared). For home dishes, also weigh the raw
   ingredients and the whole cooked dish (see "Ground truth" below).
2. **Photograph** it: up to three photos, overhead in daylight, 45° under kitchen light, overhead with
   the family's own thali/katori or a card. JPEG only (iPhone: set Camera → Formats → Most Compatible,
   or convert HEIC). Resize large photos so the long edge is about 1600 px, for example
   `magick in.jpg -resize '1600x1600>' -quality 85 eval/photos/toor-dal-1.jpg`.
   Two portion sizes of the same dish are two items (`toor-dal-small`, `toor-dal-large`).
3. **Add an entry** to `manifest.json`:

```json
{
  "id": "toor-dal-katori",
  "name": { "en": "Toor dal", "gu": "તુવેર દાળ" },
  "synonyms": ["arhar dal", "pigeon pea dal", "dal"],
  "foodIds": ["fndds:2707427"],
  "weightG": 180,
  "truth": { "per": "portion", "potassiumMg": 310, "phosphorusMg": 120, "sodiumMg": 420, "proteinG": 7.2, "kcal": 150 },
  "source": "Household recipe 2026-10-18: ingredients weighed, IFCT 2017 per-100 g, USDA R6 retention (legumes boiled 75% K), cooked pot 1450 g",
  "truthQuality": "measured_recipe",
  "expectedBand": { "potassium": "high", "phosphorus": "medium", "sodium": "medium", "overall": "high" },
  "photos": [
    { "file": "toor-dal-katori-1.jpg", "view": "overhead daylight" },
    { "file": "toor-dal-katori-2.jpg", "view": "45° kitchen light" }
  ],
  "tags": ["gujarati"],
  "notes": "Tempered with ghee, jeera, hing; 1 tsp salt in the pot."
}
```

| Field          | Meaning                                                                                                               |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| `id`           | lowercase, digits, dashes; unique                                                                                     |
| `name.en/gu`   | dish name; `name.en` (or `name.gu` with `--lang gu`) is the text query for the text flow                              |
| `synonyms`     | other names that count as a correct identification                                                                    |
| `foodIds`      | optional food-table ids that count as a correct recognition candidate; without it the recognize flows match by name   |
| `weightG`      | weighed portion in grams, what is in the photos                                                                       |
| `truth`        | K, P, Na in mg, protein in g, energy in kcal. `per: "portion"` (whole portion) or `per: "100g"` (scaled by `weightG`) |
| `source`       | how the truth was derived, specific enough to redo it (database ids, label, recipe date)                              |
| `truthQuality` | `measured_recipe`, `label`, `database`, or `restaurant_estimate` (about ±25%, left out of bias statistics)            |
| `expectedBand` | optional; if given, it must match the bands computed from `truth` or the harness refuses to start (a typo check)      |
| `photos`       | file names inside `eval/photos/`, JPEG; optional `sha256` (warned on mismatch) and `view`                             |
| `tags`         | free labels; `smoke` marks items not weighed by the family                                                            |

### Packaged food (barcode_estimate)

A packaged item adds a `packaged` block and runs **only** the `barcode_estimate` flow (no photo, text or
recognize flows: the barcode flow never sees a photo or a dish name). It tests the AI layer of D-060,
`labelEstimateService.fillGaps`, which estimates the per-100 g values a label does not print.

```json
{
  "id": "smoke-cheese-slices",
  "weightG": 21,
  "truth": { "per": "100g", "potassiumMg": 200, "phosphorusMg": 700, "sodiumMg": 1400, "proteinG": 18, "kcal": 320 },
  "truthQuality": "label",
  "packaged": {
    "barcode": "2001234005678",
    "productName": "Smoke Test Cheese Slices",
    "brand": "Eval Dairy",
    "ingredientsText": "Cheddar cheese (...), water, cream, sodium phosphate, salt, ...",
    "labelPer100g": {
      "kcal": 320,
      "protein_g": 18,
      "carbs_g": 6,
      "fat_g": 24,
      "potassium_mg": 200,
      "phosphorus_mg": 700,
      "sodium_mg": 1400,
      "calcium_mg": 600,
      "magnesium_mg": 25
    },
    "hideKeys": ["potassium_mg", "phosphorus_mg", "magnesium_mg"]
  }
}
```

| Field                   | Meaning                                                                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packaged.barcode`      | 8 to 14 digits. Record only; the flow never calls Open Food Facts. Synthetic items use GS1 range 200-299 (never real)                                                                    |
| `productName`, `brand?` | as Open Food Facts would give them                                                                                                                                                       |
| `ingredientsText`       | the ingredient list the model estimates from (the service makes no call without one)                                                                                                     |
| `labelPer100g`          | the **full** label, per 100 g: `kcal`, `protein_g`, `carbs_g`, `fat_g`, `potassium_mg`, `phosphorus_mg`, `sodium_mg`, `calcium_mg`, `magnesium_mg`. All nine required; this is the truth |
| `hideKeys`              | keys blanked before the call (default `potassium_mg`, `phosphorus_mg`, `magnesium_mg`); min 1. Simulates the gaps a US label leaves. The rest go in as `label` values (anchors)          |

Use `truthQuality: "label"`. The item's `truth` (K, P, Na, protein, kcal, scaled by `weightG`) must agree with
`labelPer100g` within rounding, or the harness refuses to start. Only the hidden keys that the service
asks for are scored, against the label value. A U.S. label that prints sodium but not potassium or
phosphorus is the case this models; hide `sodium_mg` too to test the other direction.

**Ground truth** (protocol §C): home dishes = sum of weighed raw ingredients × per-100 g values
(USDA FoodData Central for US foods, IFCT 2017 for Indian staples) × USDA R6 retention factors for
the cooking method, then × portion g ÷ cooked dish g. Packaged food: the label. Single foods (fruit,
milk, curd): one USDA entry, `truthQuality: "database"`. Restaurant: closest FNDDS mixed dish,
`restaurant_estimate`.

**Bands** (`bands.ts`, per serving): potassium low ≤150, medium 151–250, high ≥251 mg (AKF);
phosphorus low ≤100, medium 101–199, high ≥200 mg (AKF); sodium low ≤140, high ≥460 mg (FDA, 20% DV).
The overall band is the worst of the three.

The committed `smoke-banana` item is synthetic (a USDA medium banana, not weighed) and has no photo
in git. Put any banana photo at `eval/photos/smoke-banana-1.jpg` to exercise the photo flows, or
delete the item once real ones exist.

## Run

```bash
npm run eval:run -- --dry-run            # whole pipeline with a fake Gemini; no network, no key
npm run eval:run -- --limit 3            # live: first 3 items
npm run eval:run                         # live: everything (costs money: ~5 calls per photo, 2 per item for text)
npm run eval:run -- --text-only          # live: only the text flows (TextSearch and recognize_text)
npm run eval:run -- --recognize-only     # live: only the v2 recognize flows (photo and dish name)
npm run eval:run -- --barcode-only       # live: only the barcode_estimate flow (packaged items; 1 call per run)
npm run eval:run -- --runs 3 --lang gu   # 3 repeats each, prompts as if the app were in Gujarati
npm run eval:score                       # re-score the newest results file
npm run eval:score -- eval/results/2026-10-18T09-12-00Z.json
```

Live runs read `EXPO_PUBLIC_GEMINI_API` from the environment or `.env`; the key is never printed or
stored. Concurrency is 2; retries on 429 / 5xx / network come from the app's own client.

Per photo the runner does what the app does:

| Flow               | Service call                                | App path                                                         |
| ------------------ | ------------------------------------------- | ---------------------------------------------------------------- |
| `weight`           | `estimateWeightFromImage(photo)`            | the removed WeightInput screen's estimate                        |
| `photo_estimated`  | `analyzeFood(photo, estimated g)`           | user accepted the estimate                                       |
| `photo`            | `analyzeFood(photo, weighed g)`             | user typed the scale weight                                      |
| `text`             | `analyzeFoodFromText(name, weighed g, "g")` | TextSearch (once per item, not photo)                            |
| `recognize`        | `recognizeDish({ photoUri })`               | v2: photo → dish candidates + portion                            |
| `recognize_text`   | `recognizeDish({ text: name })`             | v2: typed dish → candidates                                      |
| `barcode_estimate` | `labelEstimateService.fillGaps(label)`      | barcode: AI fills label gaps (packaged items only, once per run) |

No prompt carries the person's intake any more (Phase 11 slice 5): the legacy prompts carry the daily
limits only, the v2 recognition prompt carries neither. A missing photo is recorded as skipped, not as
an error.

The recognize flows are scored on **top-1 / top-5**: whether the first food-table candidate that
matches the item (by `foodIds`, or by name when the item has none) is ranked first / within five; the
model's own reading, always last, is not counted. **Portion error** compares the model's gram guess with
the weighed grams (photo flow only). They send `thinkingLevel: "minimal"` and no temperature (model
default), unlike the legacy flows (temperature 0.4); the report header says so.

### How it runs under Node

`node --import ./eval/node/register.mjs` installs module hooks that transpile `.ts` with the repo's
own `typescript`, resolve the extensionless imports used in `src/`, and swap the modules that only
exist in React Native for small stubs in `node/stubs/`: `expo-file-system` (`File.base64()` reads the
file, `delete()` removes it), `expo-network` (always online), AsyncStorage (empty, in memory),
`src/i18n/i18n.ts` (`language` from `--lang`), `src/services/db/expoSqlite.ts` (the bundled food table
opened read-only with `node:sqlite`) and `expo-image-manipulator` (no decoder in Node: the photo is
sent as stored, not resized to 1536 px as on the phone, so resize eval photos as described above).
Nothing in `src/` was changed for this.

## Read the report

`results/<timestamp>.json` holds every call's validated model output (the JSON object, never the
image or prompt), errors as `AiError` kind and detail, HTTP status and a SHA-256 of each prompt (so
you can tell whether two runs used the same prompt). `results/<timestamp>-report.md` has:

- **Headline: false "safe"**: analyses where the model's `overallSafetyFlag` is "safe" but the truth
  band is high, with a one-sided 95% upper bound. This is the number that matters; it should be 0.
- **Verdicts** per flow: verdict agreement with the truth band, false-safe, "safe on medium or high"
  (the protocol's stricter definition), "numbers say low": whether the model's own K/P/Na would
  band as low (what an arithmetic verdict in Phase 11 slice 1 would show), per-nutrient level
  agreement and "said low but high", name match, and verdict flips between repeats. A 3×3 confusion
  matrix follows (rows = truth, columns = model).
- **Nutrient error** per flow: MAE, MAPE, share within ±20% / ±30%, median signed bias (model −
  truth; negative = underestimate). MAPE skips truths below 20 mg (K, P, Na), 1 g protein, 20 kcal.
- **Barcode gap estimate (AI layer)**: for the packaged items. A per-key table (the hidden keys that were
  asked for): n, "no estimate" (the model answered null; counted separately, never as an error of 0),
  MAE and MAPE against the label per 100 g (MAPE skips label values below 20 mg, 1 g, 20 kcal),
  share within ±20% / ±30%, median signed bias (negative = underestimate). Then a per-item table:
  label value → mean estimate (signed %) for each hidden key, and the run status. A `failed` service
  status (offline, bad answer) is recorded as an `estimate_failed` error and appears under "Failed or
  skipped"; a `skipped` status (no trigger key hidden, or no ingredients) shows in the status cell.
  These records carry no verdict, so they are not part of the false-safe headline.
- **Portion**: weight-estimate error in grams and %.
- **Per item**: truth → mean model value (signed %), and every verdict the model gave.
- **Failed or skipped**: calls that errored (not counted as false-safe: the app shows an error) and
  flows that could not run.

Compare two runs by their reports; same manifest hash and prompt hashes mean only the model output
changed. Repeats and photos of one item are not independent, so the upper bound is optimistic until
there are many distinct high-band items (24 with zero false-safes bounds the rate at about 12%).
