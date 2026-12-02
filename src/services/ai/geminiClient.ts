/**
 * The only place that talks to the Gemini generateContent endpoint for text/vision.
 * Responsibilities: auth header, timeout, retry on transient failures, structured-output
 * config, Google Search grounding, and turning the raw response into a validated object, a
 * grounded answer or a typed `AiError`.
 *
 * Never log prompts, image payloads or model output here; `detail` strings are short codes.
 */
import type { z } from "zod";
import * as Network from "expo-network";
import { config } from "../../config";
import { AiError } from "./errors";
import { toGeminiResponseSchema } from "./schemas";
import type { WebSource } from "../../types/analysis";

export interface GenerateJsonOptions<T> {
  /** zod schema the response must satisfy; also sent to the model as responseSchema. */
  schema: z.ZodType<T>;
  prompt: string;
  /** Optional JPEG/PNG for vision requests. */
  image?: { base64: string; mimeType?: string };
  model?: string;
  /**
   * Sampling temperature. Omitted (undefined) = the legacy `config.gemini.temperature`; `null` = do not
   * send the field, so the model's own default applies (1.0 on Gemini 3, which Google recommends keeping:
   * https://ai.google.dev/gemini-api/docs/gemini-3).
   */
  temperature?: number | null;
  /**
   * `generationConfig.thinkingConfig.thinkingLevel`. Omitted = not sent (model default; `minimal` on
   * 3.5 Flash-Lite). Lowercase as in the REST example of
   * https://ai.google.dev/gemini-api/docs/generate-content/thinking (the API reference lists the enum
   * as MINIMAL / LOW / MEDIUM / HIGH: https://ai.google.dev/api/generate-content#ThinkingLevel).
   */
  thinkingLevel?: ThinkingLevel;
  timeoutMs?: number;
  /**
   * Retries after the first attempt for transient failures (network, 429, 5xx). Omitted =
   * `config.gemini.maxRetries`; 0 = one attempt only (the barcode label estimate, which a screen waits on).
   */
  maxRetries?: number;
}

/** Thinking depth for Gemini 3 models. Flash-Lite cannot turn thinking fully off; `minimal` is the floor. */
export type ThinkingLevel = "minimal" | "low" | "medium" | "high";

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

/** `candidates[].groundingMetadata` of a Google Search grounded answer (only the fields the app reads). */
interface GeminiGroundingMetadata {
  searchEntryPoint?: { renderedContent?: unknown };
  groundingChunks?: unknown;
}

interface GeminiResponseBody {
  candidates?: {
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
    groundingMetadata?: GeminiGroundingMetadata;
  }[];
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string };
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

/** Injectable for tests. */
export const retryPolicy = { baseDelayMs: 1200 };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Build the request body. Exported for tests. */
export function buildGenerateContentBody<T>(opts: GenerateJsonOptions<T>) {
  const parts: Record<string, unknown>[] = [{ text: opts.prompt }];
  if (opts.image) {
    parts.push({ inlineData: { mimeType: opts.image.mimeType ?? "image/jpeg", data: opts.image.base64 } });
  }
  const temperature = opts.temperature === undefined ? config.gemini.temperature : opts.temperature;
  return {
    contents: [{ parts }],
    generationConfig: {
      ...(temperature === null ? {} : { temperature }),
      ...(opts.thinkingLevel ? { thinkingConfig: { thinkingLevel: opts.thinkingLevel } } : {}),
      // Structured output. `responseFormat` is the current field (verified live on
      // gemini-3.5-flash-lite, 2026-10-11); `responseMimeType` + `responseSchema` is deprecated.
      responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: toGeminiResponseSchema(opts.schema) } },
    },
  };
}

/** Strip ```json fences some models still emit, then return the JSON text. */
export function extractJsonText(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

/** Validate a raw model text against a schema. Exported for tests and for fixtures. */
export function parseJsonResponse<T>(text: string, schema: z.ZodType<T>): T {
  let data: unknown;
  try {
    data = JSON.parse(extractJsonText(text));
  } catch (cause) {
    throw new AiError("invalid_response", "Model output was not JSON", { detail: "json_parse", cause });
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0];
    const path = first?.path?.map(String).join(".") || "(root)";
    throw new AiError("invalid_response", "Model output failed validation", {
      detail: `schema:${path}:${first?.code ?? "unknown"}`,
    });
  }
  return result.data;
}

