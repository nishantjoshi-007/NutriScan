import { findHighlight } from "../highlight";

describe("findHighlight", () => {
  const cut = (text: string, query: string) => {
    const hit = findHighlight(text, query);
    return hit ? text.slice(hit[0], hit[1]) : null;
  };

  test("matches by the search rule and maps back to the original characters", () => {
    expect(cut("Toor-dal", "toor dal")).toBe("Toor-dal");
    expect(cut("Toor dal", "dal,")).toBe("dal");
    expect(cut("Khíchdi", "KHICH")).toBe("Khích");
    expect(cut("Lay’s Classic chips", "lay s")).toBe("Lay’s");
    expect(cut("તુવેર દાળ", "દાળ")).toBe("દાળ");
  });

  test("no hit, empty or punctuation-only query", () => {
    expect(cut("Apple", "pizza")).toBeNull();
    expect(findHighlight("Apple", "  ")).toBeNull();
    expect(findHighlight("Apple", ",,")).toBeNull();
  });
});
