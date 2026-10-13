/// <reference types="node" />
/**
 * Scores an eval results file and writes the markdown report next to it.
 *
 *   npm run eval:score -- [eval/results/<timestamp>.json]   (default: the newest results file)
 *
 * Prints the report to stdout and writes eval/results/<timestamp>-report.md.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { renderReport } from "./scoring";
import type { EvalRun } from "./types";

const RESULTS_DIR = join(dirname(fileURLToPath(import.meta.url)), "results");

/** Newest results file by name (names start with a UTC timestamp), or null. */
export function latestResultsFile(dir: string = RESULTS_DIR): string | null {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  return files.length ? join(dir, files[files.length - 1]) : null;
}

export function scoreResultsFile(path: string): { markdown: string; reportPath: string } {
  const run = JSON.parse(readFileSync(path, "utf8")) as EvalRun;
  if (run.formatVersion !== 1) throw new Error(`${path}: unsupported formatVersion ${String(run.formatVersion)}`);
  const markdown = renderReport(run);
  const reportPath = path.replace(/\.json$/, "-report.md");
  writeFileSync(reportPath, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
  return { markdown, reportPath };
}

function main(): void {
  const arg = process.argv[2];
  const path = arg ? resolve(arg) : latestResultsFile();
  if (!path) {
    process.stderr.write("No results yet. Run `npm run eval:run -- --dry-run` first.\n");
    process.exitCode = 1;
    return;
  }
  const { markdown, reportPath } = scoreResultsFile(path);
  process.stdout.write(`${markdown}\n`);
  process.stderr.write(`Report: ${reportPath}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
