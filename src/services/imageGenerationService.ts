// Image generation service: food / recipe pictures from the Gemini image model via generateContent.
// Features: serial queue, on-disk cache with a persisted index and a size cap, food name
// normalization for reuse.
//
// Imagen was shut down by Google; this talks to `config.gemini.imageModel` with
// `responseModalities: ["IMAGE"]`. Failures are typed `AiError`s internally, but the public
// functions keep their `Promise<string | null>` contract: screens treat null as "no picture".
// Never log prompts, base64 payloads or full responses here.
import { config } from "../config";
import { Directory, File, Paths } from "expo-file-system";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { logger } from "../utils/logger";
import { normalizeFoodName } from "../utils/foodName";
import { AiError, isAiError } from "./ai/errors";

export { normalizeFoodName };

// Storage keys
const IMAGE_CACHE_STORAGE_KEY = "@NutriScan:GeneratedImageCache";

/** One cached picture: its `file://` URI and when it was written (drives eviction order). */
interface CacheEntry {
  imagePath: string;
  timestamp: number;
}

// In-memory cache for quick access; mirrors the persisted index.
const memoryCache: Map<string, CacheEntry> = new Map();

type ImageStyle = "thumbnail" | "hero" | "list";

// Queue system for rate limiting
let isProcessingQueue = false;
const imageQueue: {
  foodName: string;
  style: ImageStyle;
  resolve: (value: string | null) => void;
  reject: (error: Error) => void;
}[] = [];

// Directory for generated images, under the OS cache dir (the system may purge it when low on space).
const IMAGE_CACHE_DIR_NAME = "generated_images";
const imageCacheDir = (): Directory => new Directory(Paths.cache, IMAGE_CACHE_DIR_NAME);

/**
 * Cache cap. 1K JPEGs from the image model are ~580 KB each, so 120 files is ~70 MB.
 * `imageCacheLimits` is mutable (like `imageRetryPolicy`) so tests can shrink the limits.
 */
export const MAX_IMAGE_CACHE_BYTES = 100 * 1024 * 1024;
export const MAX_IMAGE_CACHE_FILES = 120;
export const imageCacheLimits = { maxBytes: MAX_IMAGE_CACHE_BYTES, maxFiles: MAX_IMAGE_CACHE_FILES };

/** Aspect ratios accepted by the Gemini image model. */
type ImageAspectRatio = "1:1" | "2:3" | "3:2" | "3:4" | "4:3" | "4:5" | "5:4" | "9:16" | "16:9" | "21:9";
/** Output sizes accepted by the Gemini image model. 512 for thumbnails / lists, 1K for hero shots. */
// gemini-3.1-flash-lite-image rejects "512" (verified live 2026-10-11); 1K is its smallest size.
type ImageSize = "1K" | "2K" | "4K";

interface ImageRequestOptions {
  aspectRatio: ImageAspectRatio;
  imageSize: ImageSize;
}

interface GeneratedImage {
  base64: string;
  mimeType: string;
}

interface GeminiImagePart {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
}

