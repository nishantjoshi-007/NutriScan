// Node stub for the slice of expo-file-system that geminiService uses: `new File(uri).base64()`.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export class File {
  constructor(uri) {
    this.uri = uri;
  }
  async base64() {
    const path = this.uri.startsWith("file:") ? fileURLToPath(this.uri) : this.uri;
    return readFileSync(path).toString("base64");
  }
}
