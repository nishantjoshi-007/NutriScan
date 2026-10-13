// Node stub for the slice of expo-image-manipulator that src/services/photoPipeline.ts uses
// (SDK 57 object API). Node has no image decoder, so nothing is resized or re-encoded: the size reads
// as unknown (0 × 0, so the pipeline skips the resize) and saveAsync copies the file to a temporary
// path, as the native module writes a new file in the cache directory. Eval photos are resized
// beforehand (eval/README.md), so the model sees about the same pixels as from the app.
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const SaveFormat = { JPEG: "jpeg", PNG: "png", WEBP: "webp" };

let dir = null;
let counter = 0;
function scratch() {
  if (!dir) {
    dir = mkdtempSync(join(tmpdir(), "nutriscan-eval-img-"));
    process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  }
  return dir;
}

const toPath = (uri) => (uri.startsWith("file:") ? fileURLToPath(uri) : uri);

class ImageRef {
  constructor(path) {
    this.path = path;
    this.width = 0;
    this.height = 0;
  }
  async saveAsync() {
    const out = join(scratch(), `${++counter}.jpg`);
    copyFileSync(this.path, out);
    return { uri: pathToFileURL(out).href, width: this.width, height: this.height };
  }
}

export const ImageManipulator = {
  manipulate(source) {
    const path = typeof source === "string" ? toPath(source) : source.path;
    const ctx = {
      resize: () => ctx,
      renderAsync: async () => new ImageRef(path),
    };
    return ctx;
  },
};