interface GeminiImageResponseBody {
  candidates?: {
    content?: { parts?: GeminiImagePart[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string };
}

interface PersistedImageCache {
  [normalizedFoodName: string]: CacheEntry;
}

/** Statuses that get exactly one retry. Injectable delay so tests stay fast. */
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
export const imageRetryPolicy = { delayMs: 1500 };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A `File` for `uri`, or null when the URI is malformed or points at a directory (treated as missing). */
const fileAt = (uri: string): File | null => {
  try {
    return new File(uri);
  } catch {
    return null;
  }
};

/**
 * Load persisted cache from AsyncStorage
 */
const loadPersistedCache = async (): Promise<void> => {
  try {
    const cached = await AsyncStorage.getItem(IMAGE_CACHE_STORAGE_KEY);
    if (!cached) return;
    const parsedCache: PersistedImageCache = JSON.parse(cached);
    // Keep only entries whose file is still on disk; the OS may have purged the cache dir.
    for (const [key, value] of Object.entries(parsedCache)) {
      const file = fileAt(value.imagePath);
      if (file?.exists) {
        memoryCache.set(key, { imagePath: value.imagePath, timestamp: value.timestamp ?? file.modificationTime ?? 0 });
      }
    }
  } catch (error) {
    logger.error("Failed to load persisted image cache:", error);
  }
};

/**
 * Save cache to AsyncStorage
 */
const savePersistedCache = async (): Promise<void> => {
  try {
    const cacheObj: PersistedImageCache = {};
    memoryCache.forEach((entry, key) => {
      cacheObj[key] = { imagePath: entry.imagePath, timestamp: entry.timestamp };
    });
    await AsyncStorage.setItem(IMAGE_CACHE_STORAGE_KEY, JSON.stringify(cacheObj));
  } catch (error) {
    logger.error("Failed to save persisted image cache:", error);
  }
};

// Initialize cache on service load
loadPersistedCache();

/**
 * Process the image generation queue one at a time
 */
const processQueue = async (): Promise<void> => {
  if (isProcessingQueue || imageQueue.length === 0) {
    return;
  }

  isProcessingQueue = true;

  while (imageQueue.length > 0) {
    const task = imageQueue.shift()!;

    try {
      const result = await generateImageInternal(task.foodName, task.style);
      task.resolve(result);
    } catch (error) {
      task.reject(error as Error);
    }

    // Small delay between requests to avoid rate limiting
    if (imageQueue.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  isProcessingQueue = false;
};

/** Map a non-2xx status to a typed error. Same rules as ai/geminiClient.ts. */
const classifyHttp = (status: number, body: GeminiImageResponseBody | null): AiError => {
  const detail = `http_${status}${body?.error?.status ? `_${body.error.status}` : ""}`;
  const apiMessage = body?.error?.message ?? "";
  if (status === 401 || status === 403 || status === 404 || (status === 400 && /api key/i.test(apiMessage))) {
    return new AiError("config", "AI image service rejected the app configuration", { status, detail });
  }
  if (status === 429) return new AiError("rate_limit", "AI image service rate limit reached", { status, detail });
  if (status >= 500) return new AiError("server", "AI image service error", { status, detail });
  return new AiError("http", "AI image service returned an error", { status, detail });
};

const classifyNetwork = (error: unknown): AiError => {
  const name = (error as { name?: string } | null)?.name;
  if (name === "TimeoutError" || name === "AbortError") {
    return new AiError("timeout", "AI image request timed out", { detail: "timeout", cause: error });
  }
  return new AiError("network", "Could not reach the AI image service", { detail: "network", cause: error });
};

/** Pull the first inline image out of a 2xx body, or throw the matching AiError. */
const imageFromResponse = (body: GeminiImageResponseBody): GeneratedImage => {
  if (body.promptFeedback?.blockReason) {
    throw new AiError("blocked", "Image prompt was blocked", { detail: `blocked_${body.promptFeedback.blockReason}` });
  }
  const candidate = body.candidates?.[0];
  if (!candidate) throw new AiError("blocked", "No image candidates returned", { detail: "no_candidates" });
  const reason = candidate.finishReason;
  if (reason && reason !== "STOP") {
    throw new AiError("blocked", "Image response was blocked", { detail: `finish_${reason}` });
  }
  const inline = (candidate.content?.parts ?? []).find((part) => part.inlineData?.data)?.inlineData;
  if (!inline?.data) throw new AiError("invalid_response", "Response had no image part", { detail: "no_inline_data" });
  return { base64: inline.data, mimeType: inline.mimeType || "image/png" };
};

/**
 * Call the Gemini image model once (plus one retry on 429 / 5xx / network failure).
 * Returns the raw image; callers decide where to store it.
 */
const requestImage = async (prompt: string, options: ImageRequestOptions): Promise<GeneratedImage> => {
  const apiKey = config.gemini.apiKey;
  if (!apiKey) throw new AiError("config", "Gemini API key is not set", { detail: "missing_key" });

  const url = config.gemini.generateContentUrl(config.gemini.imageModel);
  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseModalities: ["IMAGE"],
      imageConfig: { aspectRatio: options.aspectRatio, imageSize: options.imageSize },
    },
  });

  let lastError: AiError | null = null;
  for (let attempt = 0; attempt <= 1; attempt++) {
    if (attempt > 0) await sleep(imageRetryPolicy.delayMs);

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body,
        signal: AbortSignal.timeout(config.gemini.imageTimeoutMs),
      });
    } catch (error) {
      lastError = classifyNetwork(error);
      if (lastError.kind === "network") continue;
      throw lastError;
    }

    let json: GeminiImageResponseBody | null = null;
    try {
      json = (await response.json()) as GeminiImageResponseBody;
    } catch {
      json = null;
    }

    if (!response.ok) {
      lastError = classifyHttp(response.status, json);
      if (RETRYABLE_STATUS.has(response.status)) continue;
      throw lastError;
    }
    if (!json) throw new AiError("invalid_response", "Response body was not JSON", { detail: "body_parse" });

    return imageFromResponse(json);
  }

  throw lastError ?? new AiError("http", "AI image request failed", { detail: "exhausted" });
};

