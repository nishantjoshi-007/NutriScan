import * as FileSystem from "expo-file-system/legacy";
import imageGenerationService, {
  clearImageCache,
  generateFoodImage,
  generateRecipeImage,
  imageRetryPolicy,
} from "../imageGenerationService";
import { config } from "../../config";
import { logger } from "../../utils/logger";

jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/",
  EncodingType: { Base64: "base64" },
  getInfoAsync: jest.fn(async () => ({ exists: false })),
  makeDirectoryAsync: jest.fn(async () => undefined),
  writeAsStringAsync: jest.fn(async () => undefined),
  readDirectoryAsync: jest.fn(async () => []),
  deleteAsync: jest.fn(async () => undefined),
}));

const { normalizeFoodName } = imageGenerationService;

const writeAsStringAsync = FileSystem.writeAsStringAsync as jest.Mock;

const fetchMock = jest.fn();
let warnSpy: jest.SpyInstance;

const imageBody = (mimeType = "image/png") => ({
  candidates: [
    {
      content: {
        parts: [{ text: "here" }, { inlineData: { mimeType, data: "QUJD" } }],
      },
    },
  ],
});

const okResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const errorResponse = (status: number) => ({
  ok: false,
  status,
  json: async () => ({ error: { code: status, message: "nope", status: "ERR" } }),
});

/** The parsed JSON body of the n-th fetch call. */
const sentBody = (call = 0) => JSON.parse(fetchMock.mock.calls[call][1].body as string);

describe("normalizeFoodName", () => {
  test("strips weight and quantity suffixes so the same food shares one cache key", () => {
    expect(normalizeFoodName("Apple 100g")).toBe("apple");
    expect(normalizeFoodName("apple 150 grams")).toBe("apple");
    expect(normalizeFoodName("  Paneer Tikka 2 pieces ")).toBe("paneer tikka");
  });

  test("collapses whitespace and lowercases", () => {
    expect(normalizeFoodName("Dal   Tadka")).toBe("dal tadka");
  });
});

describe("image generation via Gemini generateContent", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    imageRetryPolicy.delayMs = 0;
    config.gemini.apiKey = "test-key";
    warnSpy = jest.spyOn(logger, "warn").mockImplementation(() => undefined);
    await clearImageCache();
    jest.clearAllMocks();
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  test("success: writes the inline image to the cache dir and sends the documented request", async () => {
    fetchMock.mockResolvedValueOnce(okResponse(imageBody()));

    const uri = await generateFoodImage("Apple", "thumbnail");

    expect(uri).toMatch(/^file:\/\/\/cache\/generated_images\/apple_thumbnail_\d+\.png$/);
    expect(writeAsStringAsync).toHaveBeenCalledWith(uri, "QUJD", { encoding: "base64" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("gemini-3.1-flash-lite-image:generateContent");
    expect(url).not.toContain("key=");
    expect(init.method).toBe("POST");
    expect(init.headers["x-goog-api-key"]).toBe("test-key");
    expect(init.signal).toBeInstanceOf(AbortSignal);

    const body = sentBody();
    expect(body.contents[0].parts[0].text).toContain("Apple");
    expect(body.contents[0].parts[0].text).toMatch(/no text/i);
    expect(body.contents[0].parts[0].text).toMatch(/no people/i);
    expect(body.generationConfig.responseModalities).toEqual(["IMAGE"]);
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: "1:1", imageSize: "1K" });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  test("hero style asks for a 4:3 1K image", async () => {
    fetchMock.mockResolvedValueOnce(okResponse(imageBody()));

    await generateFoodImage("Dal Tadka", "hero");

    expect(sentBody().generationConfig.imageConfig).toEqual({ aspectRatio: "4:3", imageSize: "1K" });
  });

  test("saves JPEG responses with a .jpg extension", async () => {
    fetchMock.mockResolvedValueOnce(okResponse(imageBody("image/jpeg")));

    const uri = await generateRecipeImage("Khichdi", "comforting rice and lentils");

    expect(uri).toMatch(/^file:\/\/\/cache\/generated_images\/recipe_khichdi_\d+\.jpg$/);
    expect(sentBody().generationConfig.imageConfig).toEqual({ aspectRatio: "4:3", imageSize: "1K" });
  });

  test("429 then success: retries once and resolves", async () => {
    fetchMock.mockResolvedValueOnce(errorResponse(429)).mockResolvedValueOnce(okResponse(imageBody()));

    const uri = await generateFoodImage("Banana", "thumbnail");

    expect(uri).toMatch(/\.png$/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  test("429 twice: gives up after one retry and resolves null", async () => {
    fetchMock.mockResolvedValueOnce(errorResponse(429)).mockResolvedValueOnce(errorResponse(429));

    const uri = await generateFoodImage("Mango", "thumbnail");

    expect(uri).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalledWith(
      "Food image generation failed",
      expect.objectContaining({ kind: "rate_limit", status: 429 })
    );
    expect(writeAsStringAsync).not.toHaveBeenCalled();
  });

  test("blocked prompt: resolves null without retrying", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ promptFeedback: { blockReason: "SAFETY" } }));

    const uri = await generateFoodImage("Guava", "thumbnail");

    expect(uri).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      "Food image generation failed",
      expect.objectContaining({ kind: "blocked", detail: "blocked_SAFETY" })
    );
    expect(writeAsStringAsync).not.toHaveBeenCalled();
  });

  test("empty candidates: treated as blocked", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ candidates: [] }));

    expect(await generateFoodImage("Papaya", "list")).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith("Food image generation failed", expect.objectContaining({ kind: "blocked" }));
  });

  test("401: configuration error, resolves null, no retry", async () => {
    fetchMock.mockResolvedValueOnce(errorResponse(401));

    const uri = await generateFoodImage("Orange", "thumbnail");

    expect(uri).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      "Food image generation failed",
      expect.objectContaining({ kind: "config", status: 401 })
    );
  });

  test("response without an image part: invalid_response, resolves null", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ candidates: [{ content: { parts: [{ text: "only words" }] } }] }));

    expect(await generateFoodImage("Pear", "thumbnail")).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      "Food image generation failed",
      expect.objectContaining({ kind: "invalid_response" })
    );
  });

  test("missing API key: config error without a network call", async () => {
    config.gemini.apiKey = undefined;

    expect(await generateFoodImage("Grapes", "thumbnail")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      "Food image generation failed",
      expect.objectContaining({ kind: "config", detail: "missing_key" })
    );
  });

  test("never logs the base64 payload or the prompt", async () => {
    fetchMock.mockResolvedValueOnce(errorResponse(500)).mockResolvedValueOnce(errorResponse(503));

    await generateFoodImage("Secret Dish", "thumbnail");

    const logged = JSON.stringify(warnSpy.mock.calls);
    expect(logged).not.toContain("QUJD");
    expect(logged).not.toContain("Professional food photography");
    expect(logged).toContain('"kind":"server"');
  });
});
