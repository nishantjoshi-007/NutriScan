// Node stub for src/i18n/i18n.ts: geminiService only reads `i18n.language` to pick the
// prompt's output language. run.ts sets EVAL_LANG ("en" | "gu") before importing the service.
const i18n = { language: process.env.EVAL_LANG === "gu" ? "gu" : "en" };
export default i18n;
