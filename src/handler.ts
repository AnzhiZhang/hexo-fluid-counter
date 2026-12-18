import { neonExecutor, type Executor } from './executor.js';
import { leancloudError, nativeError } from './http.js';
import { handleLeancloud } from './leancloud.js';
import { handleNative } from './native.js';

export interface Env {
  DATABASE_URL: string;
  COUNTER_KEY?: string;
  ALLOWED_ORIGINS?: string;
  executor?: Executor;
}

const ALLOW_HEADERS = 'X-LC-Id, X-LC-Key, X-Counter-Key, Content-Type';

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const headers: Record<string, string> = {
    'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
    'access-control-allow-headers': ALLOW_HEADERS,
    'access-control-max-age': '86400',
  };
  const allowed = (env.ALLOWED_ORIGINS ?? '*').trim();
  const origin = req.headers.get('origin');
  if (allowed === '*') {
    headers['access-control-allow-origin'] = '*';
  } else if (origin && allowed.split(',').map((s) => s.trim()).includes(origin)) {
    headers['access-control-allow-origin'] = origin;
    headers['vary'] = 'Origin';
  }
  return headers;
}

function createExecutor(env: Env): Executor {
  return env.executor ?? neonExecutor(env.DATABASE_URL);
}

function authorized(env: Env, provided: string | null): boolean {
  const key = (env.COUNTER_KEY ?? '').trim();
  return key === '' || provided === key;
}

export async function handleRequest(req: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(req, env);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  try {
    const ex = createExecutor(env);
    const url = new URL(req.url);
    // On Vercel, /1.1/* is rewritten to /api/1.1/* so the api/1.1/* functions receive it.
    // Normalize back so dispatch and the LeanCloud handler see the canonical /1.1/ path.
    if (url.pathname.startsWith('/api/1.1/')) {
      url.pathname = url.pathname.slice('/api'.length);
    }
    const path = url.pathname;

    if (path.startsWith('/api/v1/')) {
      if (!authorized(env, req.headers.get('x-counter-key'))) {
        return nativeError(401, 'unauthorized', 'Missing or invalid X-Counter-Key', cors);
      }
      return await handleNative(req, url, ex, cors);
    }

    if (path.startsWith('/1.1/')) {
      if (!authorized(env, req.headers.get('x-lc-key'))) {
        return leancloudError(401, 401, 'Unauthorized.', cors);
      }
      return await handleLeancloud(req, url, ex, cors);
    }

    return nativeError(404, 'not_found', 'Not found', cors);
  } catch (err) {
    console.error('hexo-fluid-counter:', err);
    return nativeError(500, 'internal', 'Internal server error', cors);
  }
}
