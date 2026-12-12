/// <reference types="node" />
/**
 * Eval runner: calls the app's real Gemini flows (src/services/geminiService.ts, unchanged prompts,
 * schemas and client) for every manifest item and writes eval/results/<timestamp>.json, then scores it.
 *
 *   npm run eval:run -- [--dry-run] [--limit N] [--text-only] [--recognize-only] [--lookup-only] [--barcode-only] [--runs N] [--lang en|gu]
 *
 * --dry-run   replaces global fetch with a fake that returns one fixed answer; no network, no key.
 * --limit N   first N manifest items only.
 * --text-only skip the photo flows (weight estimate, analyzeFood, photo recognition).
 * --recognize-only  only the v2 flows (recognizeDish from the photo and from the dish name).
 * --lookup-only  only the lookup_text flow (the typed "Ask AI" lookup with Google Search, D-061).
 *             It cannot be combined with --recognize-only or --barcode-only.
 * --barcode-only  only the barcode_estimate flow (packaged items; the AI layer that fills label gaps).
 *             Packaged items run only that flow; --text-only / --recognize-only / --lookup-only skip it.
 * --runs N    repeats per photo / text query (default 1; the protocol uses 3 for repeatability).
 * --lang      prompt language, as if the app were set to English or Gujarati (default en).
 * --manifest  another manifest file (default eval/manifest.json), e.g. an empty one for a smoke test.
 *
 * Privacy: the API key is read from the environment or .env and never printed; prompts are stored
 * only as SHA-256 hashes; image bytes never leave memory except in the request itself. Of a grounded
 * lookup only the number of sources and their titles are stored, never a URL or the search-suggestion HTML.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isAiError } from "../src/services/ai/errors";
import { parseDotEnv } from "./env";
import { toLookupRecord } from "./lookup";
import { parseManifest, ResolvedItem } from "./manifest";
import type { Per100gKey, SourcedPer100g } from "../src/utils/nutrientSources";
import { scoreResultsFile } from "./score";
import type { CallMeta, EvalRecord, EvalRun, Flow, RecordError } from "./types";

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(EVAL_DIR, "..");
const PHOTOS_DIR = join(EVAL_DIR, "photos");
const RESULTS_DIR = join(EVAL_DIR, "results");
const CONCURRENCY = 2;
const GEMINI_HOST = "generativelanguage.googleapis.com";
/** Gemini's inline-data request limit is 20 MB; base64 adds a third. */
const PHOTO_WARN_BYTES = 7 * 1024 * 1024;

const log = (msg: string) => process.stderr.write(`${msg}\n`);

// ---------------------------------------------------------------------------------------------
// fetch instrumentation: per-task call metadata through AsyncLocalStorage (concurrency-safe)

const callStore = new AsyncLocalStorage<CallMeta[]>();

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function promptSha256(body: unknown): string | null {
  if (typeof body !== "string") return null;
  try {
    const parsed = JSON.parse(body) as { contents?: { parts?: { text?: unknown }[] }[] };
    const text = parsed.contents?.[0]?.parts?.find((p) => typeof p.text === "string")?.text;
    return typeof text === "string" ? createHash("sha256").update(text).digest("hex") : null;
  } catch {
    return null;
  }
}

function instrument(inner: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = requestUrl(input);
    if (new URL(url).host !== GEMINI_HOST) throw new Error(`eval: refusing request to unexpected host`);
    const meta: CallMeta = {
      model: url.match(/\/models\/([^:/]+):/)?.[1] ?? null,
      promptSha256: promptSha256(init?.body),
      httpStatus: null,
    };
    callStore.getStore()?.push(meta);
    const res = await inner(input, init);
    meta.httpStatus = res.status;
    return res;
  };
}

// ---------------------------------------------------------------------------------------------
// Dry run: one fixed answer per schema, valid against the production zod schemas

