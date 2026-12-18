import type { Executor } from './executor.js';
import { findByTargets, upsert } from './store.js';
import { json, nativeError } from './http.js';

const MAX_TARGETS = 50;
const MAX_TARGET_LEN = 2048;

export async function handleNative(req: Request, url: URL, ex: Executor, cors: Record<string, string>): Promise<Response> {
  const path = url.pathname;

  if (path === '/api/v1/counts') {
    if (req.method === 'GET') return getCounts(url, ex, cors);
    return nativeError(405, 'method_not_allowed', 'Method not allowed', cors);
  }

  if (path === '/api/v1/counts/increment') {
    if (req.method === 'POST') return increment(req, ex, cors);
    return nativeError(405, 'method_not_allowed', 'Method not allowed', cors);
  }

  return nativeError(404, 'not_found', 'Not found', cors);
}

function validateTargets(targets: string[]): string | null {
  if (targets.length > MAX_TARGETS) return `Too many targets (max ${MAX_TARGETS})`;
  for (const t of targets) {
    if (t.length > MAX_TARGET_LEN) return `Each target must be at most ${MAX_TARGET_LEN} characters`;
  }
  return null;
}

async function getCounts(url: URL, ex: Executor, cors: Record<string, string>): Promise<Response> {
  const raw = url.searchParams.get('targets') ?? '';
  const targets = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (targets.length === 0) return nativeError(400, 'bad_request', 'Missing "targets" query parameter', cors);
  const err = validateTargets(targets);
  if (err) return nativeError(400, 'bad_request', err, cors);

  const found = await findByTargets(ex, targets);
  const counts: Record<string, number> = {};
  for (const t of targets) counts[t] = found.get(t)?.count ?? 0;
  return json({ counts }, 200, cors);
}

async function increment(req: Request, ex: Executor, cors: Record<string, string>): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return nativeError(400, 'bad_request', 'Invalid JSON body', cors);
  }

  const obj = (body ?? {}) as { targets?: unknown; amount?: unknown };
  if (!Array.isArray(obj.targets) || obj.targets.length === 0) {
    return nativeError(400, 'bad_request', '"targets" must be a non-empty array', cors);
  }
  if (!obj.targets.every((t) => typeof t === 'string' && t.length > 0)) {
    return nativeError(400, 'bad_request', 'Every target must be a non-empty string', cors);
  }
  const targets = [...new Set(obj.targets as string[])];
  const err = validateTargets(targets);
  if (err) return nativeError(400, 'bad_request', err, cors);

  let amount = 1;
  if (obj.amount !== undefined) {
    if (typeof obj.amount !== 'number' || !Number.isInteger(obj.amount)) {
      return nativeError(400, 'bad_request', '"amount" must be an integer', cors);
    }
    amount = obj.amount;
  }

  const counts: Record<string, number> = {};
  await Promise.all(
    targets.map(async (t) => {
      counts[t] = (await upsert(ex, t, amount)).count;
    }),
  );
  return json({ counts }, 200, cors);
}
