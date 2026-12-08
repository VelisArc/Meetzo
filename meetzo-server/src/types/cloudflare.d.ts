// Minimal Cloudflare binding types used by the ported API worker.
// The VM provides its own implementations backed by SQLite and the filesystem.

interface D1Result<T = unknown> {
  results?: T[];
  success: boolean;
  meta: {
    duration?: number;
    changes?: number;
    last_row_id?: number;
    rows_read?: number;
    rows_written?: number;
    size_after?: number;
  };
  /** Convenience helpers provided by the local better-sqlite3 adapter. */
  map?<U>(fn: (item: T) => U): D1Result<U>;
  first?(): T | null;
  [Symbol.iterator]?(): Iterator<T>;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  // `all`/`run` accept optional bind values so both the legacy
  // `.bind(...).run()` style and the generated `.run(...values)` style compile
  // and execute identically against the better-sqlite3 adapter.
  all<T = unknown>(...values: unknown[]): Promise<D1Result<T>>;
  run<T = unknown>(...values: unknown[]): Promise<D1Result<T>>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

interface R2Bucket {
  put(key: string, value: unknown, options?: unknown): Promise<unknown>;
  get(key: string, options?: unknown): Promise<any>;
  head(key: string): Promise<any>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: unknown): Promise<{ objects: any[]; truncated: boolean; cursor?: string }>;
}
