import type { Executor, Row } from './executor.js';

export interface Counter {
  id: string;
  target: string;
  count: number;
  created_at: string;
  updated_at: string;
}

const UPSERT_SQL = `
  insert into counters (target, count) values ($1, $2)
  on conflict (target) do update
    set count = counters.count + excluded.count, updated_at = now()
  returning id, target, count, created_at, updated_at
`;

const INCREMENT_BY_ID_SQL = `
  update counters
    set count = count + $2, updated_at = now()
  where id = $1
  returning id, target, count, created_at, updated_at
`;

const SELECT = 'id, target, count, created_at, updated_at';

function mapRow(r: Row): Counter {
  return {
    id: String(r.id),
    target: String(r.target),
    count: Number(r.count),
    created_at: new Date(r.created_at as string | number | Date).toISOString(),
    updated_at: new Date(r.updated_at as string | number | Date).toISOString(),
  };
}

/** Atomic upsert: adds `amount` to an existing row or inserts a new one. */
export async function upsert(ex: Executor, target: string, amount: number): Promise<Counter> {
  const rows = await ex.query(UPSERT_SQL, [target, amount]);
  return mapRow(rows[0] as Row);
}

/** Increment a specific counter by object id; returns null if the id is unknown. */
export async function incrementById(ex: Executor, id: string, amount: number): Promise<Counter | null> {
  const rows = await ex.query(INCREMENT_BY_ID_SQL, [id, amount]);
  return rows.length ? mapRow(rows[0] as Row) : null;
}

export async function findByTarget(ex: Executor, target: string): Promise<Counter | null> {
  const rows = await ex.query(`select ${SELECT} from counters where target = $1`, [target]);
  return rows.length ? mapRow(rows[0] as Row) : null;
}

export async function findByTargets(ex: Executor, targets: string[]): Promise<Map<string, Counter>> {
  if (targets.length === 0) return new Map();
  const rows = await ex.query(`select ${SELECT} from counters where target = any($1::text[])`, [targets]);
  const out = new Map<string, Counter>();
  for (const r of rows) {
    const c = mapRow(r);
    out.set(c.target, c);
  }
  return out;
}
