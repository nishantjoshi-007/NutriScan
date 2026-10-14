import AsyncStorage from "@react-native-async-storage/async-storage";
import { defineStore, readStore } from "../storage";

const def = defineStore<{ id: number }>({ key: "@Test:Store", version: 1, migrations: [(items) => items] });

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

async function backups() {
  return (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(`${def.key}:corrupt:`));
}

describe("readStore corrupt payloads (D-037)", () => {
  test("two reads of corrupt JSON park one backup and leave a valid empty envelope", async () => {
    await AsyncStorage.setItem(def.key, "{not json");
    expect(await readStore(def)).toEqual([]);
    expect(await readStore(def)).toEqual([]);
    const keys = await backups();
    expect(keys).toHaveLength(1);
    expect(await AsyncStorage.getItem(keys[0])).toBe("{not json");
    expect(JSON.parse((await AsyncStorage.getItem(def.key))!)).toEqual({ schemaVersion: 1, items: [] });
  });

  test("a failed backup write leaves the original payload in place", async () => {
    await AsyncStorage.setItem(def.key, "{not json");
    // The backup is the first write and fails; the key must then be left untouched.
    jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("quota"));
    expect(await readStore(def)).toEqual([]);
    expect(await AsyncStorage.getItem(def.key)).toBe("{not json");
  });

  test.each([
    ["items: null", '{"items":null}'],
    ["an object without items", '{"foo":1}'],
    ["a string", '"hello"'],
  ])("valid JSON of the wrong shape (%s) is backed up, not wiped", async (_n, payload) => {
    await AsyncStorage.setItem(def.key, payload);
    expect(await readStore(def)).toEqual([]);
    const keys = await backups();
    expect(keys).toHaveLength(1);
    expect(await AsyncStorage.getItem(keys[0])).toBe(payload);
    expect(JSON.parse((await AsyncStorage.getItem(def.key))!)).toEqual({ schemaVersion: 1, items: [] });
  });

  test("a legacy bare array still migrates without a backup", async () => {
    await AsyncStorage.setItem(def.key, JSON.stringify([{ id: 1 }]));
    expect(await readStore(def)).toEqual([{ id: 1 }]);
    expect(await backups()).toHaveLength(0);
  });
});
