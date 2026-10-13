/**
 * Prepares a camera or library photo for the model: downscale so the long edge is at most
 * `config.app.photoMaxEdge`, re-encode as JPEG at `config.app.photoCompress`, read it as base64, and
 * delete the temporary copy. The original photo is never modified (the screens keep showing it).
 *
 * Why: Gemini 3 bills a fixed 1,120 tokens per image at the default media resolution, so a 4 MB camera
 * JPEG costs no more tokens than a 300 KB one, but it is ten times the upload on a phone connection
 * (docs/research/ai-model.md §1, §12.5). Re-encoding also turns HEIC from an iPhone library into JPEG,
 * which is what the client declares as the mime type.
 *
 * expo-image-manipulator object API, SDK 57:
 * https://docs.expo.dev/versions/v57.0.0/sdk/imagemanipulator.md
 * (`ImageManipulator.manipulate(source)` → context; `resize({ width | height })` keeps the aspect ratio
 * when one side is null; `renderAsync()` → ImageRef with width/height; `saveAsync({ compress, format })`
 * writes a new file in the cache directory).
 *
 * Never logs the image or its base64.
 */
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { config } from "../config";
import { logger } from "../utils/logger";

export interface PreparedPhoto {
  base64: string;
  mimeType: "image/jpeg";
  width: number;
  height: number;
}

/**
 * The resize that brings the long edge down to `maxEdge`, or null when the image is already small
 * enough (never upscale). Exported for tests.
 */
export function resizeFor(
  width: number,
  height: number,
  maxEdge: number = config.app.photoMaxEdge
): { width: number; height: null } | { width: null; height: number } | null {
  if (!(width > 0 && height > 0) || Math.max(width, height) <= maxEdge) return null;
  return width >= height ? { width: maxEdge, height: null } : { width: null, height: maxEdge };
}

/** Downscale, re-encode and read a local photo as base64. Throws if the image cannot be read. */
export async function preparePhotoForModel(uri: string): Promise<PreparedPhoto> {
  // Decode once to learn the size; the context's own source stays untouched.
  const original = await ImageManipulator.manipulate(uri).renderAsync();
  const resize = resizeFor(original.width, original.height);
  const rendered = resize ? await ImageManipulator.manipulate(original).resize(resize).renderAsync() : original;
  const saved = await rendered.saveAsync({ compress: config.app.photoCompress, format: SaveFormat.JPEG });

  const file = new File(saved.uri);
  try {
    const base64 = await file.base64();
    return { base64, mimeType: "image/jpeg", width: saved.width, height: saved.height };
  } finally {
    try {
      file.delete();
    } catch (error) {
      logger.warn("Could not delete the temporary resized photo", error);
    }
  }
}