/** File extension for a response mime type; unknown types are stored as PNG. */
const extensionForMimeType = (mimeType: string): string => {
  const subtype = mimeType.toLowerCase().split("/")[1] ?? "";
  if (subtype === "jpeg" || subtype === "jpg") return "jpg";
  if (subtype === "webp") return "webp";
  return "png";
};

/** Log a failure without leaking the prompt or the payload. */
const logImageFailure = (what: string, error: unknown): void => {
  if (isAiError(error)) {
    logger.warn(`${what} failed`, { kind: error.kind, detail: error.detail, status: error.status });
  } else {
    logger.warn(`${what} failed`, { kind: "unknown", detail: error instanceof Error ? error.message : String(error) });
  }
};

/** Create the cache directory on first use. */
const ensureCacheDir = (): Directory => {
  const dir = imageCacheDir();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};

interface EvictionCandidate {
  /** Cache key in the index, or null for a file on disk the index does not know about. */
  key: string | null;
  file: File;
  timestamp: number;
  size: number;
}

/**
 * Evict the oldest cached pictures until the cache is under both `imageCacheLimits`.
 * Age comes from the index `timestamp`; files on disk the index does not know about (a crash
 * between write and save) fall back to `File.modificationTime` and are evicted first.
 * `keep` names a cache key that is never evicted: the picture written in the current call.
 * Runs after every successful write; exported so tests can drive it directly.
 * @returns the cache keys that were evicted (orphan files are deleted but have no key).
 */
