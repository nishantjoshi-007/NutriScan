// Node stub for src/services/db/expoSqlite.ts: the same bundled food table, opened read-only with
// node:sqlite (the adapter Jest and the data build use) instead of expo-sqlite + expo-asset.
// user.db is not available under Node; nothing in the eval needs it.
import { fileURLToPath } from "node:url";
import { FOOD_DB_FILE_NAME } from "../../../src/services/db/foodSchema.ts";
import { openNodeDatabase } from "../../../src/services/db/nodeSqlite.ts";

const FOOD_DB_PATH = fileURLToPath(new URL(`../../../assets/db/${FOOD_DB_FILE_NAME}`, import.meta.url));

export const USER_DB_FILE_NAME = "user.db";

export async function openBundledFoodDatabase() {
  return openNodeDatabase(FOOD_DB_PATH, { readOnly: true });
}

export async function openUserDatabase() {
  throw new Error("eval: user.db is not available under Node");
}

export function wrapExpoDatabase() {
  throw new Error("eval: expo-sqlite is not available under Node");
}
