/**
 * Versioned AsyncStorage stores. Each store is `{ schemaVersion, items }` and declares the
 * migrations that bring older payloads forward, so a shape change is a new migration, not an
 * ad-hoc branch in a service. Pre-versioning payloads (a bare array) are treated as version 0.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { logger } from "../utils/logger";

export interface StoreEnvelope<T> {
  schemaVersion: number;
  items: T[];
}

/** Migration from version `from` to `from + 1`. Receives and returns the items array. */
export type Migration = (items: unknown[]) => unknown[];

export interface StoreDefinition<T> {
  key: string;
  /** Current version; must equal `migrations.length`. */
  version: number;
  /** migrations[i] upgrades version i → i + 1. */
  migrations: Migration[];
  /** Optional per-item guard applied after migration; items failing it are dropped and logged. */
  isValid?: (item: unknown) => item is T;
}

export function defineStore<T>(def: StoreDefinition<T>): StoreDefinition<T> {
  if (def.version !== def.migrations.length) {
    throw new Error(`Store ${def.key}: version ${def.version} but ${def.migrations.length} migrations`);
  }
  return def;
}

function unwrap(raw: unknown): StoreEnvelope<unknown> {
  if (Array.isArray(raw)) return { schemaVersion: 0, items: raw };
  if (raw && typeof raw === "object" && Array.isArray((raw as StoreEnvelope<unknown>).items)) {
    const env = raw as StoreEnvelope<unknown>;
    return { schemaVersion: Number.isInteger(env.schemaVersion) ? env.schemaVersion : 0, items: env.items };
  }
  return { schemaVersion: 0, items: [] };
}

/** Where a corrupt payload is parked; the suffix keeps every incident. */
export function corruptBackupKey(key: string, now: number = Date.now()): string {
  return `${key}:corrupt:${now}`;
}

/**
 * Read, migrate forward if needed (persisting the result), and return the items.
 * Throws when AsyncStorage itself fails; callers must not treat that as "empty" (a write after a
 * failed read would wipe the store).
 */
export async function readStore<T>(def: StoreDefinition<T>): Promise<T[]> {
  const json = await AsyncStorage.getItem(def.key);
  if (!json) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    // Never silently overwrite someone's health data: park the payload under a backup key so it
    // can be recovered, then start empty (D-037).
    logger.error(`Store ${def.key}: corrupt JSON, keeping a backup and starting empty`, error);
    try {
      await AsyncStorage.setItem(corruptBackupKey(def.key), json);
    } catch (backupError) {
      logger.error(`Store ${def.key}: could not write the corrupt backup`, backupError);
    }
    return [];
  }

  const env = unwrap(parsed);
  let items = env.items;
  let migrated = false;
  for (let v = env.schemaVersion; v < def.version; v++) {
    items = def.migrations[v](items);
    migrated = true;
  }

  if (def.isValid) {
    const before = items.length;
    items = items.filter(def.isValid);
    if (items.length !== before) {
      logger.warn(`Store ${def.key}: dropped ${before - items.length} invalid item(s)`);
      migrated = true;
    }
  }

  if (migrated) await writeStore(def, items as T[]);
  return items as T[];
}

export async function writeStore<T>(def: StoreDefinition<T>, items: T[]): Promise<void> {
  const env: StoreEnvelope<T> = { schemaVersion: def.version, items };
  await AsyncStorage.setItem(def.key, JSON.stringify(env));
}

export async function clearStore<T>(def: StoreDefinition<T>): Promise<void> {
  await AsyncStorage.removeItem(def.key);
}