const DRY_RUN_NUTRITION = {
  food: "Dry-run fixture",
  calories: 150,
  macros: { protein: 4, carbs: 30, fat: 2, fiber: 2, sugar: 10 },
  vitamins: {
    vitaminA: 50,
    vitaminC: 5,
    vitaminD: 0,
    vitaminE: 0.5,
    vitaminK: 1,
    vitaminB1: 0.05,
    vitaminB2: 0.05,
    vitaminB3: 0.5,
    vitaminB6: 0.2,
    vitaminB12: 0,
    folate: 20,
  },
  minerals: {
    calcium: 10,
    iron: 0.5,
    magnesium: 20,
    phosphorus: 90,
    potassium: 180,
    sodium: 120,
    zinc: 0.3,
    selenium: 1,
  },
  renalDiet: {
    suitableForKidneyDisease: true,
    overallSafetyFlag: "safe",
    primaryConcerns: [],
    potassiumLevel: "moderate",
    phosphorusLevel: "low",
    sodiumLevel: "low",
    proteinLevel: "low",
    recommendation: "Dry-run fixture.",
    warnings: [],
    modifications: "Dry-run fixture.",
    recommendedPortionGrams: 150,
  },
  weight: 150,
  confidence: 0.5,
};

/** Valid against RecognitionResponseSchema; "Banana" so the dry run exercises the real food-table search. */
const DRY_RUN_RECOGNITION = {
  dishNameEn: "Banana",
  dishNameGu: "કેળું",
  alternativeNames: ["Kela", "Ripe banana"],
  ingredients: ["banana"],
  portionReasoning: "Dry-run fixture.",
  portionGrams: 120,
  per100g: {
    kcal: 89,
    protein_g: 1.1,
    carbs_g: 23,
    fat_g: 0.3,
    potassium_mg: null,
    phosphorus_mg: 22,
    sodium_mg: 1,
    calcium_mg: null,
    magnesium_mg: 27,
  },
};

/**
 * Valid against NutritionLookupResponseSchema: a food sold dry, so two states and none "as_eaten".
 * In a dry run an item whose truth is as eaten therefore shows as "no estimate for that state".
 */
const DRY_RUN_LOOKUP = {
  dishNameEn: "Dry-run fixture",
  dishNameGu: null,
  ingredients: ["dry-run fixture"],
  variants: [
    {
      state: "dry",
      portionGrams: 50,
      per100g: {
        kcal: 350,
        protein_g: 24,
        carbs_g: 60,
        fat_g: 1,
        potassium_mg: 1200,
        phosphorus_mg: 360,
        sodium_mg: 15,
        calcium_mg: null,
        magnesium_mg: 180,
      },
    },
    {
      state: "cooked",
      portionGrams: 150,
      per100g: {
        kcal: 105,
        protein_g: 7,
        carbs_g: 19,
        fat_g: 0.4,
        potassium_mg: 270,
        phosphorus_mg: 100,
        sodium_mg: 2,
        calcium_mg: null,
        magnesium_mg: 48,
      },
    },
  ],
};

/**
 * The fake grounded answer: text plus grounding metadata shaped like the API's, so the dry run goes
 * down the "web" path and shows that neither the link nor the chip below reaches the results file.
 */
const DRY_RUN_GROUNDED = {
  candidates: [
    {
      content: { parts: [{ text: "Dry-run fixture notes." }] },
      finishReason: "STOP",
      groundingMetadata: {
        groundingChunks: [{ web: { uri: "https://dry-run.invalid/source", title: "dry-run.invalid" } }],
        searchEntryPoint: { renderedContent: "<div>dry-run search suggestion</div>" },
      },
    },
  ],
};

const DRY_RUN_WEIGHT = {
  weight: 140,
  foodType: "Dry-run fixture",
  confidence: 50,
  reasoning: "Dry-run fixture.",
  volume: null,
};

/** Fixed estimates per key for the barcode_estimate schema; the fake answers every key the request asks for. */
const DRY_RUN_LABEL_ESTIMATE: Record<string, number> = {
  kcal: 300,
  protein_g: 15,
  carbs_g: 8,
  fat_g: 22,
  potassium_mg: 120,
  phosphorus_mg: 600,
  sodium_mg: 1200,
  calcium_mg: 500,
  magnesium_mg: 25,
};

