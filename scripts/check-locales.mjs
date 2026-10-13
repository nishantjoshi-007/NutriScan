// Reports locale keys in src/i18n/locales/en.json that no code in src/ references.
// Usage: node scripts/check-locales.mjs [--verbose]   (offline, no dependencies; exits 1 when keys are unused)
//
// A key counts as referenced when any non-test source file under src/ contains:
//   - the key as a string literal: t("home.title"), labelKey: "verdict.band.low", i18n.t("ai.errors.timeout");
//     plural and context forms resolve to their base (`x_one` / `x_other` are referenced by "x");
//   - a parent path of at least two segments as a literal, e.g. t("reminders.groups", { returnObjects: true });
//   - a dynamic prefix: the static head of a template literal or a string ending in "." before the
//     dynamic part, e.g. t(`results.source.${numbers}`) keeps every key under "results.source.".
// Prefix matches are listed separately (--verbose prints the keys they keep) so a too-broad prefix
// is visible. Keys in KEEP below are referenced from outside src/ or by data; each says why.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "src");
const en = JSON.parse(readFileSync(join(srcDir, "i18n/locales/en.json"), "utf8"));
const verbose = process.argv.includes("--verbose");

/** Keys kept on purpose although no literal in src/ names them. */
const KEEP = {};

function leafKeys(node, prefix = "") {
  if (node === null || typeof node !== "object") return [prefix];
  return Object.entries(node).flatMap(([k, v]) => leafKeys(v, prefix ? `${prefix}.${k}` : k));
}

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sourceFiles(path);
    return /\.(ts|tsx|js|jsx)$/.test(name) && !/-test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const PLURAL = /_(zero|one|two|few|many|other)$/;
const KEY_SHAPE = /^[A-Za-z][\w-]*(\.[\w-]+)+\.?$/;

const literals = new Set();
const prefixes = new Map(); // prefix -> first file:line that uses it
for (const file of sourceFiles(srcDir)) {
  const text = readFileSync(file, "utf8");
  const where = (index) => `${relative(root, file)}:${text.slice(0, index).split("\n").length}`;
  for (const m of text.matchAll(/"([^"\\\n]*)"|'([^'\\\n]*)'/g)) {
    const value = m[1] ?? m[2];
    if (!KEY_SHAPE.test(value)) continue;
    if (value.endsWith(".")) {
      if (!prefixes.has(value)) prefixes.set(value, where(m.index));
    } else literals.add(value);
  }
  for (const m of text.matchAll(/`([^`]*)`/g)) {
    const body = m[1];
    const dollar = body.indexOf("${");
    if (dollar === -1) {
      if (KEY_SHAPE.test(body)) literals.add(body);
      continue;
    }
    const head = body.slice(0, dollar);
    const cut = head.lastIndexOf(".");
    if (cut <= 0) continue;
    const prefix = head.slice(0, cut + 1);
    if (KEY_SHAPE.test(prefix) && !prefixes.has(prefix)) prefixes.set(prefix, where(m.index));
  }
}

const keys = leafKeys(en);
const byPrefix = new Map();
const unused = [];
for (const key of keys) {
  const base = key.replace(PLURAL, "");
  const segments = base.split(".");
  const parentLiteral = segments.slice(2).some((_, i) => literals.has(segments.slice(0, i + 2).join(".")));
  if (literals.has(key) || literals.has(base) || parentLiteral || KEEP[key]) continue;
  const prefix = [...prefixes.keys()].find((p) => key.startsWith(p));
  if (prefix) {
    if (!byPrefix.has(prefix)) byPrefix.set(prefix, []);
    byPrefix.get(prefix).push(key);
    continue;
  }
  unused.push(key);
}

console.log(
  `${keys.length} keys in en.json, ${literals.size} key literals and ${prefixes.size} dynamic prefixes in src/.`
);
if (byPrefix.size > 0) {
  console.log("\nKept by a dynamic prefix:");
  for (const [prefix, list] of [...byPrefix].sort()) {
    console.log(`  ${prefix}*  ${list.length} key(s)  (${prefixes.get(prefix)})`);
    if (verbose) for (const key of list) console.log(`      ${key}`);
  }
}
const kept = Object.entries(KEEP);
if (kept.length > 0) {
  console.log("\nKept on purpose (KEEP):");
  for (const [key, why] of kept) console.log(`  ${key}: ${why}`);
}
if (unused.length > 0) {
  console.log(`\nUnreferenced (${unused.length}):`);
  for (const key of unused) console.log(`  ${key}`);
  process.exitCode = 1;
} else {
  console.log("\nNo unreferenced keys.");
}
