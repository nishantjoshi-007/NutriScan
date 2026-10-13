import {
  ftsFuzzyQuery,
  ftsPhrase,
  ftsSubstringQuery,
  matchAlias,
  normalizeSearchText,
  transliterationKey,
  trigramSimilarity,
  trigramsOf,
} from "../searchText";

describe("normalizeSearchText", () => {
  test.each([
    ["Bread, chappatti or roti", "bread chappatti or roti"],
    ["  Dāl  ", "dal"],
    ["Crème brûlée", "creme brulee"],
    ["Plain khitchdi (Plain khichri/khichdi)", "plain khitchdi plain khichri khichdi"],
    ["દાળ-ચોખાની ખીચડી", "દાળ ચોખાની ખીચડી"],
    ["ખી‍ચડી", "ખીચડી"],
    ["!!!", ""],
  ])("%p → %p", (input, expected) => {
    expect(normalizeSearchText(input)).toBe(expected);
  });

  test("keeps Gujarati vowel signs and anusvara (they are not Latin accents)", () => {
    expect(normalizeSearchText("ઊંધિયું")).toBe("ઊંધિયું");
    expect(Array.from(normalizeSearchText("ઊંધિયું"))).toHaveLength(7);
  });
});

describe("transliterationKey", () => {
  test.each([
    ["khichdi", "khichadi"],
    ["khichdi", "khichdee"],
    ["dal", "daal"],
    ["dal", "dhal"],
    ["chaas", "chhaas"],
    ["dhokla", "dhokala"],
    ["shaak", "shak"],
    ["kadhi", "kadi"],
    ["rotli", "rotlee"],
  ])("%p and %p meet", (a, b) => {
    expect(transliterationKey(a)).toBe(transliterationKey(b));
  });

  test.each([
    ["rotli", "rotla"],
    ["roti", "rotli"],
    ["thepla", "theplu"],
  ])("%p and %p stay apart", (a, b) => {
    expect(transliterationKey(a)).not.toBe(transliterationKey(b));
  });

  test("null for anything but plain Latin words", () => {
    expect(transliterationKey("ખીચડી")).toBeNull();
    expect(transliterationKey("7up")).toBeNull();
    expect(transliterationKey("")).toBeNull();
  });
});

describe("trigrams", () => {
  test("count code points, as SQLite's trigram tokenizer does", () => {
    expect(trigramsOf("ખીચ")).toEqual(["ખીચ"]);
    expect(trigramsOf("abcd")).toEqual(["abc", "bcd"]);
    expect(trigramsOf("ab")).toEqual([]);
  });

  test("similarity: misspellings score high, unrelated words low", () => {
    expect(trigramSimilarity("khichadi", "khichdi")).toBeGreaterThan(0.45);
    expect(trigramSimilarity("chapati", "chappatti")).toBeGreaterThan(0.45);
    expect(trigramSimilarity("khichadi", "cheesecake")).toBeLessThan(0.2);
    expect(trigramSimilarity("dal", "dal")).toBe(1);
  });
});

describe("FTS5 query building never lets input become syntax", () => {
  test("phrases are quoted with inner quotes doubled", () => {
    expect(ftsPhrase('a"b')).toBe('"a""b"');
  });

  test("substring query: words of 3+ characters ANDed", () => {
    expect(ftsSubstringQuery("dal rice")).toBe('"dal" AND "rice"');
    expect(ftsSubstringQuery("ખીચ")).toBe('"ખીચ"');
    expect(ftsSubstringQuery("da")).toBeNull();
  });

  test("fuzzy query: the query's trigrams ORed, none across a space", () => {
    expect(ftsFuzzyQuery("dal")).toBe('"dal"');
    expect(ftsFuzzyQuery("dal ri")).toBe('"dal"');
    expect(ftsFuzzyQuery("khichadi")?.split(" OR ")).toHaveLength(6);
  });
});

describe("matchAlias tiers", () => {
  test("exact > prefix > word prefix > substring > fuzzy", () => {
    const exact = matchAlias("roti", "roti")!;
    const prefix = matchAlias("roti", "rotisserie chicken")!;
    const word = matchAlias("roti", "bread chappatti or roti x")!;
    const sub = matchAlias("oti", "roti")!;
    const fuzzy = matchAlias("khichadi", "khichdi")!;
    expect(exact.kind).toBe("exact");
    expect(prefix.kind).toBe("prefix");
    expect(word.kind).toBe("word-prefix");
    expect(sub.kind).toBe("substring");
    expect(fuzzy.kind).toBe("fuzzy");
    expect(exact.score).toBeGreaterThan(prefix.score);
    expect(prefix.score).toBeGreaterThan(word.score);
    expect(word.score).toBeGreaterThan(sub.score);
    expect(sub.score).toBeGreaterThan(fuzzy.score);
  });

  test("a closer length ranks higher within a tier", () => {
    expect(matchAlias("rot", "roti")!.score).toBeGreaterThan(matchAlias("rot", "rotisserie chicken")!.score);
  });

  test("transliteration key match only when both keys are given", () => {
    expect(matchAlias("khichadee", "khichdi", "kcdi", "kcdi")).toEqual({ kind: "transliteration", score: 0.85 });
    expect(matchAlias("khichadee", "khichdi", "kcdi", null)?.kind).toBe("fuzzy");
  });

  test("no match", () => {
    expect(matchAlias("banana", "khichdi")).toBeNull();
    expect(matchAlias("", "khichdi")).toBeNull();
  });
});
