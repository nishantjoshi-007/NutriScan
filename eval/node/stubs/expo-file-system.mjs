// Node stub for the slice of expo-file-system the services use: `new File(uri).base64()` reads the
// file, `delete()` removes it (photoPipeline deletes its temporary resized copy).
import { readFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";

export class File {
  constructor(uri) {
    this.uri = uri;
  }
  get path() {
    return this.uri.startsWith("file:") ? fileURLToPath(this.uri) : this.uri;
  }
  async base64() {
    return readFileSync(this.path).toString("base64");
  }
  delete() {
    unlinkSync(this.path);
  }
}
