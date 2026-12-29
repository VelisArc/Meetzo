import { opendir, lstat } from "node:fs/promises";
import { join } from "node:path";

export interface MediaStorageMetrics {
  objects: number;
  bytes: number;
  complete: boolean;
  measuredAt: string;
}

/** Bounded, non-blocking scan; callers must not report a partial scan as exact. */
export async function scanMediaStorage(root: string, maxEntries = 100_000): Promise<MediaStorageMetrics> {
  const directories = [root];
  let objects = 0;
  let bytes = 0;
  let visits = 0;
  let complete = true;
  while (directories.length > 0 && visits < maxEntries) {
    const directory = directories.pop()!;
    try {
      for await (const entry of await opendir(directory)) {
        if (entry.name === ".meta") continue;
        if (visits >= maxEntries) { complete = false; break; }
        visits++;
        const child = join(directory, entry.name);
        if (entry.isDirectory()) {
          directories.push(child);
        } else if (entry.isFile()) {
          try {
            const stat = await lstat(child);
            if (stat.isFile()) { objects++; bytes += stat.size; }
          } catch { complete = false; }
        }
      }
    } catch { complete = false; }
  }
  if (directories.length > 0 || visits >= maxEntries) complete = false;
  return { objects, bytes, complete, measuredAt: new Date().toISOString() };
}

interface CachedScan {
  value?: MediaStorageMetrics;
  expires: number;
  inFlight?: Promise<MediaStorageMetrics>;
}
const scans = new Map<string, CachedScan>();
const CACHE_TTL = 60_000;

export function getMediaStorageMetrics(root: string): Promise<MediaStorageMetrics> {
  const entry: CachedScan = scans.get(root) ?? { expires: 0 };
  scans.set(root, entry);
  if (entry.value && entry.expires > Date.now()) return Promise.resolve(entry.value);
  if (entry.inFlight) return entry.inFlight;
  entry.inFlight = scanMediaStorage(root).then((stats) => {
    entry.value = stats;
    entry.expires = Date.now() + CACHE_TTL;
    return stats;
  }).finally(() => { entry.inFlight = undefined; });
  return entry.inFlight;
}
