import { Pool as NeonPool } from '@neondatabase/serverless';
import { Pool as PgPool } from 'pg';

export type Row = Record<string, unknown>;

export interface Executor {
  query(sql: string, params?: unknown[]): Promise<Row[]>;
  end?(): Promise<void>;
}

/** Neon HTTP driver — used at runtime on Vercel (no persistent TCP connection). */
export function neonExecutor(url: string): Executor {
  const pool = new NeonPool({ connectionString: url });
  return {
    async query(sql: string, params: unknown[] = []) {
      const result = await pool.query(sql, params);
      return result.rows as Row[];
    },
    async end() {
      await pool.end();
    },
  };
}

/** `pg` driver — used locally, by the CLI, and in tests. */
export function pgExecutor(url: string): Executor {
  const pool = new PgPool({ connectionString: url });
  return {
    async query(sql: string, params: unknown[] = []) {
      const result = await pool.query(sql, params);
      return result.rows as Row[];
    },
    async end() {
      await pool.end();
    },
  };
}
