/**
 * Minimal XLSX reader for the data build: the first worksheet as rows of strings / numbers,
 * shared and inline strings, no formulas evaluated (cached values only), no styles or dates.
 * Parses with regular expressions over the sheet XML; nothing in the file is ever executed.
 */
import { ZipReader } from "./zip";

export type Cell = string | number | null;

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    }
    return ENTITY[e.toLowerCase()] ?? "";
  });
}

/** Concatenated text of every <t> inside an <si> or <is> element. */
function textOf(xml: string): string {
  let out = "";
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += decodeXml(m[1]);
  return out;
}

function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Rows of the first worksheet. Empty cells are null; numeric cells are numbers. */
export function readFirstSheet(path: string): Cell[][] {
  const zip = new ZipReader(path, 64 * 1024 * 1024);
  const shared: string[] = [];
  if (zip.entries.has("xl/sharedStrings.xml")) {
    for (const m of zip.readText("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]));
  }
  const sheet = zip.readText("xl/worksheets/sheet1.xml");
  const rows: Cell[][] = [];
  for (const rowMatch of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: Cell[] = [];
    for (const c of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const body = c[2] ?? "";
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const type = /\bt="(\w+)"/.exec(attrs)?.[1];
      const idx = ref ? columnIndex(ref) : row.length;
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value: Cell = null;
      if (type === "s" && v !== undefined) value = shared[Number(v)] ?? null;
      else if (type === "inlineStr") value = textOf(body);
      else if (type === "str" || type === "e") value = v === undefined ? null : decodeXml(v);
      else if (type === "b") value = v === undefined ? null : Number(v);
      else if (v !== undefined) {
        const num = Number(v);
        value = Number.isFinite(num) ? num : decodeXml(v);
      }
      while (row.length < idx) row.push(null);
      row[idx] = value;
    }
    rows.push(row);
  }
  return rows;
}
