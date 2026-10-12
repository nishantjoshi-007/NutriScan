import * as FileSystem from "expo-file-system";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  clearImageCache,
  enforceImageCacheLimits,
  generateFoodImage,
  generateRecipeImage,
  getCachedImage,
  getImageCacheSize,
  imageCacheLimits,
  imageRetryPolicy,
  MAX_IMAGE_CACHE_BYTES,
  MAX_IMAGE_CACHE_FILES,
  normalizeFoodName,
} from "../imageGenerationService";
import { config } from "../../config";
import { logger } from "../../utils/logger";

/**
 * In-memory fake of the SDK 57 `expo-file-system` object API, limited to what the service uses.
 * URIs are plain strings; directory URIs end with "/". A file's `size` is its content length.
 * `__fs` exposes the store, the `create` / `write` spies and a reset to the tests below.
 */
jest.mock("expo-file-system", () => {
  type MockStored = { content: string; size: number; mtime: number };
  type MockPart = string | { uri: string };
  const CACHE_ROOT = "file:///cache/";
  const files = new Map<string, MockStored>();
  const dirs = new Set<string>();
  const spies = { create: jest.fn(), write: jest.fn() };

  const join = (parts: MockPart[]): string =>
    parts
      .map((part) => (typeof part === "string" ? part : part.uri))
      .reduce((acc, part) => (acc.endsWith("/") ? acc + part : `${acc}/${part}`));

  class Directory {
    readonly uri: string;
    constructor(...parts: MockPart[]) {
      const uri = join(parts);
      this.uri = uri.endsWith("/") ? uri : `${uri}/`;
    }
    get exists(): boolean {
      return dirs.has(this.uri);
    }
    create(options?: { idempotent?: boolean; intermediates?: boolean }): void {
      spies.create(this.uri, options);
      if (dirs.has(this.uri) && !options?.idempotent) throw new Error(`Directory exists: ${this.uri}`);
      dirs.add(this.uri);
    }
    delete(): void {
      if (!dirs.delete(this.uri)) throw new Error(`No such directory: ${this.uri}`);
      for (const uri of [...files.keys()]) if (uri.startsWith(this.uri)) files.delete(uri);
    }
    list(): File[] {
      if (!dirs.has(this.uri)) throw new Error(`No such directory: ${this.uri}`);
      return [...files.keys()]
        .filter((uri) => uri.startsWith(this.uri) && !uri.slice(this.uri.length).includes("/"))
        .map((uri) => new File(uri));
    }
  }

  class File {
    readonly uri: string;
    constructor(...parts: MockPart[]) {
      this.uri = join(parts);
    }
    get name(): string {
      return this.uri.slice(this.uri.lastIndexOf("/") + 1);
    }
    get exists(): boolean {
      return files.has(this.uri);
    }
    get size(): number {
      return files.get(this.uri)?.size ?? 0;
    }
    get modificationTime(): number | null {
      return files.get(this.uri)?.mtime ?? null;
    }
    write(content: string, options?: { encoding?: string }): void {
      spies.write(this.uri, content, options);
      files.set(this.uri, { content, size: content.length, mtime: Date.now() });
    }
    async base64(): Promise<string> {
      return files.get(this.uri)?.content ?? "";
    }
    delete(): void {
      if (!files.delete(this.uri)) throw new Error(`No such file: ${this.uri}`);
    }
  }

  const reset = (): void => {
    files.clear();
    dirs.clear();
    dirs.add(CACHE_ROOT);
  };
  reset();

  return {
    __esModule: true,
    File,
    Directory,
    Paths: { cache: new Directory(CACHE_ROOT) },
    __fs: { files, dirs, spies, reset },
  };
});

type FakeFs = {
  files: Map<string, { content: string; size: number; mtime: number }>;
  dirs: Set<string>;
  spies: { create: jest.Mock; write: jest.Mock };
  reset: () => void;
};
const fs = (FileSystem as unknown as { __fs: FakeFs }).__fs;
const CACHE_DIR = "file:///cache/generated_images/";
const INDEX_KEY = "@NutriScan:GeneratedImageCache";

const fetchMock = jest.fn();
let warnSpy: jest.SpyInstance;

