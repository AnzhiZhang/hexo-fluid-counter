import { beforeEach, describe, expect, it } from 'vitest';
import { findByTarget, findByTargets, incrementById, upsert } from '../src/store.js';
import { getExecutor, truncate } from './helpers.js';

beforeEach(truncate);

describe('store', () => {
  it('upsert inserts then increments atomically', async () => {
    const ex = getExecutor();
    const first = await upsert(ex, '/a/', 5);
    const second = await upsert(ex, '/a/', 3);
    expect(second.id).toBe(first.id);
    expect(second.count).toBe(8);
  });

  it('findByTargets returns only existing rows', async () => {
    const ex = getExecutor();
    await upsert(ex, '/x/', 1);
    await upsert(ex, '/y/', 2);
    const map = await findByTargets(ex, ['/x/', '/y/', '/z/']);
    expect(map.get('/x/')?.count).toBe(1);
    expect(map.get('/y/')?.count).toBe(2);
    expect(map.get('/z/')).toBeUndefined();
  });

  it('incrementById updates by id and returns null for missing', async () => {
    const ex = getExecutor();
    const c = await upsert(ex, '/inc/', 1);
    const updated = await incrementById(ex, c.id, 4);
    expect(updated?.count).toBe(5);
    expect(await incrementById(ex, '999999', 1)).toBeNull();
  });

  it('parallel increments do not lose updates', async () => {
    const ex = getExecutor();
    const c = await upsert(ex, '/race/', 0);
    await Promise.all(Array.from({ length: 20 }, () => incrementById(ex, c.id, 1)));
    expect((await findByTarget(ex, '/race/'))?.count).toBe(20);
  });
});
