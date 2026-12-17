import { handleRequest, type Env } from '../src/handler';

/**
 * Vercel catch-all function. Serves both API surfaces from one handler:
 * - `/api/v1/*` reaches this function directly and dispatches on its own pathname.
 * - `/1.1/*` is rewritten to `/api/1.1/*` by `vercel.json` and normalized back by `handleRequest`.
 */
export const config = {
  runtime: 'nodejs',
};

export default function handler(req: Request): Promise<Response> {
  const env: Env = {
    DATABASE_URL: process.env.DATABASE_URL ?? '',
    COUNTER_KEY: process.env.COUNTER_KEY,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  };
  return handleRequest(req, env);
}
