import { describe, expect, it } from 'vitest';
import { mergeCounters, parseCsv, parseJson } from '../scripts/migrate.js';

describe('migrate parsing and merging', () => {
  it('parses CSV including quoted fields', () => {
    const csv = [
      'createdAt,objectId,target,time,updatedAt',
      '2026-01-01T00:00:00.000Z,abc,/a/,1,2026-01-02T00:00:00.000Z',
      '2026-01-01T00:00:00.000Z,def,"/b,with comma/",2,2026-01-02T00:00:00.000Z',
    ].join('\n');
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.target).toBe('/a/');
    expect(rows[0]?.time).toBe('1');
    expect(rows[1]?.target).toBe('/b,with comma/');
    expect(rows[1]?.time).toBe('2');
  });

  it('parses JSON (array and {results: [...]})', () => {
    expect(parseJson(JSON.stringify([{ target: '/a/', time: 3 }]))).toHaveLength(1);
    expect(parseJson(JSON.stringify({ results: [{ target: '/b/', time: 4 }] }))).toHaveLength(1);
  });

  it('merges by target: sum time, min createdAt, drops old objectId', () => {
    const merged = mergeCounters([
      { target: '/a/', time: 3, createdAt: '2026-01-05T00:00:00.000Z', objectId: 'old1' },
      { target: '/a/', time: 4, createdAt: '2026-01-01T00:00:00.000Z', objectId: 'old2' },
      { target: '/b/', time: 2, createdAt: '2026-02-01T00:00:00.000Z', objectId: 'old3' },
    ]);
    expect(merged.size).toBe(2);
    expect(merged.get('/a/')?.count).toBe(7);
    expect(merged.get('/a/')?.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(merged.get('/b/')?.count).toBe(2);
  });

  it('tracks updatedAt as the latest across merged rows, falling back to createdAt', () => {
    const merged = mergeCounters([
      { target: '/a/', time: 3, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z' },
      { target: '/a/', time: 4, createdAt: '2026-01-05T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' },
      { target: '/b/', time: 2, createdAt: '2026-02-01T00:00:00.000Z' },
    ]);
    expect(merged.get('/a/')?.updatedAt).toBe('2026-01-03T00:00:00.000Z');
    expect(merged.get('/b/')?.updatedAt).toBe('2026-02-01T00:00:00.000Z');
  });
});
