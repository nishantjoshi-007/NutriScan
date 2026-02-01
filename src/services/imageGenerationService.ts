// Image Generation Service using Google Imagen 4.0
// Features: Queue system, persistent storage, food name normalization for reuse
import { config } from "../config";
import * as FileSystem from "expo-file-system";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Storage keys
const IMAGE_CACHE_STORAGE_KEY = "@NutriScan:GeneratedImageCache";

// In-memory cache for quick access
let memoryCache: Map<string, string> = new Map();

// Queue system for rate limiting
let isProcessingQueue = false;
const imageQueue: Array<{
  foodName: string;
  style: "thumbnail" | "hero" | "list";
  resolve: (value: string | null) => void;
  reject: (error: Error) => void;
}> = [];

// Directory for storing generated images
const IMAGE_CACHE_DIR = `${FileSystem.cacheDirectory}generated_images/`;

interface ImageGenerationResponse {
  predictions?: Array<{
    bytesBase64Encoded: string;
    mimeType: string;
  }>;
  error?: {
    message: string;
    code: number;
  };
}

interface PersistedImageCache {
  [normalizedFoodName: string]: {
    imagePath: string;
    timestamp: number;
  };
}

/**
 * Normalize food name for consistent caching
 * e.g., "Apple 100g" and "apple 150 grams" both become "apple"
 */
const normalizeFoodName = (foodName: string): string => {
  return foodName
    .toLowerCase()
    .trim()
    // Remove weight/quantity patterns like "100g", "150 grams", "2 cups", etc.
    .replace(/\d+\s*(g|gm|grams?|kg|ml|l|oz|cups?|tbsp|tsp|pieces?|slices?)\b/gi, "")
    // Remove numbers
    .replace(/\d+/g, "")
    // Remove extra whitespace
    .replace(/\s+/g, " ")
    .trim();
};

/**
 * Load persisted cache from AsyncStorage
 */
const loadPersistedCache = async (): Promise<void> => {
  try {
    const cached = await AsyncStorage.getItem(IMAGE_CACHE_STORAGE_KEY);
    if (cached) {
      const parsedCache: PersistedImageCache = JSON.parse(cached);
      // Verify each cached file still exists
      for (const [key, value] of Object.entries(parsedCache)) {
        const fileInfo = await FileSystem.getInfoAsync(value.imagePath);
        if (fileInfo.exists) {
          memoryCache.set(key, value.imagePath);
        }
      }
    }
  } catch (error) {
    console.error("Failed to load persisted image cache:", error);
  }
};

/**
 * Save cache to AsyncStorage
 */
