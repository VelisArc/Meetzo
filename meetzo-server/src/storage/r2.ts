import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { Readable } from "node:stream";
import type { R2BucketAdapter } from "../server/env.js";
import { isCanonicalStorageKey } from "../shared/storageKeys.js";

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".json": "application/json",
  ".txt": "text/plain",
};

interface StoredMeta {
  contentType?: string;
  customMetadata?: Record<string, string>;
  uploadedAt?: string;
}

interface R2ListOptions {
  prefix?: string;
  limit?: number;
  cursor?: string;
  delimiter?: string;
}

function safeKey(key: string): string {
  if (!isCanonicalStorageKey(key) || path.isAbsolute(key)) {
    throw new Error("invalid R2 key");
  }
  return key;
}

function singleByteRange(header: string, size: number, maxRangeBytes?: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) return null;
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return null;
  if (first === null) return last && last > 0 ? { start: Math.max(0, size - last), end: size - 1 } : null;
  const openEndedCap = last === null && maxRangeBytes && maxRangeBytes > 0 ? first + maxRangeBytes - 1 : size - 1;
  const end = Math.min(last ?? openEndedCap, size - 1);
  return first <= end ? { start: first, end } : null;
}

function mimeForKey(key: string): string {
  return MIME_BY_EXT[path.extname(key).toLowerCase()] || "application/octet-stream";
}

