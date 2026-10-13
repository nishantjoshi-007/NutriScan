# Food table sources

The bundled table `assets/db/foods-<dataVersion>.db` is built by `scripts/build-food-table.ts` from the
files below (D-039, D-044). The raw downloads are not committed; put them in `data/raw/` (gitignored)
and run `npm run data:build`. The script refuses any file whose SHA-256 differs from the one pinned here
and in the script.

Current table: `foods-2026.10.1.db`, data version `2026.10.1`, schema version 1, built 2026-10-12,
4,538,368 bytes, SHA-256 `10f043f69b88ba9f1200a30d4ec78dca9137e89d54daabc86d6a00512710e6cd`
(a rebuild from the same inputs with `--date 2026-10-12` is byte-identical).
6,445 foods (FNDDS 5,431, INDB 1,014, household 0), 17,747 portions, 6,607 aliases.

## 1. USDA FNDDS 2021–2023

|            |                                                                                                                                                                                                                                                                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Publisher  | U.S. Department of Agriculture, Agricultural Research Service (FoodData Central)                                                                                                                                                                                                                                                  |
| Dataset    | Food and Nutrient Database for Dietary Studies 2021–2023, FDC "Survey (FNDDS)" JSON release 2024-10-31                                                                                                                                                                                                                            |
| Licence    | Public domain, CC0 1.0. USDA asks that FoodData Central be credited.                                                                                                                                                                                                                                                              |
| URL        | https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_survey_food_json_2024-10-31.zip (listed on https://fdc.nal.usda.gov/download-datasets/)                                                                                                                                                                                    |
| File       | `FoodData_Central_survey_food_json_2024-10-31.zip`, 3,835,292 bytes, one entry `surveyDownload.json` (66,294,426 bytes)                                                                                                                                                                                                           |
| SHA-256    | `dfb06ae7ddc397ccd570b91c14b75438ab2ba39f64f22d321f61d4a52a77f3eb`                                                                                                                                                                                                                                                                |
| Downloaded | 2026-10-12                                                                                                                                                                                                                                                                                                                        |
| Used       | All 5,432 foods except "Milk, human" (2705383), which has no nutrient data: 5,431 rows, `source = fndds`, `licence = CC0-1.0`, `data_quality = reference`. No categories were dropped: the table stays at 4.3 MB, under the 6 MB budget. Household portions from `foodPortions`, except FNDDS's "Quantity not specified" default. |

Attribution (shown in the app):

> U.S. Department of Agriculture, Agricultural Research Service, Beltsville Human Nutrition Research
> Center. FoodData Central: Food and Nutrient Database for Dietary Studies 2021–2023 (released October
> 2024). fdc.nal.usda.gov. Public domain (CC0 1.0).

Note: FNDDS foods are "as eaten" in the US and cooked grains and legumes assume US-style salting
(cooked white rice Na 245 mg/100 g, cooked lentils Na 233).

## 2. INDB, Indian Nutrient Databank

|            |                                                                                                                                                                                                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authors    | Anuvaad Solutions (New Delhi) and the University of Edinburgh (Jaacks lab)                                                                                                                                                                                                                                |
| Paper      | Vijayakumar A, Dubasi HB, Awasthi A, Jaacks LM. Development of an Indian Food Composition Database. Curr Dev Nutr 2024;8(7):103790. doi:10.1016/j.cdnut.2024.103790 (CC BY)                                                                                                                               |
| Licence    | **Unstated.** The GitHub repository has no licence file (GitHub API `license: null`, checked 2026-10-12); the paper is CC BY and the authors call the data "open-access". D-044 accepts this for the private family app. Every INDB row carries `licence = "unstated"` so the attribution screen says so. |
| Repository | https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-, commit `fbdb62bec519c6e2468582a799fb47e194b42558` (last push 2025-04-08)                                                                                                                                                                 |
| URL        | https://raw.githubusercontent.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-/fbdb62bec519c6e2468582a799fb47e194b42558/INDB.xlsx                                                                                                                                                                         |
| File       | `INDB.xlsx`, 1,063,585 bytes                                                                                                                                                                                                                                                                              |
| SHA-256    | `65f91911de09ebdb4b80c4a3dc3ff372a35420e05444239d8df8a42e8b5b9ecf`                                                                                                                                                                                                                                        |
| Downloaded | 2026-10-12                                                                                                                                                                                                                                                                                                |
| Used       | All 1,014 recipes (the file holds recipes only, per 100 g and per serving): `source = indb`, `licence = unstated`, `data_quality = uncurated`. One portion per recipe where INDB gives a serving: grams = 100 × per-serving kcal / per-100 g kcal (consistent with potassium to within 1% for every row). |

Also downloaded for reference, not read by the build: `README.md` (7,970 bytes, SHA-256
`7ad80fdf72c3a716a49b1974fc87f99dcac61e227e6a2d4cceb9fd8174c86520`) and `Units.xlsx` (28,353 bytes,
SHA-256 `d5b67731b5453584f8c77a5ee1a7613476872b82375b6a1c952dcd7fb36cda34`), same commit.

Attribution (shown in the app):

> Vijayakumar A, Dubasi HB, Awasthi A, Jaacks LM. Development of an Indian Food Composition Database.
> Current Developments in Nutrition 2024;8(7):103790. doi:10.1016/j.cdnut.2024.103790. Data by Anuvaad
> Solutions and the University of Edinburgh.

with the note: "No licence is stated for the data (the authors call it open-access). Recipe values are
computed from ingredients, mostly from the Indian Food Composition Tables 2017, without cooking-yield
correction, and have not been checked against a second source."

Caveats, all reasons the rows are `uncurated`:

- Values are computed from ingredient tables without yield correction; related dishes disagree (plain
  khichdi K 69 mg/100 g vs rice-dal porridge khichdi 466; dhokla 287 vs khaman 92), and some rows are
  plainly wrong (OSR154 "Classic seasoned black beans" Na 7,989 mg/100 g; ASC096 chapati vitamin D
  ~7.5 µg/100 g). Curate before trusting.
- INDB stores missing ingredient data as 0, so a 0 in an INDB row may mean "not measured".
- Serving weights are derived and some are implausible (ASC368 peanut cutlet: "1 cutlet" = 339 g); the
  grams are always shown next to the label.
- The recipe values derive mostly from IFCT 2017 ingredient data (below). They are computed aggregates,
  not IFCT rows, but this is the closest the table comes to IFCT.

## 3. IFCT 2017: not bundled

The Indian Food Composition Tables 2017 (ICMR-NIN) state: "no part of this publication can be stored or
reproduced in any electronic format for creating a product without the prior written permission of the
National Institute of Nutrition". No IFCT file was downloaded and no IFCT row is in the table, although
`docs/design/implementation-plan.md` row 4 and D-044 mention it for a few ingredients. INDB's raw-food
table (largely IFCT values) is not part of `INDB.xlsx` and is not used.

## 4. Household recipes

`data/household-recipes.yaml`: the family's own dishes, computed from weighed ingredients
(`source = household`, `licence = private`, `data_quality = household`). The only entry today is a
worked example marked `draft: true`, so none are bundled yet.

## 5. Curated names

`data/aliases.yaml`: English, Gujarati script and Latin transliterations for 19 dishes, mapped to food
ids. Gujarati strings were written by a model and are marked `needs_native_check: true` until a native
speaker reads them (19 entries pending). `rotlo`, `undhiyu` and `chaas` have no source yet and map to no
food.

## Units and conversions

Every column is per 100 g as eaten, in the app's pinned units (CLAUDE.md, `src/types/nutrition.ts`).
Unknown is NULL, never 0.

| Column                                                             | FNDDS (nutrient number, unit)                                                                                                                                                                                                    | INDB (column, unit)                                                                |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| kcal                                                               | 208 kcal                                                                                                                                                                                                                         | energy_kcal                                                                        |
| protein_g, carbs_g, fat_g                                          | 203, 205 (by difference), 204 g                                                                                                                                                                                                  | protein_g, carb_g, fat_g                                                           |
| fibre_g                                                            | 291 total dietary fibre g                                                                                                                                                                                                        | fibre_g                                                                            |
| sugar_g                                                            | 269 total sugars g                                                                                                                                                                                                               | NULL: INDB reports free sugars, a different quantity                               |
| water_g                                                            | 255 g                                                                                                                                                                                                                            | NULL: not reported                                                                 |
| potassium, phosphorus, sodium, calcium, magnesium, iron, zinc (mg) | 306, 305, 307, 301, 304, 303, 309 mg                                                                                                                                                                                             | same names, mg                                                                     |
| selenium_mcg                                                       | 317 µg (= mcg)                                                                                                                                                                                                                   | selenium_ug                                                                        |
| vitamin_a_iu                                                       | IU = retinol (319) / 0.3 + beta-carotene (321) / 0.6 + (alpha-carotene (322) + beta-cryptoxanthin (334)) / 1.2, all µg: the USDA SR definition of "Vitamin A, IU". FNDDS itself gives only RAE µg, which has no single IU factor | NULL: `vita_ug` has no stated retinol / carotenoid basis, so no IU factor is exact |
| vitamin_d_iu                                                       | 328 (D2 + D3) µg × 40                                                                                                                                                                                                            | (vitd2_ug + vitd3_ug) × 40                                                         |
| vitamin_k_mcg                                                      | 430 phylloquinone µg                                                                                                                                                                                                             | vitk1_ug (K1 only, same definition)                                                |
| vitamin_c_mg, vitamin_e_mg                                         | 401, 323 (alpha-tocopherol) mg                                                                                                                                                                                                   | vitc_mg, vite_mg                                                                   |
| thiamin_mg, riboflavin_mg, niacin_mg, vitamin_b6_mg                | 404, 405, 406, 415 mg                                                                                                                                                                                                            | vitb1_mg, vitb2_mg, vitb3_mg, vitb6_mg                                             |
| vitamin_b12_mcg                                                    | 418 µg                                                                                                                                                                                                                           | NULL: not reported                                                                 |
| folate_mcg                                                         | 417 folate, total µg (not DFE)                                                                                                                                                                                                   | folate_ug                                                                          |

FNDDS units are asserted during the build; a changed unit fails it. Computed values (IU conversions, INDB
values, household recipes) are rounded to four significant figures.

## Rebuilding

```bash
mkdir -p data/raw && cd data/raw
curl -LO https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_survey_food_json_2024-10-31.zip
curl -L -o INDB.xlsx https://raw.githubusercontent.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-/fbdb62bec519c6e2468582a799fb47e194b42558/INDB.xlsx
cd ../.. && npm run data:build
```

A new data release: bump `FOOD_DATA_VERSION` in `src/services/db/foodSchema.ts` and the file name in
`src/services/db/foodTableAsset.ts`, update the pinned hashes in the script and here, rebuild, run
`npm run check`. expo-sqlite never overwrites an imported database, so the versioned file name is what
makes phones pick up the new table; the app deletes older `foods-*.db` copies.
