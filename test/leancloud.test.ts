import { beforeEach, describe, expect, it } from 'vitest';
import { handleRequest } from '../src/handler.js';
import { findByTarget, upsert } from '../src/store.js';
import { getExecutor, jsonOf, makeEnv, makeRequest, truncate } from './helpers.js';

beforeEach(truncate);

const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

interface LcResult {
  objectId: string;
  target: string;
  time: number;
  createdAt: string;
  updatedAt: string;
}

interface LcQuery {
  results: LcResult[];
}

interface LcCreate {
  objectId: string;
  createdAt: string;
}

interface LcUpdate {
  updatedAt: string;
}

interface LcBatchItem {
  success?: { updatedAt: string };
  error?: { code: number; error: string };
}

describe('LeanCloud /1.1', () => {
  it('GET where returns the counter with translated fields', async () => {
    const ex = getExecutor();
    const c = await upsert(ex, '/post/1/', 3);
    const where = encodeURIComponent(JSON.stringify({ target: '/post/1/' }));
    const res = await handleRequest(makeRequest('GET', `/1.1/classes/Counter?where=${where}`), makeEnv());
    expect(res.status).toBe(200);
    const body = await jsonOf<LcQuery>(res);
    expect(body.results).toHaveLength(1);
    expect(body.results[0].objectId).toBe(c.id);
    expect(body.results[0].target).toBe('/post/1/');
    expect(body.results[0].time).toBe(3);
    expect(body.results[0].createdAt).toMatch(ISO_MS);
    expect(body.results[0].updatedAt).toMatch(ISO_MS);
  });

  it('GET returns empty results when the target is missing', async () => {
    const where = encodeURIComponent(JSON.stringify({ target: '/none/' }));
    const res = await handleRequest(makeRequest('GET', `/1.1/classes/Counter?where=${where}`), makeEnv());
    expect(await res.json()).toEqual({ results: [] });
  });

  it('does not support $in and returns empty results', async () => {
    const where = encodeURIComponent(JSON.stringify({ target: { $in: ['/a/', '/b/'] } }));
    const res = await handleRequest(makeRequest('GET', `/1.1/classes/Counter?where=${where}`), makeEnv());
    expect(await res.json()).toEqual({ results: [] });
  });

  it('POST create returns a non-empty string objectId and a createdAt timestamp', async () => {
    const res = await handleRequest(
      makeRequest('POST', '/1.1/classes/Counter', { body: { target: '/new/', time: 0 } }),
      makeEnv(),
    );
    expect(res.status).toBe(201);
    const body = await jsonOf<LcCreate>(res);
    expect(typeof body.objectId).toBe('string');
    expect(body.objectId.length).toBeGreaterThan(0);
    expect(body.createdAt).toMatch(ISO_MS);
  });

  it('POST create is idempotent per target', async () => {
    const env = makeEnv();
    const first = await jsonOf<LcCreate>(
      await handleRequest(makeRequest('POST', '/1.1/classes/Counter', { body: { target: '/dup/', time: 0 } }), env),
    );
    const second = await jsonOf<LcCreate>(
      await handleRequest(makeRequest('POST', '/1.1/classes/Counter', { body: { target: '/dup/', time: 0 } }), env),
    );
    expect(second.objectId).toBe(first.objectId);
    expect((await findByTarget(getExecutor(), '/dup/'))?.count).toBe(0);
  });

  it('PUT increments by objectId and returns updatedAt', async () => {
    const ex = getExecutor();
    const c = await upsert(ex, '/inc/', 10);
    const res = await handleRequest(
      makeRequest('PUT', `/1.1/classes/Counter/${c.id}`, { body: { time: { __op: 'Increment', amount: 5 } } }),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<LcUpdate>(res);
    expect(body.updatedAt).toMatch(ISO_MS);
    expect((await findByTarget(ex, '/inc/'))?.count).toBe(15);
  });

  it('PUT on an unknown id returns a LeanCloud error', async () => {
    const res = await handleRequest(
      makeRequest('PUT', '/1.1/classes/Counter/999999', { body: { time: { __op: 'Increment', amount: 1 } } }),
      makeEnv(),
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: 101, error: 'Object not found.' });
  });

  it('batch returns per-item success and error entries', async () => {
    const ex = getExecutor();
    const c = await upsert(ex, '/batch/', 2);
    const res = await handleRequest(
      makeRequest('POST', '/1.1/batch', {
        body: {
          requests: [
            { method: 'PUT', path: `/1.1/classes/Counter/${c.id}`, body: { time: { __op: 'Increment', amount: 1 } } },
            { method: 'PUT', path: '/1.1/classes/Counter/999999', body: { time: { __op: 'Increment', amount: 1 } } },
          ],
        },
      }),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<LcBatchItem[]>(res);
    expect(body).toHaveLength(2);
    expect(body[0].success!.updatedAt).toMatch(ISO_MS);
    expect(body[1]).toEqual({ error: { code: 101, error: 'Object not found.' } });
    expect((await findByTarget(ex, '/batch/'))?.count).toBe(3);
  });
});