const savePersistedCache = async (): Promise<void> => {
  try {
    const cacheObj: PersistedImageCache = {};
    memoryCache.forEach((imagePath, key) => {
      cacheObj[key] = {
        imagePath,
        timestamp: Date.now(),
      };
    });
    await AsyncStorage.setItem(IMAGE_CACHE_STORAGE_KEY, JSON.stringify(cacheObj));
  } catch (error) {
    console.error("Failed to save persisted image cache:", error);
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

/**
 * Internal function that actually generates the image
 */
const generateImageInternal = async (
  foodName: string,
  style: "thumbnail" | "hero" | "list"
): Promise<string | null> => {
  const normalizedName = normalizeFoodName(foodName);
  const cacheKey = `${normalizedName}_${style}`;

  // Check memory cache first
  if (memoryCache.has(cacheKey)) {
    const cachedPath = memoryCache.get(cacheKey)!;
    const fileInfo = await FileSystem.getInfoAsync(cachedPath);
    if (fileInfo.exists) {
      return cachedPath;
    }
  }

  try {
    // Ensure cache directory exists
    const dirInfo = await FileSystem.getInfoAsync(IMAGE_CACHE_DIR);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(IMAGE_CACHE_DIR, { intermediates: true });
    }

    // Create a descriptive prompt for the food
    const prompt = createFoodImagePrompt(foodName, style);

    // Call Imagen 4.0 API
    const response = await fetch(
      `${config.gemini.imageUrl}?key=${config.gemini.apiKey}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          instances: [
            {
              prompt: prompt,
            },
          ],
          parameters: {
            sampleCount: 1,
            aspectRatio: style === "thumbnail" ? "1:1" : "4:3",
            safetyFilterLevel: "block_few",
            personGeneration: "dont_allow",
          },
        }),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Imagen API error:", errorText);
      throw new Error(`Imagen API error: ${response.status}`);
    }

    const data: ImageGenerationResponse = await response.json();

    if (data.error) {
      console.error("Imagen API returned error:", data.error);
      throw new Error(data.error.message);
    }

    if (!data.predictions || data.predictions.length === 0) {
      throw new Error("No image generated");
    }

    // Save the base64 image to a file
    const base64Image = data.predictions[0].bytesBase64Encoded;
    const fileName = `${cacheKey.replace(/[^a-z0-9]/gi, "_")}_${Date.now()}.png`;
    const fileUri = `${IMAGE_CACHE_DIR}${fileName}`;

    await FileSystem.writeAsStringAsync(fileUri, base64Image, {
      encoding: FileSystem.EncodingType.Base64,
    });

    // Cache the URI
    memoryCache.set(cacheKey, fileUri);

    // Persist to AsyncStorage
    await savePersistedCache();

    return fileUri;
  } catch (error) {
    console.error("Image generation failed:", error);
    return null;
  }
};

/**
 * Generate an image for a food item using Imagen 4.0
 * Uses a queue system to process one at a time
 * @param foodName - Name of the food item
 * @param style - Style of image (thumbnail, hero, list)
 * @returns Promise<string | null> - URI of the generated image or null if failed
 */
export const generateFoodImage = async (
  foodName: string,
  style: "thumbnail" | "hero" | "list" = "thumbnail"
): Promise<string | null> => {
  const normalizedName = normalizeFoodName(foodName);
  const cacheKey = `${normalizedName}_${style}`;

  // Check memory cache first (synchronous check)
  if (memoryCache.has(cacheKey)) {
    const cachedPath = memoryCache.get(cacheKey)!;
    try {
      const fileInfo = await FileSystem.getInfoAsync(cachedPath);
      if (fileInfo.exists) {
        return cachedPath;
      }
    } catch {
      // File doesn't exist, continue to generate
    }
  }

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
export const generateRecipeImage = async (
  recipeName: string,
  description?: string
): Promise<string | null> => {
  const normalizedName = normalizeFoodName(recipeName);
  const cacheKey = `recipe_${normalizedName}`;

  // Check memory cache first
  if (memoryCache.has(cacheKey)) {
    const cachedPath = memoryCache.get(cacheKey)!;
    try {
      const fileInfo = await FileSystem.getInfoAsync(cachedPath);
      if (fileInfo.exists) {
        return cachedPath;
      }
    } catch {
      // Continue to generate
    }
  }

  try {
    const dirInfo = await FileSystem.getInfoAsync(IMAGE_CACHE_DIR);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(IMAGE_CACHE_DIR, { intermediates: true });
    }

    const prompt = createRecipeImagePrompt(recipeName, description);

    const response = await fetch(
      `${config.gemini.imageUrl}?key=${config.gemini.apiKey}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          instances: [
            {
              prompt: prompt,
            },
          ],
          parameters: {
            sampleCount: 1,
            aspectRatio: "4:3",
            safetyFilterLevel: "block_few",
            personGeneration: "dont_allow",
          },
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Imagen API error: ${response.status}`);
    }

    const data: ImageGenerationResponse = await response.json();

    if (data.error || !data.predictions || data.predictions.length === 0) {
      throw new Error(data.error?.message || "No image generated");
    }

    const base64Image = data.predictions[0].bytesBase64Encoded;
    const fileName = `${cacheKey.replace(/[^a-z0-9]/gi, "_")}_${Date.now()}.png`;
    const fileUri = `${IMAGE_CACHE_DIR}${fileName}`;

    await FileSystem.writeAsStringAsync(fileUri, base64Image, {
      encoding: FileSystem.EncodingType.Base64,
    });

    memoryCache.set(cacheKey, fileUri);
    await savePersistedCache();

    return fileUri;
  } catch (error) {
    console.error("Recipe image generation failed:", error);
    return null;
  }
};

/**
 * Get cached image for a food name (if exists)
 * @param foodName - Name of the food item
 * @param style - Style of image
 * @returns string | null - Cached image path or null
 */
export const getCachedImage = async (
  foodName: string,
  style: "thumbnail" | "hero" | "list" = "thumbnail"
): Promise<string | null> => {
  const normalizedName = normalizeFoodName(foodName);
  const cacheKey = `${normalizedName}_${style}`;

  if (memoryCache.has(cacheKey)) {
    const cachedPath = memoryCache.get(cacheKey)!;
    try {
      const fileInfo = await FileSystem.getInfoAsync(cachedPath);
      if (fileInfo.exists) {
        return cachedPath;
      }
    } catch {
      // File doesn't exist
    }
  }
  return null;
};

/**
 * Get cached recipe image (if exists)
 * @param recipeName - Name of the recipe
 * @returns string | null - Cached image path or null
 */
export const getCachedRecipeImage = async (
  recipeName: string
): Promise<string | null> => {
  const normalizedName = normalizeFoodName(recipeName);
  const cacheKey = `recipe_${normalizedName}`;

  if (memoryCache.has(cacheKey)) {
    const cachedPath = memoryCache.get(cacheKey)!;
    try {
      const fileInfo = await FileSystem.getInfoAsync(cachedPath);
      if (fileInfo.exists) {
        return cachedPath;
      }
    } catch {
      // File doesn't exist
    }
  }
  return null;
};

/**
 * Find any cached image for a food name (checks all styles)
 * Useful for finding existing images regardless of style
 * @param foodName - Name of the food item
 * @returns string | null - Cached image path or null
 */
export const findAnyCachedImage = async (
  foodName: string
): Promise<string | null> => {
  const normalizedName = normalizeFoodName(foodName);
  const styles = ["thumbnail", "hero", "list"] as const;

  // Also check recipe style
  const recipeKey = `recipe_${normalizedName}`;
  if (memoryCache.has(recipeKey)) {
    const cachedPath = memoryCache.get(recipeKey)!;
    try {
      const fileInfo = await FileSystem.getInfoAsync(cachedPath);
      if (fileInfo.exists) {
        return cachedPath;
      }
    } catch {
      // Continue checking other styles
    }
  }

  // Check all food styles
  for (const style of styles) {
    const cacheKey = `${normalizedName}_${style}`;
    if (memoryCache.has(cacheKey)) {
      const cachedPath = memoryCache.get(cacheKey)!;
      try {
        const fileInfo = await FileSystem.getInfoAsync(cachedPath);
        if (fileInfo.exists) {
          return cachedPath;
        }
      } catch {
        // Continue checking other styles
      }
    }
  }
  return null;
};

/**
 * Create a descriptive prompt for food image generation
 */
const createFoodImagePrompt = (foodName: string, style: "thumbnail" | "hero" | "list"): string => {
  const basePrompt = `Professional food photography of ${foodName}`;

  if (style === "hero") {
    return `${basePrompt}, beautifully plated on a clean white plate, soft natural lighting, shallow depth of field, restaurant quality presentation, appetizing and delicious looking, high resolution, food magazine style photography`;
  } else if (style === "list") {
    return `${basePrompt}, overhead shot, clean minimal background, soft diffused lighting, appetizing presentation, food blog style photography`;
  }
  // thumbnail
  return `${basePrompt}, close-up shot, vibrant colors, appetizing, clean background, professional food photography`;
};

/**
 * Create a descriptive prompt for recipe image generation
 */
const createRecipeImagePrompt = (recipeName: string, description?: string): string => {
  const descPart = description ? `, ${description}` : "";
  return `Professional food photography of ${recipeName}${descPart}, beautifully plated, garnished appropriately, soft natural lighting, shallow depth of field, restaurant quality presentation, appetizing and delicious looking, overhead angle, clean white or wooden table background, food magazine style`;
};

/**
 * Clear the image cache
 */
export const clearImageCache = async (): Promise<void> => {
  try {
    const dirInfo = await FileSystem.getInfoAsync(IMAGE_CACHE_DIR);
    if (dirInfo.exists) {
      await FileSystem.deleteAsync(IMAGE_CACHE_DIR, { idempotent: true });
    }
    memoryCache.clear();
    await AsyncStorage.removeItem(IMAGE_CACHE_STORAGE_KEY);
  } catch (error) {
    console.error("Failed to clear image cache:", error);
  }
};

/**
 * Get cache size in bytes
 */
export const getImageCacheSize = async (): Promise<number> => {
  try {
    const dirInfo = await FileSystem.getInfoAsync(IMAGE_CACHE_DIR);
    if (!dirInfo.exists) return 0;

    const files = await FileSystem.readDirectoryAsync(IMAGE_CACHE_DIR);
    let totalSize = 0;

    for (const file of files) {
      const fileInfo = await FileSystem.getInfoAsync(`${IMAGE_CACHE_DIR}${file}`);
      if (fileInfo.exists && "size" in fileInfo) {
        totalSize += fileInfo.size;
      }
    }

    return totalSize;
  } catch (error) {
    console.error("Failed to get cache size:", error);
    return 0;
  }
};

/**
 * Get number of pending items in the queue
 */
export const getQueueLength = (): number => {
  return imageQueue.length;
};

export default {
  generateFoodImage,
  generateRecipeImage,
  getCachedImage,
  getCachedRecipeImage,
  findAnyCachedImage,
  clearImageCache,
  getImageCacheSize,
  getQueueLength,
  normalizeFoodName,
};
