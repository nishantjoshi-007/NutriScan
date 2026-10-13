/**
 * Minimal read-only ZIP reader for the data build (no dependency): central directory, stored and
 * deflate entries, no ZIP64, no encryption. Downloads are untrusted, so every size is checked and
 * inflation is capped.
 */
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localHeaderOffset: number;
}

export class ZipReader {
  readonly entries: Map<string, ZipEntry>;
  private readonly buf: Buffer;

  constructor(
    path: string,
    private readonly maxEntryBytes = 256 * 1024 * 1024
  ) {
    this.buf = readFileSync(path);
    this.entries = this.readCentralDirectory();
  }

  private readCentralDirectory(): Map<string, ZipEntry> {
    const buf = this.buf;
    const min = Math.max(0, buf.length - 22 - 0xffff);
    let eocd = -1;
    for (let i = buf.length - 22; i >= min; i--) {
      if (buf.readUInt32LE(i) === EOCD_SIG) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error("zip: end of central directory not found");
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    const out = new Map<string, ZipEntry>();
    for (let n = 0; n < count; n++) {
      if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN_SIG) throw new Error("zip: bad central directory");
      const method = buf.readUInt16LE(p + 10);
      const compressedSize = buf.readUInt32LE(p + 20);
      const size = buf.readUInt32LE(p + 24);
      const nameLen = buf.readUInt16LE(p + 28);
      const extraLen = buf.readUInt16LE(p + 30);
      const commentLen = buf.readUInt16LE(p + 32);
      const localHeaderOffset = buf.readUInt32LE(p + 42);
      const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
      if (compressedSize === 0xffffffff || size === 0xffffffff) throw new Error("zip: ZIP64 not supported");
      out.set(name, { name, method, compressedSize, size, localHeaderOffset });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  read(name: string): Buffer {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`zip: no entry ${name}`);
    if (entry.size > this.maxEntryBytes) throw new Error(`zip: ${name} is ${entry.size} bytes, over the cap`);
    const buf = this.buf;
    const p = entry.localHeaderOffset;
    if (p + 30 > buf.length || buf.readUInt32LE(p) !== LOC_SIG) throw new Error(`zip: bad local header for ${name}`);
    const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
    const data = buf.subarray(start, start + entry.compressedSize);
    if (data.length !== entry.compressedSize) throw new Error(`zip: truncated ${name}`);
    if (entry.method === 0) return Buffer.from(data);
    if (entry.method === 8) return inflateRawSync(data, { maxOutputLength: this.maxEntryBytes });
    throw new Error(`zip: compression method ${entry.method} not supported (${name})`);
  }

  readText(name: string): string {
    return this.read(name).toString("utf8");
  }
}
