/**
 * Service-related interfaces and types
 */

/**
 * Weight estimation result from image analysis
 */
export interface WeightEstimate {
  weight: number; // in grams
  confidence: number; // 0-1
  detectedFood: string;
  reasoning: string;
  volume?: number; // in cm³ (optional)
}
