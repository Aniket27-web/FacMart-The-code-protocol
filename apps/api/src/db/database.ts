import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { Pool, type PoolClient } from 'pg';
import { applySchema } from './schema.ts';

export type SqlParam = string | number | null | boolean | Uint8Array;

export interface DbClient {
  readonly dialect: 'postgres' | 'sqlite';
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined>;
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
}

/** Converts SQLite-style '?' positional placeholders outside single-quoted string literals to PostgreSQL '$1, $2, ...'. */
export function toPgSql(sql: string): string {
  let out = '';
  let paramIndex = 0;
  let inSingleQuote = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i]!;
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingleQuote) {
      paramIndex += 1;
      out += `$${paramIndex}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizeSqliteParams(params: SqlParam[]): SQLInputValue[] {
  return params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

function createPgClientWrapper(queryable: Pool | PoolClient): DbClient {
  return {
    dialect: 'postgres',
    async all<T>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      const res = await queryable.query(toPgSql(sql), params);
      return res.rows as T[];
    },
    async get<T>(sql: string, params: SqlParam[] = []): Promise<T | undefined> {
      const res = await queryable.query(toPgSql(sql), params);
      return res.rows[0] as T | undefined;
    },
    async run(sql: string, params: SqlParam[] = []): Promise<{ changes: number }> {
      const res = await queryable.query(toPgSql(sql), params);
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql: string): Promise<void> {
      await queryable.query(sql);
    },
  };
}

export interface DatabaseOptions {
  databaseUrl?: string | null;
  databaseSsl?: boolean;
  databasePath?: string;
}

export class FacMartDatabase implements DbClient {
  readonly dialect: 'postgres' | 'sqlite';
  private sqlitePath: string | null = null;
  private sqliteDb: DatabaseSync | null = null;
  private pgPool: Pool | null = null;
  private sqliteTxChain: Promise<void> = Promise.resolve();
  private initialized = false;

  constructor(optsOrPath: string | DatabaseOptions) {
    const opts: DatabaseOptions =
      typeof optsOrPath === 'string' ? { databasePath: optsOrPath } : optsOrPath;

    if (opts.databaseUrl && /^postgres(ql)?:\/\//i.test(opts.databaseUrl)) {
      this.dialect = 'postgres';
      const useSsl = opts.databaseSsl || /[?&]sslmode=require/i.test(opts.databaseUrl);
      this.pgPool = new Pool({
        connectionString: opts.databaseUrl,
        ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
        max: process.env.VERCEL === '1' ? 5 : 15,
        idleTimeoutMillis: 30_000,
      });
    } else {
      this.dialect = 'sqlite';
      this.sqlitePath = opts.databasePath ?? ':memory:';
    }
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.dialect === 'sqlite' && !this.sqliteDb) {
      const dbPath = this.sqlitePath ?? ':memory:';
      if (dbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      }
      const { DatabaseSync: SqliteSync } = await import('node:sqlite');
      this.sqliteDb = new SqliteSync(dbPath);
      this.sqliteDb.exec('PRAGMA journal_mode = WAL;');
      this.sqliteDb.exec('PRAGMA foreign_keys = ON;');
      this.sqliteDb.exec('PRAGMA busy_timeout = 5000;');
    }
    await applySchema(this);
    this.initialized = true;
  }

  async all<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    if (this.pgPool) {
      const res = await this.pgPool.query(toPgSql(sql), params);
      return res.rows as T[];
    }
    return this.sqliteDb!.prepare(sql).all(...normalizeSqliteParams(params)) as unknown as T[];
  }

  async get<T = Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = []
  ): Promise<T | undefined> {
    if (this.pgPool) {
      const res = await this.pgPool.query(toPgSql(sql), params);
      return res.rows[0] as T | undefined;
    }
    return this.sqliteDb!.prepare(sql).get(...normalizeSqliteParams(params)) as unknown as
      | T
      | undefined;
  }

  async run(sql: string, params: SqlParam[] = []): Promise<{ changes: number }> {
    if (this.pgPool) {
      const res = await this.pgPool.query(toPgSql(sql), params);
      return { changes: res.rowCount ?? 0 };
    }
    const res = this.sqliteDb!.prepare(sql).run(...normalizeSqliteParams(params));
    return { changes: Number(res.changes ?? 0) };
  }

  async exec(sql: string): Promise<void> {
    if (this.pgPool) {
      await this.pgPool.query(sql);
      return;
    }
    this.sqliteDb!.exec(sql);
  }

  /**
   * Executes fn atomically inside a database transaction.
   * PostgreSQL uses a dedicated pooled client; SQLite serializes async transactions safely.
   */
  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    if (this.pgPool) {
      const client = await this.pgPool.connect();
      const txClient = createPgClientWrapper(client);
      try {
        await client.query('BEGIN');
        const result = await fn(txClient);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Ignore rollback failure
        }
        throw err;
      } finally {
        client.release();
      }
    }

    // Serialize SQLite transactions so concurrent async handlers never collide on BEGIN IMMEDIATE
    let release!: () => void;
    const prev = this.sqliteTxChain;
    this.sqliteTxChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;

    const db = this.sqliteDb!;
    try {
      db.exec('BEGIN IMMEDIATE;');
      const result = await fn(this);
      db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback failure
      }
      throw err;
    } finally {
      release();
    }
  }

  async close(): Promise<void> {
    if (this.pgPool) {
      await this.pgPool.end();
      this.pgPool = null;
    }
    if (this.sqliteDb) {
      this.sqliteDb.close();
      this.sqliteDb = null;
    }
  }
}
