import en from "../locales/en.json";
import gu from "../locales/gu.json";

/** Every leaf key path of a locale file, e.g. "verdict.band.low". */
function leafKeys(node: unknown, prefix = ""): string[] {
  if (node === null || typeof node !== "object") return [prefix];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
    leafKeys(v, prefix ? `${prefix}.${k}` : k)
  );
}

function leafValue(dict: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], dict);
}

describe("locales", () => {
  test("en and gu are key-complete with each other", () => {
    expect(leafKeys(gu).sort()).toEqual(leafKeys(en).sort());
  });

  test("every value is a non-empty string", () => {
    for (const [name, dict] of [
      ["en", en],
      ["gu", gu],
    ] as const) {
      for (const key of leafKeys(dict)) {
        const value = leafValue(dict, key);
        expect({ name, key, ok: typeof value === "string" && value.trim().length > 0 }).toEqual({
          name,
          key,
          ok: true,
        });
      }
    }
  });
});
