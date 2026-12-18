import { beforeEach, describe, expect, it } from 'vitest';
import { handleRequest } from '../src/handler.js';
import { jsonOf, makeEnv, makeRequest, truncate } from './helpers.js';

beforeEach(truncate);

describe('CORS', () => {
  it('answers OPTIONS preflight with the required allow headers', async () => {
    const res = await handleRequest(makeRequest('OPTIONS', '/api/v1/counts'), makeEnv());
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const allow = res.headers.get('access-control-allow-headers') ?? '';
    for (const h of ['X-LC-Id', 'X-LC-Key', 'X-Counter-Key', 'Content-Type']) {
      expect(allow).toContain(h);
    }
  });

  it('echoes a matching origin from ALLOWED_ORIGINS', async () => {
    const env = makeEnv({ ALLOWED_ORIGINS: 'https://a.example, https://b.example' });
    const res = await handleRequest(
      makeRequest('OPTIONS', '/api/v1/counts', { headers: { origin: 'https://b.example' } }),
      env,
    );
    expect(res.headers.get('access-control-allow-origin')).toBe('https://b.example');
  });

  it('sets CORS headers on normal responses too', async () => {
    const res = await handleRequest(makeRequest('GET', '/api/v1/counts?targets=/a/'), makeEnv());
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });
});

describe('COUNTER_KEY auth', () => {
  it('rejects the native API without X-Counter-Key', async () => {
    const env = makeEnv({ COUNTER_KEY: 'secret' });
    const res = await handleRequest(makeRequest('GET', '/api/v1/counts?targets=/a/'), env);
    expect(res.status).toBe(401);
    const body = await jsonOf<{ error: { code: string } }>(res);
    expect(body.error.code).toBe('unauthorized');
  });

  it('accepts the native API with the correct X-Counter-Key', async () => {
    const env = makeEnv({ COUNTER_KEY: 'secret' });
    const res = await handleRequest(
      makeRequest('GET', '/api/v1/counts?targets=/a/', { headers: { 'x-counter-key': 'secret' } }),
      env,
    );
    expect(res.status).toBe(200);
  });

  it('rejects the LeanCloud API without X-LC-Key', async () => {
    const env = makeEnv({ COUNTER_KEY: 'secret' });
    const where = encodeURIComponent(JSON.stringify({ target: '/a/' }));
    const res = await handleRequest(makeRequest('GET', `/1.1/classes/Counter?where=${where}`), env);
    expect(res.status).toBe(401);
  });

  it('accepts the LeanCloud API with the correct X-LC-Key', async () => {
    const env = makeEnv({ COUNTER_KEY: 'secret' });
    const where = encodeURIComponent(JSON.stringify({ target: '/a/' }));
    const res = await handleRequest(
      makeRequest('GET', `/1.1/classes/Counter?where=${where}`, { headers: { 'x-lc-key': 'secret' } }),
      env,
    );
    expect(res.status).toBe(200);
  });

  it('is open when COUNTER_KEY is unset', async () => {
    const res = await handleRequest(makeRequest('GET', '/api/v1/counts?targets=/a/'), makeEnv());
    expect(res.status).toBe(200);
  });
});
