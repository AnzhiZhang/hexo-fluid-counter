import { handleRequest } from '../../../../src/handler.js';

export const config = {
  runtime: 'nodejs',
};

export default function handler(req: Request): Promise<Response> {
  return handleRequest(req, {
    DATABASE_URL: process.env.DATABASE_URL ?? '',
    COUNTER_KEY: process.env.COUNTER_KEY,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  });
}
