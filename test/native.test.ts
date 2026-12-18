import { beforeEach, describe, expect, it } from 'vitest';
import { handleRequest } from '../src/handler.js';
import { upsert } from '../src/store.js';
import { getExecutor, jsonOf, makeEnv, makeRequest, truncate } from './helpers.js';

beforeEach(truncate);

describe('GET /api/v1/counts', () => {
  it('returns existing counts and 0 for missing targets', async () => {
    const ex = getExecutor();
    await upsert(ex, '/a/', 5);
    await upsert(ex, '/b/', 7);
    const res = await handleRequest(makeRequest('GET', '/api/v1/counts?targets=/a/,/b/,/c/'), makeEnv());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ counts: { '/a/': 5, '/b/': 7, '/c/': 0 } });
  });

  it('rejects more than 50 targets', async () => {
    const targets = Array.from({ length: 51 }, (_, i) => `/t${i}/`).join(',');
    const res = await handleRequest(makeRequest('GET', `/api/v1/counts?targets=${targets}`), makeEnv());
    expect(res.status).toBe(400);
    const body = await jsonOf<{ error: { code: string } }>(res);
    expect(body.error.code).toBe('bad_request');
  });

  it('rejects a target longer than 2048 chars', async () => {
    const long = 'x'.repeat(2049);
    const res = await handleRequest(makeRequest('GET', `/api/v1/counts?targets=${long}`), makeEnv());
    expect(res.status).toBe(400);
  });

  it('rejects a missing targets parameter', async () => {
    const res = await handleRequest(makeRequest('GET', '/api/v1/counts'), makeEnv());
    expect(res.status).toBe(400);
  });
});

describe('POST /api/v1/counts/increment', () => {
  it('increments by default 1 and returns post-increment values', async () => {
    const res = await handleRequest(
      makeRequest('POST', '/api/v1/counts/increment', { body: { targets: ['/a/', '/b/'] } }),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ counts: { '/a/': 1, '/b/': 1 } });
  });

  it('supports a negative amount', async () => {
    const ex = getExecutor();
    await upsert(ex, '/a/', 10);
    const res = await handleRequest(
      makeRequest('POST', '/api/v1/counts/increment', { body: { targets: ['/a/'], amount: -3 } }),
      makeEnv(),
    );
    expect(await res.json()).toEqual({ counts: { '/a/': 7 } });
  });

  it('dedupes duplicate targets in a single request', async () => {
    const res = await handleRequest(
      makeRequest('POST', '/api/v1/counts/increment', { body: { targets: ['/a/', '/a/', '/a/'] } }),
      makeEnv(),
    );
    expect(await res.json()).toEqual({ counts: { '/a/': 1 } });
  });

  it('rejects a non-integer amount', async () => {
    const res = await handleRequest(
      makeRequest('POST', '/api/v1/counts/increment', { body: { targets: ['/a/'], amount: 1.5 } }),
      makeEnv(),
    );
    expect(res.status).toBe(400);
  });

  it('rejects empty targets', async () => {
    const res = await handleRequest(
      makeRequest('POST', '/api/v1/counts/increment', { body: { targets: [] } }),
      makeEnv(),
    );
    expect(res.status).toBe(400);
  });

  it('returns 405 for GET on the increment endpoint', async () => {
    const res = await handleRequest(makeRequest('GET', '/api/v1/counts/increment'), makeEnv());
    expect(res.status).toBe(405);
  });

  it('returns 404 for an unknown path', async () => {
    const res = await handleRequest(makeRequest('GET', '/api/v1/nope'), makeEnv());
    expect(res.status).toBe(404);
  });
});
