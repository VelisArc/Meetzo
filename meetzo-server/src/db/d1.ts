import Database from "better-sqlite3";
import type { Database as SqliteDatabase, RunResult, Statement } from "better-sqlite3";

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

class PreparedStatement implements D1PreparedStatement {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly sql: string,
    private readonly params: unknown[] = [],
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new PreparedStatement(this.db, this.sql, values.map(normalizeValue));
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const statement = this.db.prepare(this.sql);
    const row = statement.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = unknown>(): Promise<D1Result<T>> {
    const startedAt = Date.now();
    const statement = this.db.prepare(this.sql);
    const results = statement.all(...this.params) as T[];
    return {
      results,
      success: true,
      meta: metaFor(this.db, startedAt),
    };
  }

  async run<T = unknown>(): Promise<D1Result<T>> {
    const startedAt = Date.now();
    const statement = this.db.prepare(this.sql);
    const info = statement.run(...this.params);
    return {
      success: true,
      meta: metaFor(this.db, startedAt, info),
    };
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
      return {
        results: statement.all(...this.params) as Record<string, any>[],
        success: true,
        meta: metaFor(this.db, startedAt),
      };
    }
    const info = statement.run(...this.params);
    return { success: true, meta: metaFor(this.db, startedAt, info) };
  }
}

export class D1DatabaseAdapter implements D1Database {
  readonly raw: SqliteDatabase;

  constructor(dbPath: string) {
    this.raw = new Database(dbPath);
    this.raw.pragma("journal_mode = WAL");
    this.raw.pragma("synchronous = NORMAL");
    this.raw.pragma("busy_timeout = 5000");
    this.raw.pragma("foreign_keys = ON");
  }

  prepare(query: string): D1PreparedStatement {
    return new PreparedStatement(this.raw, query);
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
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

export type { Statement };
