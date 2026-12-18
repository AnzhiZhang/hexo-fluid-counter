import type { Executor } from './executor.js';
import type { Counter } from './store.js';
import { findByTarget, incrementById, upsert } from './store.js';
import { json, leancloudError } from './http.js';

function toLeancloud(c: Counter) {
  return {
    objectId: c.id,
    target: c.target,
    time: c.count,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  };
}

type ParseResult = { ok: true; amount: number } | { ok: false; code: number; error: string };

function parseIncrement(body: unknown): ParseResult {
  const op = ((body ?? {}) as { time?: { __op?: unknown; amount?: unknown } }).time ?? {};
  if (op.__op !== 'Increment') return { ok: false, code: 107, error: 'Unsupported operation.' };
  let amount = 1;
  if (op.amount !== undefined) {
    if (typeof op.amount !== 'number' || !Number.isInteger(op.amount)) {
      return { ok: false, code: 107, error: 'Invalid increment amount.' };
    }
    amount = op.amount;
  }
  return { ok: true, amount };
}

export async function handleLeancloud(req: Request, url: URL, ex: Executor, cors: Record<string, string>): Promise<Response> {
  const path = url.pathname;

  if (path === '/1.1/classes/Counter') {
    if (req.method === 'GET') return query(url, ex, cors);
    if (req.method === 'POST') return create(req, ex, cors);
    return leancloudError(405, 405, 'Method not allowed.', cors);
  }

  if (path === '/1.1/batch') {
    if (req.method === 'POST') return batch(req, ex, cors);
    return leancloudError(405, 405, 'Method not allowed.', cors);
  }

  const m = path.match(/^\/1\.1\/classes\/Counter\/([^/]+)$/);
  if (m && m[1]) {
    if (req.method === 'PUT') return increment(m[1], req, ex, cors);
    return leancloudError(405, 405, 'Method not allowed.', cors);
  }

  return leancloudError(404, 101, 'Object not found.', cors);
}

async function query(url: URL, ex: Executor, cors: Record<string, string>): Promise<Response> {
  const raw = url.searchParams.get('where');
  let target: string | null = null;
  if (raw) {
    try {
      const where = JSON.parse(raw) as { target?: unknown };
      if (where && typeof where === 'object' && !Array.isArray(where) && typeof where.target === 'string') {
        target = where.target;
      }
    } catch {
      /* malformed where -> treat as no match */
    }
  }
  if (target === null) return json({ results: [] }, 200, cors);
  const c = await findByTarget(ex, target);
  return json({ results: c ? [toLeancloud(c)] : [] }, 200, cors);
}

async function create(req: Request, ex: Executor, cors: Record<string, string>): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return leancloudError(400, 107, 'Invalid JSON.', cors);
  }
  const obj = (body ?? {}) as { target?: unknown; time?: unknown };
  if (typeof obj.target !== 'string' || obj.target.length === 0) {
    return leancloudError(400, 107, 'Missing or invalid "target".', cors);
  }
  const time = typeof obj.time === 'number' && Number.isFinite(obj.time) ? obj.time : 0;
  const c = await upsert(ex, obj.target, time);
  return json({ objectId: c.id, createdAt: c.created_at }, 201, cors);
}

async function increment(id: string, req: Request, ex: Executor, cors: Record<string, string>): Promise<Response> {
  if (!/^\d+$/.test(id)) return leancloudError(404, 101, 'Object not found.', cors);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return leancloudError(400, 107, 'Invalid JSON.', cors);
  }
  const parsed = parseIncrement(body);
  if (!parsed.ok) return leancloudError(400, parsed.code, parsed.error, cors);
  const c = await incrementById(ex, id, parsed.amount);
  if (!c) return leancloudError(404, 101, 'Object not found.', cors);
  return json({ updatedAt: c.updated_at }, 200, cors);
}

async function batch(req: Request, ex: Executor, cors: Record<string, string>): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return leancloudError(400, 107, 'Invalid JSON.', cors);
  }
  const obj = (body ?? {}) as { requests?: unknown };
  if (!Array.isArray(obj.requests)) {
    return leancloudError(400, 107, 'Missing "requests" array.', cors);
  }

  const results = await Promise.all(
    (obj.requests as unknown[]).map(async (raw) => {
      const item = (raw ?? {}) as { method?: unknown; path?: unknown; body?: unknown };
      const pathMatch =
        item.method === 'PUT' && typeof item.path === 'string'
          ? item.path.match(/^\/1\.1\/classes\/Counter\/([^/]+)$/)
          : null;
      if (!pathMatch || !pathMatch[1]) {
        return { error: { code: 107, error: 'Unsupported batch request.' } };
      }
      const id = pathMatch[1];
      if (!/^\d+$/.test(id)) return { error: { code: 101, error: 'Object not found.' } };
      const parsed = parseIncrement(item.body);
      if (!parsed.ok) return { error: { code: parsed.code, error: parsed.error } };
      const c = await incrementById(ex, id, parsed.amount);
      if (!c) return { error: { code: 101, error: 'Object not found.' } };
      return { success: { updatedAt: c.updated_at } };
    }),
  );

  return json(results, 200, cors);
}