function classifyHttp(status: number, body: GeminiResponseBody | null): AiError {
  const apiMessage = body?.error?.message ?? "";
  const detail = `http_${status}${body?.error?.status ? `_${body.error.status}` : ""}`;
  if (status === 401 || status === 403 || status === 404 || (status === 400 && /api key/i.test(apiMessage))) {
    return new AiError("config", "AI service rejected the app configuration", { status, detail });
  }
  if (status === 429) return new AiError("rate_limit", "AI service rate limit reached", { status, detail });
  if (status >= 500) return new AiError("server", "AI service error", { status, detail });
  return new AiError("http", "AI service returned an error", { status, detail });
}

function classifyNetwork(error: unknown): AiError {
  const name = (error as { name?: string } | null)?.name;
  if (name === "TimeoutError" || name === "AbortError") {
    return new AiError("timeout", "AI request timed out", { detail: "timeout", cause: error });
  }
  return new AiError("network", "Could not reach the AI service", { detail: "network", cause: error });
}

/** Pull the text out of a successful body, or throw the matching AiError. */
export function textFromResponse(body: GeminiResponseBody): string {
  if (body.promptFeedback?.blockReason) {
    throw new AiError("blocked", "Prompt was blocked", { detail: `blocked_${body.promptFeedback.blockReason}` });
  }
  const candidate = body.candidates?.[0];
  if (!candidate) throw new AiError("blocked", "No candidates returned", { detail: "no_candidates" });
  const reason = candidate.finishReason;
  if (reason === "MAX_TOKENS") throw new AiError("truncated", "Response was cut off", { detail: "max_tokens" });
  if (reason && reason !== "STOP") {
    throw new AiError("blocked", "Response was blocked", { detail: `finish_${reason}` });
  }
  const text = (candidate.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("")
    .trim();
  if (!text) throw new AiError("invalid_response", "Empty response", { detail: "empty_text" });
  return text;
}

/**
 * Fail fast with a `network` error when the OS reports no usable connection, instead of waiting out
 * the timeout and the retries. An unknown state (module failure, undefined fields) lets the call proceed.
 */
async function assertOnline(): Promise<void> {
  let state: Network.NetworkState;
  try {
    state = await Network.getNetworkStateAsync();
  } catch {
    return;
  }
  if (state.isInternetReachable === false || state.isConnected === false) {
    throw new AiError("network", "Device is offline", { detail: "offline" });
  }
}

interface TransportOptions {
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

/**
 * POST one generateContent request and return the parsed body. Retries transient failures (network,
 * 429, 5xx) up to `opts.maxRetries ?? config.gemini.maxRetries` times; everything else throws at once.
 */
async function postGenerateContent(requestBody: unknown, opts: TransportOptions): Promise<GeminiResponseBody> {
  const apiKey = config.gemini.apiKey;
  if (!apiKey) throw new AiError("config", "Gemini API key is not set", { detail: "missing_key" });
  await assertOnline();

  const url = config.gemini.generateContentUrl(opts.model ?? config.gemini.model);
  const body = JSON.stringify(requestBody);
  const timeoutMs = opts.timeoutMs ?? config.gemini.timeoutMs;
  const maxRetries = Math.max(0, Math.floor(opts.maxRetries ?? config.gemini.maxRetries));

  let lastError: AiError | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) await sleep(retryPolicy.baseDelayMs * 2 ** (attempt - 1));

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      lastError = classifyNetwork(error);
      if (lastError.kind === "network") continue;
      throw lastError;
    }

    let json: GeminiResponseBody | null = null;
    try {
      json = (await response.json()) as GeminiResponseBody;
    } catch {
      json = null;
    }

    if (!response.ok) {
      lastError = classifyHttp(response.status, json);
      if (RETRYABLE_STATUS.has(response.status)) continue;
      throw lastError;
    }
    if (!json) throw new AiError("invalid_response", "Response body was not JSON", { detail: "body_parse" });

    return json;
  }

  throw lastError ?? new AiError("http", "AI request failed", { detail: "exhausted" });
}

/**
 * Call generateContent and return a validated object.
 * Retries transient failures (network, 429, 5xx) up to `opts.maxRetries ?? config.gemini.maxRetries` times.
 */
