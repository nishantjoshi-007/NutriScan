import { normalizeSearchText } from "../services/db/searchText";

/**
 * Where `query` hits `text` under the same rule the history search matches by (`normalizeSearchText`:
 * case, Latin accents and punctuation ignored), as `[start, end)` indexes into the original `text`.
 * Each character is normalised on its own (wrapped in "x" so a lone separator still becomes a space),
 * the pieces are joined with runs of spaces collapsed, and the hit is mapped back to the characters
 * that produced it: "toor-dal" is found by "toor dal" and "dal," by "dal". Null for no hit.
 */
export function findHighlight(text: string, query: string): [number, number] | null {
  const q = normalizeSearchText(query);
  if (!q) return null;
  let norm = "";
  const origin: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const piece = normalizeSearchText(`x${text[i]}x`).slice(1, -1);
    for (const ch of piece) {
      if (ch === " " && (norm === "" || norm.endsWith(" "))) continue;
      norm += ch;
      origin.push(i);
    }
  }
  const at = norm.indexOf(q);
  if (at < 0) return null;
  return [origin[at], origin[at + q.length - 1] + 1];
}
