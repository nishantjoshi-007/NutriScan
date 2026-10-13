/**
 * Lets the eval scripts run the app's real TypeScript services under plain Node (no tsx, no new
 * dependency). Usage: `node --import ./eval/node/register.mjs eval/run.ts`.
 *
 * - Transpiles .ts/.tsx with the repo's own `typescript` (type-only imports are elided, which Node's
 *   built-in type stripping cannot do for `import { SomeType }` without the `type` keyword).
 * - Resolves the bundler-style extensionless imports used in src/ (`../utils/logger` → .ts).
 * - Swaps the React Native / Expo modules that cannot load in Node for minimal stubs in ./stubs,
 *   including src/services/db/expoSqlite.ts (the bundled food table opens through node:sqlite instead).
 *   Everything else (prompts, geminiClient, zod schemas, storage, foodTableService, ranking) is the app code.
 */
import { registerHooks } from "node:module";
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const STUB_DIR = new URL("./stubs/", import.meta.url);
const ROOT = new URL("../../", import.meta.url);
const I18N_MODULE = new URL("src/i18n/i18n.ts", ROOT).href;
/** Module files replaced by stubs after resolution (relative imports inside src/). */
const MODULE_STUBS = {
  [I18N_MODULE]: "i18n.mjs",
  [new URL("src/services/db/expoSqlite.ts", ROOT).href]: "expo-sqlite-food.mjs",
};

/** Bare specifiers replaced by stubs. */
const STUBS = {
  "expo-file-system": "expo-file-system.mjs",
  "expo-network": "expo-network.mjs",
  "@react-native-async-storage/async-storage": "async-storage.mjs",
  "expo-image-manipulator": "expo-image-manipulator.mjs",
};

const isFile = (p) => existsSync(p) && statSync(p).isFile();

function resolveTsPath(specifier, parentURL) {
  if (!parentURL || !(specifier.startsWith("./") || specifier.startsWith("../"))) return null;
  const base = fileURLToPath(new URL(specifier, parentURL));
  if (/\.(ts|tsx|mjs|js|json)$/.test(base) && isFile(base)) return null;
  for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (isFile(candidate)) return pathToFileURL(candidate).href;
  }
  return null;
}

if (typeof registerHooks !== "function") {
  throw new Error("eval needs Node >= 22.15 (module.registerHooks)");
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(STUBS, specifier)) {
      return { url: new URL(STUBS[specifier], STUB_DIR).href, format: "module", shortCircuit: true };
    }
    const tsUrl = resolveTsPath(specifier, context.parentURL);
    const resolved = tsUrl ? { url: tsUrl, shortCircuit: true } : nextResolve(specifier, context);
    if (Object.hasOwn(MODULE_STUBS, resolved.url)) {
      return { url: new URL(MODULE_STUBS[resolved.url], STUB_DIR).href, format: "module", shortCircuit: true };
    }
    return resolved;
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && /\.tsx?$/.test(url)) {
      const fileName = fileURLToPath(url);
      const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
        fileName,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
          sourceMap: false,
          inlineSourceMap: true,
        },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
