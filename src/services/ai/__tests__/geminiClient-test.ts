import { z } from "zod";
import * as Network from "expo-network";
import { AiError } from "../errors";
import {
  buildGenerateContentBody,
  buildGroundedBody,
  extractJsonText,
  generateGroundedText,
  generateJson,
  groundingFromResponse,
  MAX_WEB_SOURCES,
  parseJsonResponse,
  retryPolicy,
  textFromResponse,
} from "../geminiClient";

const Schema = z.object({ a: z.number(), b: z.string().optional() });

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();

function response(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}
function textCandidate(text: string, finishReason = "STOP") {
  return { candidates: [{ finishReason, content: { parts: [{ text }] } }] };
}

beforeAll(() => {
  retryPolicy.baseDelayMs = 0;
  process.env.EXPO_PUBLIC_GEMINI_API = "test-key";
});
beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe("extractJsonText / parseJsonResponse", () => {
  test("strips code fences", () => {
    expect(extractJsonText('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(extractJsonText(' {"a":1} ')).toBe('{"a":1}');
  });

  test("non-JSON and schema failures are invalid_response with a short detail", () => {
    expect(() => parseJsonResponse("nope", Schema)).toThrow(AiError);
    try {
      parseJsonResponse('{"a":"x"}', Schema);
    } catch (e) {
      expect((e as AiError).kind).toBe("invalid_response");
      expect((e as AiError).detail).toMatch(/^schema:a:/);
    }
  });

  test("unknown keys are stripped, not rejected", () => {
    expect(parseJsonResponse('{"a":1,"extra":true}', Schema)).toEqual({ a: 1 });
  });
});

describe("buildGenerateContentBody", () => {
  test("legacy calls keep the configured temperature and send no thinking config", () => {
    const { generationConfig } = buildGenerateContentBody({ schema: Schema, prompt: "p" });
    expect(generationConfig).toMatchObject({ temperature: 0.4 });
    expect(generationConfig).not.toHaveProperty("thinkingConfig");
  });

  test("temperature null omits the field (model default); thinkingLevel goes in thinkingConfig", () => {
    const { generationConfig } = buildGenerateContentBody({
      schema: Schema,
      prompt: "p",
      temperature: null,
      thinkingLevel: "minimal",
    });
    expect(generationConfig).not.toHaveProperty("temperature");
    expect(generationConfig.thinkingConfig).toEqual({ thinkingLevel: "minimal" });
    expect(generationConfig.responseFormat.text.mimeType).toBe("APPLICATION_JSON");
  });
});

describe("textFromResponse", () => {
  test("blocked prompt", () => {
    expect(() => textFromResponse({ promptFeedback: { blockReason: "SAFETY" } })).toThrow(
      expect.objectContaining({ kind: "blocked", detail: "blocked_SAFETY" })
    );
  });
  test("truncated", () => {
    expect(() => textFromResponse(textCandidate("{", "MAX_TOKENS"))).toThrow(
      expect.objectContaining({ kind: "truncated" })
    );
  });
  test("joins text parts", () => {
    expect(
      textFromResponse({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"a"' }, { text: ":1}" }] } }],
      })
    ).toBe('{"a":1}');
  });
});

describe("generateJson", () => {
  test("fails fast with a network error when the OS reports no connection, without calling fetch", async () => {
    (Network.getNetworkStateAsync as jest.Mock).mockResolvedValueOnce({
      type: "NONE",
      isConnected: false,
      isInternetReachable: false,
    });

    await expect(generateJson({ schema: Schema, prompt: "x" })).rejects.toMatchObject({
      name: "AiError",
      kind: "network",
      detail: "offline",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("an unreadable network state does not block the call", async () => {
    (Network.getNetworkStateAsync as jest.Mock).mockRejectedValueOnce(new Error("no module"));
    fetchMock.mockResolvedValueOnce(response(200, textCandidate('{"a":1}')));

    await expect(generateJson({ schema: Schema, prompt: "x" })).resolves.toEqual({ a: 1 });
  });

  test("retries 429 then succeeds", async () => {
    fetchMock.mockResolvedValueOnce(response(429, { error: { message: "quota" } }));
    fetchMock.mockResolvedValueOnce(response(200, textCandidate('{"a":1}')));
    await expect(generateJson({ schema: Schema, prompt: "p" })).resolves.toEqual({ a: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("gives up after maxRetries on 503 with kind server", async () => {
    fetchMock.mockResolvedValue(response(503, {}));
    await expect(generateJson({ schema: Schema, prompt: "p" })).rejects.toMatchObject({ kind: "server", status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test("a per-call maxRetries: 0 makes one attempt only (503, 429 and network alike)", async () => {
    fetchMock.mockResolvedValue(response(503, {}));
    await expect(generateJson({ schema: Schema, prompt: "p", maxRetries: 0 })).rejects.toMatchObject({
      kind: "server",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset().mockResolvedValue(response(429, {}));
    await expect(generateJson({ schema: Schema, prompt: "p", maxRetries: 0 })).rejects.toMatchObject({
      kind: "rate_limit",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset().mockRejectedValue(new TypeError("Network request failed"));
    await expect(generateJson({ schema: Schema, prompt: "p", maxRetries: 0 })).rejects.toMatchObject({
      kind: "network",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("a per-call maxRetries overrides the config either way; it is not sent to the API", async () => {
    fetchMock.mockResolvedValue(response(503, {}));
    await expect(generateJson({ schema: Schema, prompt: "p", maxRetries: 1 })).rejects.toMatchObject({
      kind: "server",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).not.toHaveProperty("maxRetries");
    expect(JSON.stringify(buildGenerateContentBody({ schema: Schema, prompt: "p", maxRetries: 0 }))).not.toMatch(
      /maxRetries/
    );
  });

  test("does not retry configuration errors", async () => {
    fetchMock.mockResolvedValueOnce(
      response(400, { error: { message: "API key not valid. Please pass a valid API key." } })
    );
    await expect(generateJson({ schema: Schema, prompt: "p" })).rejects.toMatchObject({ kind: "config" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("timeouts are reported as timeout and not retried", async () => {
    const abort = new Error("aborted");
    abort.name = "TimeoutError";
    fetchMock.mockRejectedValueOnce(abort);
    await expect(generateJson({ schema: Schema, prompt: "p" })).rejects.toMatchObject({ kind: "timeout" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("network failures retry then report network", async () => {
    fetchMock.mockRejectedValue(new TypeError("Network request failed"));
    await expect(generateJson({ schema: Schema, prompt: "p" })).rejects.toMatchObject({ kind: "network" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test("missing key is a config error before any request", async () => {
    const saved = process.env.EXPO_PUBLIC_GEMINI_API;
    process.env.EXPO_PUBLIC_GEMINI_API = "";
    jest.resetModules();
    const { generateJson: freshGenerate } = jest.requireActual<typeof import("../geminiClient")>("../geminiClient");
    await expect(freshGenerate({ schema: Schema, prompt: "p" })).rejects.toMatchObject({ kind: "config" });
    expect(fetchMock).not.toHaveBeenCalled();
    process.env.EXPO_PUBLIC_GEMINI_API = saved;
  });
});

describe("Google Search grounding", () => {
  const chunk = (title: unknown, uri: unknown) => ({ web: { title, uri } });

  test("the body carries the google_search tool and no response schema", () => {
    const body = buildGroundedBody({ prompt: "p", thinkingLevel: "low" });
    expect(body.tools).toEqual([{ google_search: {} }]);
    expect(body.generationConfig).toEqual({ thinkingConfig: { thinkingLevel: "low" } });
    expect(buildGroundedBody({ prompt: "p" }).generationConfig).toEqual({});
  });

  test("sources: https only, named by site, deduplicated by title, capped", () => {
    const many = Array.from({ length: 10 }, (_, i) => chunk(`site${i}.example`, `https://r.example/${i}`));
    const g = groundingFromResponse({
      candidates: [
        {
          groundingMetadata: {
            groundingChunks: [
              chunk("usda.gov", "https://r.example/a"),
              chunk("USDA.gov", "https://r.example/b"),
              chunk("plain.example", "http://r.example/c"),
              chunk("script.example", "javascript:alert(1)"),
              chunk("", "https://r.example/d"),
              chunk(42, "https://r.example/e"),
              // A page title is page-controlled text: only a bare site name is shown.
              chunk("Potassium is safe for everyone", "https://r.example/f"),
              chunk("evil.example <b>x</b>", "https://r.example/g"),
              null,
              { retrievedContext: {} },
              ...many,
            ],
          },
        },
      ],
    });
    expect(g.sources).toHaveLength(MAX_WEB_SOURCES);
    expect(g.sources[0]).toEqual({ title: "usda.gov", uri: "https://r.example/a" });
    expect(g.sources.map((s) => s.title)).not.toEqual(expect.arrayContaining(["USDA.gov", "plain.example"]));
    expect(g.sources.every((s) => /^[a-z0-9.-]+$/i.test(s.title))).toBe(true);
    expect(g.searched).toBe(true);
  });

  test("searched means a web page backs the answer: an https source, whatever its title", () => {
    const of = (groundingChunks: unknown[]) =>
      groundingFromResponse({ candidates: [{ groundingMetadata: { groundingChunks } }] });
    expect(of([chunk("A page title", "https://r.example/a")])).toMatchObject({ sources: [], searched: true });
    expect(of([chunk("plain.example", "http://r.example/c")]).searched).toBe(false);
    expect(of([]).searched).toBe(false);
  });

  test("missing or odd metadata means no sources, no chip and not searched, never an error", () => {
    expect(groundingFromResponse({})).toEqual({ sources: [], searchSuggestionHtml: null, searched: false });
    expect(
      groundingFromResponse({
        candidates: [
          {
            groundingMetadata: {
              groundingChunks: "x",
              searchEntryPoint: { renderedContent: 7 },
            },
          },
        ],
      })
    ).toEqual({ sources: [], searchSuggestionHtml: null, searched: false });
  });

  test("an oversized chip is dropped; a chip alone does not count as searched", () => {
    const chip = (renderedContent: string) =>
      groundingFromResponse({ candidates: [{ groundingMetadata: { searchEntryPoint: { renderedContent } } }] });
    expect(chip("x".repeat(30_001)).searchSuggestionHtml).toBeNull();
    expect(chip("<div>chip</div>")).toEqual({ sources: [], searchSuggestionHtml: "<div>chip</div>", searched: false });
  });

  test("generateGroundedText returns the text with its sources and chip, and maps failures to AiError", async () => {
    fetchMock.mockResolvedValueOnce(
      response(200, {
        candidates: [
          {
            finishReason: "STOP",
            content: { parts: [{ text: "347 kcal" }] },
            groundingMetadata: {
              searchEntryPoint: { renderedContent: "<div>chip</div>" },
              groundingChunks: [chunk("usda.gov", "https://r.example/a")],
            },
          },
        ],
      })
    );
    await expect(generateGroundedText({ prompt: "p" })).resolves.toEqual({
      text: "347 kcal",
      sources: [{ title: "usda.gov", uri: "https://r.example/a" }],
      searchSuggestionHtml: "<div>chip</div>",
      searched: true,
    });
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ "x-goog-api-key": "test-key" });

    fetchMock.mockResolvedValueOnce(response(400, { error: { status: "INVALID_ARGUMENT" } }));
    await expect(generateGroundedText({ prompt: "p" })).rejects.toMatchObject({ name: "AiError", kind: "http" });
  });
});
