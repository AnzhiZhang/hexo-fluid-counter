import { pgExecutor, type Executor } from '../src/executor.js';
import type { Env } from '../src/handler.js';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5433/hfc_test';

let ex: Executor | undefined;

export function getExecutor(): Executor {
  if (!ex) ex = pgExecutor(TEST_DATABASE_URL);
  return ex;
}

export async function truncate(): Promise<void> {
  await getExecutor().query('truncate table counters restart identity');
}

export function makeEnv(overrides: Partial<Env> = {}): Env {
  return { DATABASE_URL: TEST_DATABASE_URL, executor: getExecutor(), ...overrides };
}

export function makeRequest(
  method: string,
  path: string,
  opts: { body?: unknown; headers?: Record<string, string> } = {},
): Request {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  let body: string | undefined;
  if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers['content-type'] = 'application/json';
  }
  return new Request(`http://localhost${path}`, { method, headers, body });
}

/** Type-safe `Response.json()`: cast the `unknown` result to `T` so assertions can access fields. */
export async function jsonOf<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}