const fakeFetch: typeof fetch = async (_input, init) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    tools?: Record<string, unknown>[];
    generationConfig?: { responseFormat?: { text?: { schema?: { properties?: Record<string, unknown> } } } };
  };
  if (body.tools?.some((tool) => "google_search" in tool)) {
    // The grounded call of lookup_text: plain text, no response schema.
    return new Response(JSON.stringify(DRY_RUN_GROUNDED), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  const props = body.generationConfig?.responseFormat?.text?.schema?.properties ?? {};
  let payload: unknown;
  if ("variants" in props) {
    payload = DRY_RUN_LOOKUP;
  } else if ("estimatedPer100g" in props) {
    const asked = (props.estimatedPer100g as { properties?: Record<string, unknown> } | undefined)?.properties ?? {};
    payload = {
      estimatedPer100g: Object.fromEntries(Object.keys(asked).map((k) => [k, DRY_RUN_LABEL_ESTIMATE[k] ?? null])),
    };
  } else {
    payload = "foodType" in props ? DRY_RUN_WEIGHT : "dishNameEn" in props ? DRY_RUN_RECOGNITION : DRY_RUN_NUTRITION;
  }
  const response = { candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] }, finishReason: "STOP" }] };
  return new Response(JSON.stringify(response), { status: 200, headers: { "Content-Type": "application/json" } });
};

// ---------------------------------------------------------------------------------------------
// Helpers

interface Args {
  dryRun: boolean;
  limit: number | null;
  textOnly: boolean;
  recognizeOnly: boolean;
  lookupOnly: boolean;
  barcodeOnly: boolean;
  runs: number;
  lang: "en" | "gu";
  manifest: string;
}