const imageBody = (mimeType = "image/png", data = "QUJD") => ({
  candidates: [
    {
      content: {
        parts: [{ text: "here" }, { inlineData: { mimeType, data } }],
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

/** The persisted index as the service wrote it. */
const persistedIndex = async (): Promise<Record<string, { imagePath: string; timestamp: number }>> =>
  JSON.parse((await AsyncStorage.getItem(INDEX_KEY)) ?? "{}");

/** Fresh fake disk, empty cache and index, default limits, warn spy installed. */
const resetService = async () => {
  jest.clearAllMocks();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  imageRetryPolicy.delayMs = 0;
  imageCacheLimits.maxBytes = MAX_IMAGE_CACHE_BYTES;
  imageCacheLimits.maxFiles = MAX_IMAGE_CACHE_FILES;
  config.gemini.apiKey = "test-key";
  warnSpy = jest.spyOn(logger, "warn").mockImplementation(() => undefined);
  await clearImageCache();
  fs.reset();
  jest.clearAllMocks();
};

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
  beforeEach(resetService);

  afterEach(() => {
    warnSpy.mockRestore();
  });

  test("success: writes the inline image to the cache dir and sends the documented request", async () => {
    fetchMock.mockResolvedValueOnce(okResponse(imageBody()));

    const uri = await generateFoodImage("Apple", "thumbnail");

    expect(uri).toMatch(/^file:\/\/\/cache\/generated_images\/apple_thumbnail_\d+\.png$/);
    expect(fs.spies.write).toHaveBeenCalledWith(uri, "QUJD", { encoding: "base64" });
    expect(new FileSystem.File(uri!).exists).toBe(true);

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
    expect(fs.spies.write).not.toHaveBeenCalled();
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
    expect(fs.spies.write).not.toHaveBeenCalled();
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

describe("image cache on disk", () => {
  let nowSpy: jest.SpyInstance;
  let now: number;

  beforeEach(async () => {
    await resetService();
    // Strictly increasing clock so every write gets a distinct timestamp and file name.
    now = 1_700_000_000_000;
    nowSpy = jest.spyOn(Date, "now").mockImplementation(() => (now += 1000));
  });

  afterEach(() => {
    nowSpy.mockRestore();
    warnSpy.mockRestore();
  });

  /** Generate one thumbnail for `name` from a successful response and return its URI. */
  const generate = async (name: string, data = "QUJD"): Promise<string> => {
    fetchMock.mockResolvedValueOnce(okResponse(imageBody("image/png", data)));
    const uri = await generateFoodImage(name, "thumbnail");
    expect(uri).not.toBeNull();
    return uri!;
  };

  test("creates the cache directory once, under Paths.cache", async () => {
    await generate("Apple");
    await generate("Banana");

    expect(fs.spies.create).toHaveBeenCalledTimes(1);
    expect(fs.spies.create).toHaveBeenCalledWith(CACHE_DIR, expect.objectContaining({ idempotent: true }));
    expect(fs.dirs.has(CACHE_DIR)).toBe(true);
  });

  test("a write stores a file:// URI under the cache dir and persists it in the index", async () => {
    const uri = await generate("Apple");

    expect(uri.startsWith(CACHE_DIR)).toBe(true);
    expect(fs.files.has(uri)).toBe(true);
    expect(await persistedIndex()).toEqual({
      apple_thumbnail: { imagePath: uri, timestamp: expect.any(Number) },
    });
    expect(await getCachedImage("Apple")).toBe(uri);
  });

  test("enforceImageCacheLimits evicts the oldest entry past the file limit and drops it from the index", async () => {
    const apple = await generate("Apple");
    const banana = await generate("Banana");
    const cherry = await generate("Cherry");
    expect(Object.keys(await persistedIndex())).toHaveLength(3);

    imageCacheLimits.maxFiles = 2;
    const evicted = await enforceImageCacheLimits();

    expect(evicted).toEqual(["apple_thumbnail"]);
    expect(fs.files.has(apple)).toBe(false);
    expect(fs.files.has(banana)).toBe(true);
    expect(fs.files.has(cherry)).toBe(true);
    expect(Object.keys(await persistedIndex())).toEqual(["banana_thumbnail", "cherry_thumbnail"]);
    expect(await getCachedImage("Apple")).toBeNull();
    expect(await getCachedImage("Banana")).toBe(banana);
  });

  test("a write trims the cache but never evicts the picture it just wrote", async () => {
    imageCacheLimits.maxFiles = 1;
    const apple = await generate("Apple");
    const banana = await generate("Banana");

    expect(fs.files.has(apple)).toBe(false);
    expect(fs.files.has(banana)).toBe(true);
    expect(Object.keys(await persistedIndex())).toEqual(["banana_thumbnail"]);

    // Even a zero limit keeps the file written in the current call.
    imageCacheLimits.maxFiles = 0;
    const cherry = await generate("Cherry");

    expect(fs.files.has(banana)).toBe(false);
    expect(fs.files.has(cherry)).toBe(true);
    expect(await getCachedImage("Cherry")).toBe(cherry);
  });

  test("the byte limit evicts oldest first too", async () => {
    imageCacheLimits.maxBytes = 10;
    const apple = await generate("Apple", "AAAAAAAA"); // 8 bytes in the fake
    const banana = await generate("Banana", "BBBB"); // 12 total > 10

    expect(fs.files.has(apple)).toBe(false);
    expect(fs.files.has(banana)).toBe(true);
    expect(await getImageCacheSize()).toBe(4);
  });

  test("files on disk the index does not know about are evicted before indexed ones", async () => {
    fs.dirs.add(CACHE_DIR);
    fs.files.set(`${CACHE_DIR}orphan_123.png`, { content: "QUJD", size: 4, mtime: 0 });
    imageCacheLimits.maxFiles = 1;

    const apple = await generate("Apple");

    expect(fs.files.has(`${CACHE_DIR}orphan_123.png`)).toBe(false);
    expect(fs.files.has(apple)).toBe(true);
    expect(Object.keys(await persistedIndex())).toEqual(["apple_thumbnail"]);
  });

  test("getImageCacheSize sums the size of every file in the cache dir", async () => {
    expect(await getImageCacheSize()).toBe(0);

    fs.dirs.add(CACHE_DIR);
    fs.files.set(`${CACHE_DIR}a.png`, { content: "", size: 600_000, mtime: 1 });
    fs.files.set(`${CACHE_DIR}b.jpg`, { content: "", size: 400_000, mtime: 2 });

    expect(await getImageCacheSize()).toBe(1_000_000);
  });

  test("clearImageCache removes the directory, the files and the index", async () => {
    const apple = await generate("Apple");

    await clearImageCache();

    expect(fs.dirs.has(CACHE_DIR)).toBe(false);
    expect(fs.files.has(apple)).toBe(false);
    expect(await AsyncStorage.getItem(INDEX_KEY)).toBeNull();
    expect(await getCachedImage("Apple")).toBeNull();
  });
});