export async function generateJson<T>(opts: GenerateJsonOptions<T>): Promise<T> {
  const json = await postGenerateContent(buildGenerateContentBody(opts), opts);
  return parseJsonResponse(textFromResponse(json), opts.schema);
}

// -------------------------------------------------------------------------------------------------
// Google Search grounding (D-061)

export interface GroundedTextOptions {
  prompt: string;
  model?: string;
  thinkingLevel?: ThinkingLevel;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface GroundedText {
  /** The model's answer, written from the search results. Untrusted: it quotes web pages. */
  text: string;
  /**
   * The pages the answer drew on, for display: only those titled with a plain site name ("usda.gov").
   * A page's own title is text that page controls, so it is never shown.
   */
  sources: WebSource[];
  /**
   * Google's Search Suggestions chip (HTML + CSS). Its terms require showing it with the answer:
   * https://ai.google.dev/gemini-api/docs/terms#grounding-with-google-search
   */
  searchSuggestionHtml: string | null;
  /**
   * True when at least one web page backs the answer. False when the model answered from memory, or
   * ran searches that no part of the answer is tied to.
   */
  searched: boolean;
}

/** Most sources kept from one answer. */
export const MAX_WEB_SOURCES = 5;
const MAX_SOURCE_TITLE_LENGTH = 80;
/** A site name: dot-separated labels of letters, digits and hyphens, ending in a top-level domain. */
const SITE_NAME = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
/** A chip is a few kB of HTML and CSS; anything far larger is not a chip and is dropped. */
const MAX_SUGGESTION_HTML_LENGTH = 30_000;

/**
 * The request body for a Google Search grounded answer: the `google_search` tool, plain text out
 * (https://ai.google.dev/gemini-api/docs/google-search?generate-content=true). No response schema:
 * combining the tool with structured output is a preview feature with open bug reports, so the
 * caller turns the text into JSON with a second `generateJson` call. Exported for tests.
 */
export function buildGroundedBody(opts: GroundedTextOptions) {
  return {
    contents: [{ parts: [{ text: opts.prompt }] }],
    tools: [{ google_search: {} }],
    generationConfig: {
      ...(opts.thinkingLevel ? { thinkingConfig: { thinkingLevel: opts.thinkingLevel } } : {}),
    },
  };
}

/**
 * The sources, the chip and whether the web backs the answer, from a response's grounding metadata.
 * Tolerant: the metadata is optional and its fields are read defensively, so a missing or odd field
 * means "no sources", never an error. Only https sources count. Exported for tests.
 */
export function groundingFromResponse(body: GeminiResponseBody): Omit<GroundedText, "text"> {
  const meta = body.candidates?.[0]?.groundingMetadata;
  const sources: WebSource[] = [];
  const seen = new Set<string>();
  let searched = false;
  const chunks = Array.isArray(meta?.groundingChunks) ? meta.groundingChunks : [];
  for (const chunk of chunks) {
    const web = (chunk as { web?: { uri?: unknown; title?: unknown } } | null)?.web;
    const uri = typeof web?.uri === "string" ? web.uri.trim() : "";
    if (!/^https:\/\//i.test(uri)) continue;
    searched = true;
    const title = typeof web?.title === "string" ? web.title.trim().slice(0, MAX_SOURCE_TITLE_LENGTH) : "";
    const key = title.toLowerCase();
    if (!SITE_NAME.test(title) || seen.has(key) || sources.length >= MAX_WEB_SOURCES) continue;
    seen.add(key);
    sources.push({ title, uri });
  }
  const html = meta?.searchEntryPoint?.renderedContent;
  const searchSuggestionHtml =
    typeof html === "string" && html.trim() && html.length <= MAX_SUGGESTION_HTML_LENGTH ? html : null;
  return { sources, searchSuggestionHtml, searched };
}

/**
 * Call generateContent with Google Search grounding and return the answer text with its sources.
 * Billed per search query on the paid tier (https://ai.google.dev/gemini-api/docs/pricing).
 */
export async function generateGroundedText(opts: GroundedTextOptions): Promise<GroundedText> {
  const json = await postGenerateContent(buildGroundedBody(opts), opts);
  return { text: textFromResponse(json), ...groundingFromResponse(json) };
}