async function toBuffer(value: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (typeof value === "string") return Buffer.from(value);
  if (value instanceof Blob) return Buffer.from(await value.arrayBuffer());
  if (value && typeof (value as ReadableStream).getReader === "function") {
    return Buffer.from(await new Response(value as ReadableStream).arrayBuffer());
  }
  if (value && typeof (value as { pipe?: unknown }).pipe === "function") {
    const chunks: Buffer[] = [];
    for await (const chunk of value as AsyncIterable<Buffer | string>) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
  throw new Error("unsupported R2 body");
}

export class R2BucketAdapterImpl implements R2BucketAdapter {
  private readonly root: string;
  private readonly metaRoot: string;

  constructor(rootDir: string) {
    this.root = path.resolve(rootDir);
    this.metaRoot = path.join(this.root, ".meta");
    fs.mkdirSync(this.root, { recursive: true });
    fs.mkdirSync(this.metaRoot, { recursive: true });
  }

  private filePath(key: string): string {
    const normalized = safeKey(key);
    const resolved = path.resolve(this.root, normalized);
    if (resolved !== this.root && !resolved.startsWith(this.root + path.sep)) {
      throw new Error("R2 key escapes bucket root");
    }
    return resolved;
  }

  /** Reject filesystem aliases, including case variants on Windows and links.
   * Metadata is keyed by the exact object key, so aliases must never be read. */
  private async hasCanonicalPhysicalPath(key: string): Promise<boolean> {
    const expected = path.join(await fsp.realpath(this.root), ...key.split("/"));
    try { return (await fsp.realpath(this.filePath(key))) === expected; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }

  private metaPath(key: string): string {
    const digest = crypto.createHash("sha256").update(key).digest("hex");
    return path.join(this.metaRoot, `${digest}.json`);
  }

  private async readMeta(key: string): Promise<StoredMeta> {
    try {
      return JSON.parse(await fsp.readFile(this.metaPath(key), "utf8")) as StoredMeta;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return {};
    }
  }

  private async writeMeta(key: string, meta: StoredMeta): Promise<void> {
    await fsp.mkdir(this.metaRoot, { recursive: true });
    const dest = this.metaPath(key);
    const tmp = `${dest}.${crypto.randomUUID()}.tmp`;
    try {
      await fsp.writeFile(tmp, JSON.stringify(meta), { encoding: "utf8", mode: 0o600 });
      await fsp.rename(tmp, dest);
    } finally {
      await fsp.unlink(tmp).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
  }

  private async etag(file: string, stat: fs.Stats): Promise<string> {
    // Content hashes are only needed for object identity in this adapter.
    // size+mtime avoids reading large media twice on every list().
    return crypto.createHash("sha1").update(`${stat.size}:${stat.mtimeMs}`).digest("hex");
  }

  private async objectMeta(key: string, stat: fs.Stats): Promise<Record<string, unknown>> {
    const meta = await this.readMeta(key);
    const etag = await this.etag(this.filePath(key), stat);
    return {
      key,
      size: stat.size,
      etag,
      httpEtag: `"${etag}"`,
      uploaded: new Date(stat.birthtimeMs || stat.mtimeMs),
      httpMetadata: {
        contentType: meta.contentType || mimeForKey(key),
      },
      customMetadata: meta.customMetadata || {},
    };
  }

  async put(key: string, value: unknown, options?: unknown): Promise<unknown> {
    const normalized = safeKey(key);
    const file = this.filePath(normalized);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const parentKey = normalized.split("/").slice(0, -1).join("/");
    if (parentKey && !(await this.hasCanonicalPhysicalPath(parentKey))) throw new Error("Noncanonical R2 directory");
    try {
      await fsp.lstat(file);
      if (!(await this.hasCanonicalPhysicalPath(normalized))) throw new Error("Noncanonical R2 object");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const buffer = await toBuffer(value);
    const tmp = `${file}.${crypto.randomUUID()}.tmp`;

    const opts = (options || {}) as {
      httpMetadata?: { contentType?: string };
      customMetadata?: Record<string, string>;
    };
    try {
      await fsp.writeFile(tmp, buffer, { mode: 0o600 });
      // Publish access metadata before the object so a failed metadata write
      // cannot expose a private upload through the public media route.
      await this.writeMeta(normalized, {
        contentType: opts.httpMetadata?.contentType || mimeForKey(normalized),
        customMetadata: opts.customMetadata,
        uploadedAt: new Date().toISOString(),
      });
      await fsp.rename(tmp, file);
    } finally {
      await fsp.unlink(tmp).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    const stat = await fsp.stat(file);
    return this.objectMeta(normalized, stat);
  }

  async get(key: string, options?: { range?: string; maxRangeBytes?: number; headOnly?: boolean }): Promise<any | null> {
    const normalized = safeKey(key);
    const file = this.filePath(normalized);
    let stat: fs.Stats;
    try {
      if (!(await this.hasCanonicalPhysicalPath(normalized))) return null;
      stat = await fsp.stat(file);
      if (!stat.isFile()) return null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return null;
    }
    const meta = await this.objectMeta(normalized, stat);
    const contentType = String((meta.httpMetadata as { contentType?: string })?.contentType || mimeForKey(normalized));
    const range = options?.range ? singleByteRange(options.range, stat.size, options.maxRangeBytes) : undefined;
    if (range === null) return { ...meta, body: null, rangeNotSatisfiable: true };
    if (options?.headOnly) return { ...meta, range, body: null };
    return {
      ...meta,
      range,
      body: Readable.toWeb(fs.createReadStream(file, range)),
      arrayBuffer: async () => {
        const buf = await fsp.readFile(file);
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      },
      text: async () => fsp.readFile(file, "utf8"),
      json: async () => JSON.parse(await fsp.readFile(file, "utf8")),
      blob: async () => new Blob([await fsp.readFile(file)], { type: contentType }),
    };
  }

  async head(key: string): Promise<any | null> {
    const normalized = safeKey(key);
    try {
      if (!(await this.hasCanonicalPhysicalPath(normalized))) return null;
      const stat = await fsp.stat(this.filePath(normalized));
      if (!stat.isFile()) return null;
      return this.objectMeta(normalized, stat);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return null;
    }
  }

  async delete(keys: string | string[]): Promise<void> {
    const list = Array.isArray(keys) ? keys : [keys];
    const unlinkIfPresent = async (file: string) => {
      try { await fsp.unlink(file); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    };
    await Promise.all(
      list.map(async (key) => {
        const normalized = safeKey(key);
        if (await this.hasCanonicalPhysicalPath(normalized)) await unlinkIfPresent(this.filePath(normalized));
        await unlinkIfPresent(this.metaPath(normalized));
      }),
    );
  }

  async list(options?: unknown): Promise<{ objects: any[]; truncated: boolean; cursor?: string }> {
    const opts = (options || {}) as R2ListOptions;
    const prefix = (opts.prefix || "").replace(/^\/+/, "");
    const limit = Math.max(1, Math.min(Number(opts.limit) || 1000, 10_000));
    const cursor = opts.cursor || "";

    const keys: string[] = [];
    const walk = async (dir: string, rel: string): Promise<void> => {
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (rel === "" && entry.name === ".meta") continue;
        const childRel = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (!prefix || prefix.startsWith(childRel + "/") || childRel.startsWith(prefix)) {
            await walk(path.join(dir, entry.name), childRel);
          }
        } else if (entry.isFile()) {
          if (/\.[a-f0-9-]{36}\.tmp$/.test(entry.name)) continue;
          if (!prefix || childRel.startsWith(prefix)) keys.push(childRel);
        }
      }
    };
    await walk(this.root, "");
    keys.sort();

    const start = cursor ? keys.findIndex((key) => key > cursor) : 0;
    const from = start === -1 ? keys.length : start;
    const page = keys.slice(from, from + limit);
    const objects = await Promise.all(
      page.map(async (key) => {
        try {
          const stat = await fsp.stat(this.filePath(key));
          return this.objectMeta(key, stat);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          return null;
        }
      }),
    );
    const filtered = objects.filter(Boolean);
    const truncated = from + page.length < keys.length;
    return {
      objects: filtered,
      truncated,
      ...(truncated && page.length ? { cursor: page[page.length - 1] } : {}),
    };
  }
}

export function createR2Bucket(rootDir: string): R2BucketAdapter {
  return new R2BucketAdapterImpl(rootDir);
}
