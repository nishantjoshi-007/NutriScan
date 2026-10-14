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

/** The envelope for a payload, or null when it has neither the envelope nor the legacy array shape. */
function unwrap(raw: unknown): StoreEnvelope<unknown> | null {
  if (Array.isArray(raw)) return { schemaVersion: 0, items: raw };
  if (raw && typeof raw === "object" && Array.isArray((raw as StoreEnvelope<unknown>).items)) {
    const env = raw as StoreEnvelope<unknown>;
    return { schemaVersion: Number.isInteger(env.schemaVersion) ? env.schemaVersion : 0, items: env.items };
  }
  return null;
}

/** Where a corrupt payload is parked; the suffix keeps every incident. */
export function corruptBackupKey(key: string, now: number = Date.now()): string {
  return `${key}:corrupt:${now}`;
}

/**
 * Never silently overwrite someone's health data: park the payload under a backup key so it can be
 * recovered, then reset the key to an empty envelope so the payload is parked once, not on every
 * read (AsyncStorage on Android caps at 6 MB). If the backup write fails the key is left as it is.
 */
async function parkAndReset<T>(def: StoreDefinition<T>, json: string, problem: string): Promise<T[]> {
  logger.error(`Store ${def.key}: ${problem}, keeping a backup and starting empty`);
  try {
    await AsyncStorage.setItem(corruptBackupKey(def.key), json);
  } catch (backupError) {
    logger.error(`Store ${def.key}: could not write the corrupt backup, leaving the payload in place`, backupError);
    return [];
  }
  await writeStore(def, []);
  return [];
}

/**
 * Read, migrate forward if needed (persisting the result), and return the items.
 * Throws when AsyncStorage itself fails; callers must not treat that as "empty" (a write after a
 * failed read would wipe the store).
 */
export async function readStore<T>(def: StoreDefinition<T>): Promise<T[]> {
  const json = await AsyncStorage.getItem(def.key);
  if (!json) return [];

  let env: StoreEnvelope<unknown> | null = null;
  let problem = "corrupt JSON";
  try {
    env = unwrap(JSON.parse(json));
    if (!env) problem = "unexpected shape";
  } catch (error) {
    logger.error(`Store ${def.key}: could not parse the payload`, error);
  }
  if (!env) return parkAndReset(def, json, problem);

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
