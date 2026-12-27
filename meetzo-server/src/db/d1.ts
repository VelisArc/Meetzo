import DatabaseModule from "better-sqlite3";
import type { Database as SqliteDatabase, RunResult, Statement } from "better-sqlite3";
import type { D1PreparedStatement, D1Result, D1Database } from "../server/env.js";
import { geographicDistanceKm } from "../shared/geography.js";

// better-sqlite3 is CommonJS (`export =` a constructor). Node's ESM interop puts
// the constructor on the default export, while some bundlers wrap it in
// `{ default }`. Resolving both shapes here keeps the server bootable in ESM
// (tsx / `node dist/index.mjs`); a bare `require()` is not defined in that mode.
type SqliteConstructor = new (filename: string, options?: Record<string, unknown>) => SqliteDatabase;
const DatabaseCtor: SqliteConstructor =
  ((DatabaseModule as unknown as { default?: SqliteConstructor }).default ?? DatabaseModule) as unknown as SqliteConstructor;

type BindValue = unknown;

function normalizeValue(value: BindValue): unknown {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (typeof value === "bigint") {
    return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  }
  return value;
}

function metaFor(db: SqliteDatabase, startedAt: number, info?: RunResult): D1Result["meta"] {
  let sizeAfter = 0;
  try {
    const pageCount = db.pragma("page_count", { simple: true }) as number;
    const pageSize = db.pragma("page_size", { simple: true }) as number;
    sizeAfter = Number(pageCount) * Number(pageSize);
  } catch {
    /* pragma unavailable */
  }
  return {
    duration: Date.now() - startedAt,
    changes: info?.changes ?? 0,
    last_row_id: info ? Number(info.lastInsertRowid) : 0,
    rows_read: 0,
    rows_written: info?.changes ?? 0,
    size_after: sizeAfter,
  };
}

type Row = Record<string, any>;

/**
 * Build a fully-shaped `D1Result` (results/success/meta plus the `map`, `first`
 * and iterator members the interface requires). `map()` must return another
 * complete result — previously the returned object dropped `[Symbol.iterator]`,
 * which both broke the interface and forced callers to treat `.all()` output as
 * structurally incomplete.
 */
function makeD1Result<T>(results: T[], meta: D1Result["meta"]): D1Result<T> {
  const base: D1Result<T> = {
    results,
    success: true,
    meta,
    map<U>(fn: (item: T) => U): D1Result<U> {
      return makeD1Result<U>((results || []).map(fn), meta);
    },
    first(): T | null {
      return results.length ? results[0] : null;
    },
    [Symbol.iterator](): Iterator<T> {
      let index = 0;
      return {
        next(): IteratorResult<T> {
          if (index < results.length) {
            return { value: results[index++], done: false };
          }
          return { done: true, value: undefined as unknown as T };
        }
      };
    },
  };
  return base;
}

/** Iterate rows without materializing the whole array (kept for parity). */
function iterate<T>(items: T[]): Iterator<T> {
  let index = 0;
  return {
    next(): IteratorResult<T> {
      if (index < items.length) {
        return { value: items[index++], done: false };
      }
      return { done: true, value: undefined as unknown as T };
    }
  };
}

class PreparedStatement implements D1PreparedStatement {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly sql: string,
    private readonly params: unknown[] = [],
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new PreparedStatement(this.db, this.sql, values.map(normalizeValue));
  }

  async first<T = Row>(colName?: string): Promise<T | null> {
    const statement = this.db.prepare(this.sql);
    const row = statement.get(...this.params) as Row | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = Row>(...values: unknown[]): Promise<D1Result<T>> {
    const startedAt = Date.now();
    const statement = this.db.prepare(this.sql);
    const params = values.length ? values.map(normalizeValue) : this.params;
    const results = statement.all(...params) as T[];
    return makeD1Result(results, metaFor(this.db, startedAt));
  }

  async run<T = Row>(...values: unknown[]): Promise<D1Result<T>> {
    const startedAt = Date.now();
    const statement = this.db.prepare(this.sql);
    const params = values.length ? values.map(normalizeValue) : this.params;
    const info = statement.run(...params);
    const results: T[] = [];
    const result = makeD1Result<T>(results, metaFor(this.db, startedAt, info));
    return result;
  }

  /** Used by batch(), which must be synchronous inside a SQLite transaction. */
  runSync(): D1Result {
    const startedAt = Date.now();
    const statement = this.db.prepare(this.sql);
    // Real D1 `batch()` returns `results` for read statements. Running a SELECT
    // through `.run()` instead threw away the rows, so every caller that batched
    // counts (the admin dashboard) read `results[0]` as undefined and reported
    // zero for everything.
    if (statement.reader) {
      const results = statement.all(...this.params) as Row[];
      return makeD1Result(results, metaFor(this.db, startedAt));
    }
    const info = statement.run(...this.params);
    const results: unknown[] = [];
    return makeD1Result(results, metaFor(this.db, startedAt, info));
  }
}

export class D1DatabaseAdapter implements D1Database {
  readonly raw: SqliteDatabase;

  constructor(dbPath: string) {
    this.raw = new DatabaseCtor(dbPath);
    this.raw.function("geo_distance_km", { deterministic: true }, geographicDistanceKm);
    this.raw.pragma("journal_mode = WAL");
    this.raw.pragma("synchronous = NORMAL");
    this.raw.pragma("busy_timeout = 5000");
    this.raw.pragma("foreign_keys = ON");
  }

  prepare(query: string): D1PreparedStatement {
    return new PreparedStatement(this.raw, query);
  }

  async batch<T = Row>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const runAll = this.raw.transaction((items: PreparedStatement[]) => items.map((item) => item.runSync()));
    return runAll(statements as PreparedStatement[]) as D1Result<T>[];
  }

  async exec(query: string): Promise<{ count: number; duration: number }> {
    const startedAt = Date.now();
    this.raw.exec(query);
    return { count: 0, duration: Date.now() - startedAt };
  }

  close(): void {
    this.raw.close();
  }
}

export interface D1Handle {
  d1: D1DatabaseAdapter;
  close: () => void;
}

export function createD1Database(dbPath: string): D1Handle {
  const d1 = new D1DatabaseAdapter(dbPath);
  return { d1, close: () => d1.close() };
}

export { iterate as iterateRows };
export type { Statement };
