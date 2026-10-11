import imageGenerationService from "../imageGenerationService";

const { normalizeFoodName } = imageGenerationService;

describe("normalizeFoodName", () => {
  test("strips weight and quantity suffixes so the same food shares one cache key", () => {
    expect(normalizeFoodName("Apple 100g")).toBe("apple");
    expect(normalizeFoodName("apple 150 grams")).toBe("apple");
    expect(normalizeFoodName("  Paneer Tikka 2 pieces ")).toBe("paneer tikka");
  });

  test("collapses whitespace and lowercases", () => {
    expect(normalizeFoodName("Dal   Tadka")).toBe("dal tadka");
  });
});
