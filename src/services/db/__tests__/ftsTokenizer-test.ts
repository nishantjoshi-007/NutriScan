/**
 * Evidence for FTS_TOKENIZER (foodSchema.ts): both FTS5 tokenizers indexed over the real aliases of
 * the built food table, queried the way a person types. Runs on node:sqlite (SQLite 3.50); expo-sqlite
 * on device vendors 3.50.3 with FTS5 on, so the tokenizers behave the same there.
 */
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { FOOD_DB_FILE_NAME, FTS_TOKENIZER } from "../foodSchema";
import { ftsFuzzyQuery } from "../searchText";

const DB_PATH = path.join(__dirname, "../../../../assets/db", FOOD_DB_FILE_NAME);

let mem: DatabaseSync;

beforeAll(() => {
  const src = new DatabaseSync(DB_PATH, { readOnly: true });
  const rows = src.prepare("SELECT id, norm FROM aliases").all() as { id: number; norm: string }[];
  src.close();
  mem = new DatabaseSync(":memory:");
  mem.exec(`
    CREATE VIRTUAL TABLE u USING fts5(norm, tokenize = 'unicode61');
    CREATE VIRTUAL TABLE t USING fts5(norm, tokenize = 'trigram');
    CREATE VIRTUAL TABLE u_vocab USING fts5vocab(u, 'row');
  `);
  const iu = mem.prepare("INSERT INTO u (rowid, norm) VALUES (?, ?)");
  const it = mem.prepare("INSERT INTO t (rowid, norm) VALUES (?, ?)");
  mem.exec("BEGIN");
  for (const r of rows) {
    iu.run(r.id, r.norm);
    it.run(r.id, r.norm);
  }
  // A word that shares only consonants with ખીચડી, to show what unicode61 does with vowel signs.
  iu.run(-1, "ખાચર");
  it.run(-1, "ખાચર");
  mem.exec("COMMIT");
});

afterAll(() => mem.close());

const hits = (table: "u" | "t", match: string): string[] =>
  (mem.prepare(`SELECT norm FROM ${table} WHERE ${table} MATCH ?`).all(match) as { norm: string }[]).map((r) => r.norm);

test("the table is built with the chosen tokenizer", () => {
  expect(FTS_TOKENIZER).toBe("trigram");
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const sql = (db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'aliases_fts'").get() as { sql: string }).sql;
  db.close();
  expect(sql).toContain("tokenize = 'trigram'");
});

describe("unicode61 drops Gujarati vowel signs", () => {
  test("ખીચડી is indexed as the fragments ખ and ચડ", () => {
    const terms = (mem.prepare("SELECT term FROM u_vocab").all() as { term: string }[]).map((r) => r.term);
    expect(terms).toEqual(expect.arrayContaining(["ખ", "ચડ"]));
    expect(terms).not.toContain("ખીચડી");
  });

  test("so a Gujarati prefix also matches words with other vowels (false positives)", () => {
    expect(hits("u", "ખીચ*")).toContain("ખાચર");
    expect(hits("u", "દા*")).toContain("દહીં"); // દા → દ, which also starts દહીં
  });

  test("trigram keeps them: ખીચ matches only words containing ખીચ", () => {
    const t = hits("t", '"ખીચ"');
    expect(t.length).toBeGreaterThan(0);
    expect(t.every((n) => n.includes("ખીચ"))).toBe(true);
    expect(t).not.toContain("ખાચર");
  });
});

describe("misspelt transliterations", () => {
  test("unicode61 finds nothing for a spelling that is not in the aliases", () => {
    expect(hits("u", "kichdi*")).toEqual([]);
    expect(hits("u", "chappati*")).toEqual([]);
  });

  test("trigram's OR of trigrams brings the intended food into the candidate set", () => {
    expect(hits("t", ftsFuzzyQuery("kichdi")!).some((n) => n.includes("khichdi"))).toBe(true);
    expect(hits("t", ftsFuzzyQuery("chappati")!).some((n) => n.includes("chappatti"))).toBe(true);
  });

  test("trigram also matches inside a word, which unicode61 cannot", () => {
    expect(hits("t", '"patti"').some((n) => n.includes("chappatti"))).toBe(true);
    expect(hits("u", "patti*").some((n) => n.includes("chappatti"))).toBe(false);
  });
});

test("cost: the trigram index is several times larger, still well inside the size budget", () => {
  const size = (t: string) => (mem.prepare(`SELECT sum(length(block)) AS s FROM ${t}_data`).get() as { s: number }).s;
  expect(size("t")).toBeGreaterThan(size("u"));
  expect(size("t")).toBeLessThan(1.5 * 1024 * 1024);
});
