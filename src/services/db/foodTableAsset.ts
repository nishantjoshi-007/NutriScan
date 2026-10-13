/**
 * The bundled food table as a Metro asset (`.db` is in Expo's default `assetExts`, so no
 * metro.config.js is needed). The require path must be a literal; keep it equal to
 * `FOOD_DB_FILE_NAME` in ./foodSchema (src/services/__tests__/foodTableService-test.ts checks it).
 */
export const FOOD_DB_ASSET: number = require("../../../assets/db/foods-2026.10.1.db");