function parseCli(argv: string[]): Args {
  const { values } = parseArgs({
    args: argv,
    options: {
      "dry-run": { type: "boolean", default: false },
      limit: { type: "string" },
      "text-only": { type: "boolean", default: false },
      "recognize-only": { type: "boolean", default: false },
      "lookup-only": { type: "boolean", default: false },
      "barcode-only": { type: "boolean", default: false },
      runs: { type: "string", default: "1" },
      lang: { type: "string", default: "en" },
      manifest: { type: "string", default: join(EVAL_DIR, "manifest.json") },
    },
  });
  const positiveInt = (name: string, v: string | undefined): number | null => {
    if (v === undefined) return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a positive integer`);
    return n;
  };
  const lang = values.lang;
  if (lang !== "en" && lang !== "gu") throw new Error("--lang must be en or gu");
  if (values["lookup-only"] && (values["recognize-only"] || values["barcode-only"])) {
    throw new Error("--lookup-only cannot be combined with --recognize-only or --barcode-only");
  }
  return {
    dryRun: values["dry-run"] ?? false,
    limit: positiveInt("limit", values.limit),
    textOnly: values["text-only"] ?? false,
    recognizeOnly: values["recognize-only"] ?? false,
    lookupOnly: values["lookup-only"] ?? false,
    barcodeOnly: values["barcode-only"] ?? false,
    runs: positiveInt("runs", values.runs) ?? 1,
    lang,
    manifest: values.manifest ?? join(EVAL_DIR, "manifest.json"),
  };
}

function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

/** File-name-safe UTC timestamp, e.g. 2026-10-12T14-03-27Z. */
function stamp(d: Date): string {
  return d
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/:/g, "-");
}

/** The label-estimate service reported `failed` (it never throws; the eval treats that as an error). */
class EstimateFailedError extends Error {
  constructor(readonly requestedKeys: string[]) {
    super("estimate_failed");
  }
}

function toRecordError(error: unknown): RecordError {
  if (error instanceof EstimateFailedError) {
    return { kind: "estimate_failed", detail: `requested: ${error.requestedKeys.join(", ")}`, status: null };
  }
  if (isAiError(error)) return { kind: error.kind, detail: error.detail ?? null, status: error.status ?? null };
  const e = error as { name?: string; message?: string } | null;
  return {
    kind: "exception",
    detail: `${e?.name ?? "Error"}: ${String(e?.message ?? error).slice(0, 200)}`,
    status: null,
  };
}

async function pool<T>(tasks: (() => Promise<T>)[], concurrency: number, onDone: (done: number) => void): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
      onDone(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  return results;
}

// ---------------------------------------------------------------------------------------------
// Main

async function main(): Promise<void> {
  const args = parseCli(process.argv.slice(2));

  if (args.dryRun) {
    // Never a real key: the fake fetch is the only transport in a dry run.
    process.env.EXPO_PUBLIC_GEMINI_API = "dry-run-not-a-key";
    globalThis.fetch = instrument(fakeFetch);
  } else {
    if (!process.env.EXPO_PUBLIC_GEMINI_API) {
      const envPath = join(ROOT, ".env");
      const fromFile = existsSync(envPath) ? parseDotEnv(readFileSync(envPath, "utf8")).EXPO_PUBLIC_GEMINI_API : "";
      if (fromFile) process.env.EXPO_PUBLIC_GEMINI_API = fromFile;
    }
    if (!process.env.EXPO_PUBLIC_GEMINI_API) {
      log("EXPO_PUBLIC_GEMINI_API is not set (environment or .env). Use --dry-run to test without a key.");
      process.exitCode = 1;
      return;
    }
    globalThis.fetch = instrument(globalThis.fetch.bind(globalThis));
  }
  process.env.EVAL_LANG = args.lang;

  const manifestText = readFileSync(args.manifest, "utf8");
  const allItems = parseManifest(JSON.parse(manifestText));
  const items = args.limit ? allItems.slice(0, args.limit) : allItems;

  // Imported only now: config reads the key and the i18n stub reads EVAL_LANG at module load.
  const { default: gemini } = await import("../src/services/geminiService");
  const { config } = await import("../src/config");
  // The real recognition service: production prompt, schema, client and the bundled food table
  // (node:sqlite through the expoSqlite stub; the photo is not resized under Node, see README).
  const { default: recognition } = await import("../src/services/recognitionService");
  // The AI layer that fills label gaps on the barcode flow (D-060): production prompt, schema and client.
  const { default: labelEstimate } = await import("../src/services/labelEstimateService");
  // The typed "Ask AI" lookup (D-061): production prompts, schema and client; two calls, the first with Google Search.
  // A new instance per lookup: the service keeps the search notes of a failed extraction for the next
  // attempt on the same text, which would make run 2 of an item depend on run 1.
  const { NutritionLookupService } = await import("../src/services/nutritionLookupService");

  const scratch = args.dryRun ? mkdtempSync(join(tmpdir(), "nutriscan-eval-")) : null;
  const placeholderPhoto = (): string => {
    const p = join(scratch as string, "placeholder.jpg");
    // SOI + EOI markers: enough bytes to base64; the fake fetch never looks at them.
    if (!existsSync(p)) writeFileSync(p, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    return p;
  };

  const timed = async (
    base: Pick<EvalRecord, "itemId" | "flow" | "photo" | "photoSha256" | "run" | "requestedWeightG">,
    fn: () => Promise<Pick<EvalRecord, "nutrition" | "weightEstimate" | "recognition" | "labelEstimate" | "lookup">>
  ): Promise<EvalRecord> => {
    const calls: CallMeta[] = [];
    const started = Date.now();
    try {
      const out = await callStore.run(calls, fn);
      return {
        recognition: null,
        labelEstimate: null,
        lookup: null,
        ...base,
        ...out,
        durationMs: Date.now() - started,
        calls,
        error: null,
        skipped: null,
      };
    } catch (error) {
      return {
        ...base,
        nutrition: null,
        weightEstimate: null,
        recognition: null,
        labelEstimate: null,
        lookup: null,
        durationMs: Date.now() - started,
        calls,
        error: toRecordError(error),
        skipped: null,
      };
    }
  };

  const skippedRecord = (
    item: ResolvedItem,
    flow: Flow,
    photo: string | null,
    run: number,
    reason: string
  ): EvalRecord => ({
    itemId: item.id,
    flow,
    photo,
    photoSha256: null,
    run,
    requestedWeightG: null,
    durationMs: 0,
    calls: [],
    nutrition: null,
    weightEstimate: null,
    recognition: null,
    labelEstimate: null,
    lookup: null,
    error: null,
    skipped: reason,
  });

  const textTask = (item: ResolvedItem, run: number) => async (): Promise<EvalRecord[]> => {
    const query = args.lang === "gu" ? item.name.gu : item.name.en;
    const base = { itemId: item.id, photo: null, photoSha256: null, run };
    const out: EvalRecord[] = [];
    if (!args.recognizeOnly && !args.lookupOnly) {
      out.push(
        await timed({ ...base, flow: "text", requestedWeightG: item.weightG }, async () => ({
          nutrition: await gemini.analyzeFoodFromText(query, item.weightG, "g"),
          weightEstimate: null,
        }))
      );
    }
    if (!args.lookupOnly) {
      out.push(
        await timed({ ...base, flow: "recognize_text", requestedWeightG: null }, async () => ({
          nutrition: null,
          weightEstimate: null,
          recognition: await recognition.recognizeDish({ text: query, language: args.lang }),
        }))
      );
    }
    if (!args.recognizeOnly) {
      // The same typed text as recognize_text (the path it replaces), so the two are compared like for like.
      out.push(
        await timed({ ...base, flow: "lookup_text", requestedWeightG: null }, async () => ({
          nutrition: null,
          weightEstimate: null,
          lookup: toLookupRecord(
            await new NutritionLookupService().lookupNutrition({ text: query, language: args.lang })
          ),
        }))
      );
    }
    return out;
  };

  const photoTask =
    (item: ResolvedItem, photo: ResolvedItem["photos"][number], run: number) => async (): Promise<EvalRecord[]> => {
      let path = join(PHOTOS_DIR, photo.file);
      if (!existsSync(path)) {
        if (!scratch) {
          const reason = `photo not found: ${relative(ROOT, path)}`;
          const flows: Flow[] = args.recognizeOnly
            ? ["recognize"]
            : ["weight", "photo_estimated", "photo", "recognize"];
          return flows.map((f) => skippedRecord(item, f, photo.file, run, reason));
        }
        path = placeholderPhoto();
      }
      const bytes = readFileSync(path);
      const photoSha256 = sha256(bytes);
      if (photo.sha256 && photo.sha256 !== photoSha256 && path.startsWith(PHOTOS_DIR)) {
        log(`warning: ${photo.file} does not match its manifest sha256`);
      }
      if (statSync(path).size > PHOTO_WARN_BYTES) log(`warning: ${photo.file} is over 7 MB; resize it (README)`);
      const base64 = bytes.toString("base64");
      const common = { itemId: item.id, photo: photo.file, photoSha256, run };

      const recognizeRec = await timed({ ...common, flow: "recognize", requestedWeightG: null }, async () => ({
        nutrition: null,
        weightEstimate: null,
        recognition: await recognition.recognizeDish({ photoUri: path, language: args.lang }),
      }));
      if (args.recognizeOnly) return [recognizeRec];

      const weightRec = await timed({ ...common, flow: "weight", requestedWeightG: null }, async () => ({
        nutrition: null,
        weightEstimate: await gemini.estimateWeightFromImage(path),
      }));
      const estimated = weightRec.weightEstimate?.weight ?? 0;
      const estRec =
        estimated > 0
          ? await timed({ ...common, flow: "photo_estimated", requestedWeightG: estimated }, async () => ({
              nutrition: await gemini.analyzeFood(base64, estimated),
              weightEstimate: null,
            }))
          : skippedRecord(
              item,
              "photo_estimated",
              photo.file,
              run,
              weightRec.error ? "weight estimate failed" : "weight estimate was 0 g"
            );
      const photoRec = await timed({ ...common, flow: "photo", requestedWeightG: item.weightG }, async () => ({
        nutrition: await gemini.analyzeFood(base64, item.weightG),
        weightEstimate: null,
      }));
      return [weightRec, estRec, photoRec, recognizeRec];
    };

  /** Packaged item: the label with `hideKeys` blanked, as a US label leaves them; the AI layer fills the gaps. */
  const barcodeTask = (item: ResolvedItem, run: number) => async (): Promise<EvalRecord[]> => {
    const packaged = item.packaged as NonNullable<ResolvedItem["packaged"]>;
    const hidden = new Set<string>(packaged.hideKeys);
    const per100g = Object.fromEntries(
      (Object.keys(packaged.labelPer100g) as Per100gKey[]).map((key) => [
        key,
        hidden.has(key) ? { amount: null, source: "unknown" } : { amount: packaged.labelPer100g[key], source: "label" },
      ])
    ) as SourcedPer100g;
    return [
      await timed(
        { itemId: item.id, flow: "barcode_estimate", photo: null, photoSha256: null, run, requestedWeightG: null },
        async () => {
          const result = await labelEstimate.fillGaps({
            productName: packaged.productName,
            brand: packaged.brand ?? null,
            ingredientsText: packaged.ingredientsText,
            per100g,
          });
          if (result.status === "failed") throw new EstimateFailedError(result.requestedKeys);
          return {
            nutrition: null,
            weightEstimate: null,
            labelEstimate: {
              requestedKeys: result.requestedKeys,
              status: result.status,
              estimated: Object.fromEntries(
                result.requestedKeys.map((key) => [key, result.per100g[key].amount ?? null])
              ),
            },
          };
        }
      ),
    ];
  };

  const tasks: { label: string; fn: () => Promise<EvalRecord[]> }[] = [];
  for (const item of items) {
    for (let run = 1; run <= args.runs; run++) {
      if (item.packaged) {
        if (!args.textOnly && !args.recognizeOnly && !args.lookupOnly)
          tasks.push({ label: `${item.id} barcode #${run}`, fn: barcodeTask(item, run) });
        continue;
      }
      if (args.barcodeOnly) continue;
      if (!args.textOnly && !args.lookupOnly) {
        for (const photo of item.photos)
          tasks.push({ label: `${item.id} ${photo.file} #${run}`, fn: photoTask(item, photo, run) });
      }
      tasks.push({ label: `${item.id} text #${run}`, fn: textTask(item, run) });
    }
  }

  const startedAt = new Date();
  log(
    `${args.dryRun ? "DRY RUN" : "LIVE"}: ${items.length} item(s), ${tasks.length} task(s), model ${config.gemini.model}, ` +
      `concurrency ${CONCURRENCY}, lang ${args.lang}`
  );
  const nested = await pool(
    tasks.map((t) => t.fn),
    CONCURRENCY,
    (done) => log(`  ${done}/${tasks.length}`)
  );
  if (scratch) rmSync(scratch, { recursive: true, force: true });

  const run: EvalRun = {
    formatVersion: 1,
    runId: `${stamp(startedAt)}${args.dryRun ? "-dry-run" : ""}`,
    mode: args.dryRun ? "dry-run" : "live",
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    model: config.gemini.model,
    temperature: config.gemini.temperature,
    thinkingLevel: config.gemini.thinkingLevel,
    lookupThinkingLevel: config.gemini.lookupThinkingLevel,
    lang: args.lang,
    options: {
      limit: args.limit,
      textOnly: args.textOnly,
      recognizeOnly: args.recognizeOnly,
      lookupOnly: args.lookupOnly,
      barcodeOnly: args.barcodeOnly,
      runs: args.runs,
      concurrency: CONCURRENCY,
    },
    manifestSha256: sha256(manifestText),
    items,
    records: nested.flat(),
  };

  mkdirSync(RESULTS_DIR, { recursive: true });
  const resultsPath = join(RESULTS_DIR, `${run.runId}.json`);
  writeFileSync(resultsPath, `${JSON.stringify(run, null, 2)}\n`);
  const { markdown, reportPath } = scoreResultsFile(resultsPath);
  process.stdout.write(`${markdown}\n`);
  log(`Results: ${relative(ROOT, resultsPath)}\nReport:  ${relative(ROOT, reportPath)}`);
}

main().catch((error: unknown) => {
  log(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