export const enforceImageCacheLimits = async ({ keep }: { keep?: string } = {}): Promise<string[]> => {
  const evictedKeys: string[] = [];
  try {
    const candidates: EvictionCandidate[] = [];
    const indexedNames = new Set<string>();
    let indexChanged = false;

    for (const [key, entry] of memoryCache) {
      const file = fileAt(entry.imagePath);
      if (!file?.exists) {
        memoryCache.delete(key);
        indexChanged = true;
        continue;
      }
      indexedNames.add(file.name);
      candidates.push({ key, file, timestamp: entry.timestamp, size: file.size });
    }

    const dir = imageCacheDir();
    if (dir.exists) {
      for (const item of dir.list()) {
        if (item instanceof File && !indexedNames.has(item.name)) {
          candidates.push({ key: null, file: item, timestamp: item.modificationTime ?? 0, size: item.size });
        }
      }
    }

    let totalBytes = candidates.reduce((sum, candidate) => sum + candidate.size, 0);
    let totalFiles = candidates.length;
    const overLimit = () => totalBytes > imageCacheLimits.maxBytes || totalFiles > imageCacheLimits.maxFiles;

    candidates.sort((a, b) => a.timestamp - b.timestamp);
    for (const candidate of candidates) {
      if (!overLimit()) break;
      if (candidate.key !== null && candidate.key === keep) continue;
      try {
        candidate.file.delete();
      } catch (error) {
        logger.warn("Could not delete a cached image", {
          detail: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
      if (candidate.key !== null) {
        memoryCache.delete(candidate.key);
        evictedKeys.push(candidate.key);
        indexChanged = true;
      }
      totalBytes -= candidate.size;
      totalFiles -= 1;
    }

    if (indexChanged) await savePersistedCache();
  } catch (error) {
    logger.error("Failed to enforce image cache limits:", error);
  }
  return evictedKeys;
};

/**
 * Generate an image for `prompt`, write it to the cache directory under `cacheKey`,
 * persist the index and trim the cache to its limits. Throws AiError or a filesystem error;
 * callers map to null.
 */
const generateAndCache = async (cacheKey: string, prompt: string, options: ImageRequestOptions): Promise<string> => {
  const dir = ensureCacheDir();

  const image = await requestImage(prompt, options);

  const extension = extensionForMimeType(image.mimeType);
  const fileName = `${cacheKey.replace(/[^a-z0-9]/gi, "_")}_${Date.now()}.${extension}`;
  const file = new File(dir, fileName);
  // The model returns base64; `File.write` decodes it when told the encoding.
  file.write(image.base64, { encoding: "base64" });

  memoryCache.set(cacheKey, { imagePath: file.uri, timestamp: Date.now() });
  const evicted = await enforceImageCacheLimits({ keep: cacheKey });
  // Eviction already persisted the index when it changed anything.
  if (evicted.length === 0) await savePersistedCache();

  return file.uri;
};

/** Return the cached path for `cacheKey` if the file is still on disk. */
const cachedPathIfExists = async (cacheKey: string): Promise<string | null> => {
  const entry = memoryCache.get(cacheKey);
  if (!entry) return null;
  return fileAt(entry.imagePath)?.exists ? entry.imagePath : null;
};

/**
 * Internal function that actually generates the image
 */
const generateImageInternal = async (foodName: string, style: ImageStyle): Promise<string | null> => {
  const normalizedName = normalizeFoodName(foodName);
  const cacheKey = `${normalizedName}_${style}`;

  // Check memory cache first
  const cached = await cachedPathIfExists(cacheKey);
  if (cached) return cached;

  try {
    const prompt = createFoodImagePrompt(foodName, style);
    const options: ImageRequestOptions =
      style === "hero" ? { aspectRatio: "4:3", imageSize: "1K" } : { aspectRatio: "1:1", imageSize: "1K" };
    return await generateAndCache(cacheKey, prompt, options);
  } catch (error) {
    logImageFailure("Food image generation", error);
    return null;
  }
};

/**
 * Generate an image for a food item using the Gemini image model
 * Uses a queue system to process one at a time
 * @param foodName - Name of the food item
 * @param style - Style of image (thumbnail, hero, list)
 * @returns Promise<string | null> - URI of the generated image or null if failed
 */
export const generateFoodImage = async (foodName: string, style: ImageStyle = "thumbnail"): Promise<string | null> => {
  const normalizedName = normalizeFoodName(foodName);
  const cacheKey = `${normalizedName}_${style}`;

  // Check memory cache first
  const cached = await cachedPathIfExists(cacheKey);
  if (cached) return cached;

  // Add to queue and return a promise
  return new Promise((resolve, reject) => {
    imageQueue.push({ foodName, style, resolve, reject });
    processQueue();
  });
};

/**
 * Generate an image for a recipe (same as food but with different prompt)
 * @param recipeName - Name of the recipe
 * @param description - Optional description for better image generation
 * @returns Promise<string | null> - URI of the generated image or null if failed
 */
export const generateRecipeImage = async (recipeName: string, description?: string): Promise<string | null> => {
  const normalizedName = normalizeFoodName(recipeName);
  const cacheKey = `recipe_${normalizedName}`;

  // Check memory cache first
  const cached = await cachedPathIfExists(cacheKey);
  if (cached) return cached;

  try {
    const prompt = createRecipeImagePrompt(recipeName, description);
    return await generateAndCache(cacheKey, prompt, { aspectRatio: "4:3", imageSize: "1K" });
  } catch (error) {
    logImageFailure("Recipe image generation", error);
    return null;
  }
};

/**
 * Get cached image for a food name (if exists)
 * @param foodName - Name of the food item
 * @param style - Style of image
 * @returns string | null - Cached image path or null
 */
export const getCachedImage = async (foodName: string, style: ImageStyle = "thumbnail"): Promise<string | null> => {
  const normalizedName = normalizeFoodName(foodName);
  return cachedPathIfExists(`${normalizedName}_${style}`);
};

/**
 * Get cached recipe image (if exists)
 * @param recipeName - Name of the recipe
 * @returns string | null - Cached image path or null
 */
export const getCachedRecipeImage = async (recipeName: string): Promise<string | null> => {
  const normalizedName = normalizeFoodName(recipeName);
  return cachedPathIfExists(`recipe_${normalizedName}`);
};

/**
 * Find any cached image for a food name (checks all styles)
 * Useful for finding existing images regardless of style
 * @param foodName - Name of the food item
 * @returns string | null - Cached image path or null
 */
export const findAnyCachedImage = async (foodName: string): Promise<string | null> => {
  const normalizedName = normalizeFoodName(foodName);
  const styles: ImageStyle[] = ["thumbnail", "hero", "list"];

  // Also check recipe style
  const recipe = await cachedPathIfExists(`recipe_${normalizedName}`);
  if (recipe) return recipe;

  // Check all food styles
  for (const style of styles) {
    const cached = await cachedPathIfExists(`${normalizedName}_${style}`);
    if (cached) return cached;
  }
  return null;
};

/**
 * Constraints appended to every prompt. Replaces Imagen's `personGeneration: "dont_allow"`,
 * which generateContent has no equivalent for.
 */
const PROMPT_CONSTRAINTS =
  "The image must contain no text, no letters, no watermark, no people and no hands; show a single dish only.";

/**
 * Create a descriptive prompt for food image generation
 */
const createFoodImagePrompt = (foodName: string, style: ImageStyle): string => {
  const basePrompt = `Professional food photography of ${foodName}`;

  if (style === "hero") {
    return `${basePrompt}, beautifully plated on a clean white plate, soft natural lighting, shallow depth of field, restaurant quality presentation, appetizing and delicious looking, high resolution, food magazine style photography. ${PROMPT_CONSTRAINTS}`;
  } else if (style === "list") {
    return `${basePrompt}, overhead shot, clean minimal background, soft diffused lighting, appetizing presentation, food blog style photography. ${PROMPT_CONSTRAINTS}`;
  }
  // thumbnail
  return `${basePrompt}, close-up shot, vibrant colors, appetizing, clean background, professional food photography. ${PROMPT_CONSTRAINTS}`;
};

/**
 * Create a descriptive prompt for recipe image generation
 */
const createRecipeImagePrompt = (recipeName: string, description?: string): string => {
  const descPart = description ? `, ${description}` : "";
  return `Professional food photography of ${recipeName}${descPart}, beautifully plated, garnished appropriately, soft natural lighting, shallow depth of field, restaurant quality presentation, appetizing and delicious looking, overhead angle, clean white or wooden table background, food magazine style. ${PROMPT_CONSTRAINTS}`;
};

/**
 * Clear the image cache
 */
export const clearImageCache = async (): Promise<void> => {
  try {
    const dir = imageCacheDir();
    if (dir.exists) dir.delete();
    memoryCache.clear();
    await AsyncStorage.removeItem(IMAGE_CACHE_STORAGE_KEY);
  } catch (error) {
    logger.error("Failed to clear image cache:", error);
  }
};

/**
 * Get cache size in bytes
 */
export const getImageCacheSize = async (): Promise<number> => {
  try {
    const dir = imageCacheDir();
    if (!dir.exists) return 0;
    return dir.list().reduce((total, item) => total + (item instanceof File ? item.size : 0), 0);
  } catch (error) {
    logger.error("Failed to get cache size:", error);
    return 0;
  }
};

/**
 * Get number of pending items in the queue
 */
export const getQueueLength = (): number => {
  return imageQueue.length;
};
