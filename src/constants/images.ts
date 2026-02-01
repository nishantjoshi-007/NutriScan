// Centralized image constants for NutriScan app
// No placeholder URLs - all images are generated via Imagen 4.0 API

// No placeholder images - use null to indicate image needs to be generated
export const NO_IMAGE_PLACEHOLDER: string | null = null;

// Export empty arrays for backward compatibility (will be removed)
export const FOOD_THUMBNAILS: string[] = [];
export const RECIPE_HERO_IMAGES: string[] = [];
export const RECIPE_LIST_IMAGES: string[] = [];

// Helper function - returns null to trigger image generation
export const getRandomThumbnail = (_index?: number): string | null => {
  return null;
};

// Helper function - returns null to trigger image generation
export const getRecipeHeroImage = (_name: string): string | null => {
  return null;
};

// Helper function - returns null to trigger image generation
export const getRecipeListImage = (imageUrl?: string, _index?: number): string | null => {
  // Only return if it's a valid existing URL (like from camera)
  if (imageUrl && imageUrl.startsWith("file://")) {
    return imageUrl;
  }
  return null;
};

// Default placeholder - null means generate image
export const DEFAULT_FOOD_PLACEHOLDER: string | null = null;
export const DEFAULT_RECIPE_PLACEHOLDER: string | null = null;
