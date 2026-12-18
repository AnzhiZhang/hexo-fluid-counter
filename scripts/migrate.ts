import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { pgExecutor } from '../src/executor.js';

export interface ImportRecord {
  createdAt?: string;
  updatedAt?: string;
  objectId?: string;
  target: string;
  time: number;
}

export interface MergedCounter {
  count: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] ?? '';
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const header = parseCsvLine(lines[0] ?? '');
  return lines.slice(1).map((line) => {
    const cells = parseCsvLine(line);
    const row: Record<string, string> = {};
    header.forEach((h, i) => {
      row[h] = cells[i] ?? '';
    });
    return row;
  });
}

export function parseJson(text: string): ImportRecord[] {
  const data = JSON.parse(text);
  const arr: unknown[] = Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];
  return arr.map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    return {
      createdAt: typeof o.createdAt === 'string' ? o.createdAt : undefined,
      updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : undefined,
      objectId: typeof o.objectId === 'string' ? o.objectId : undefined,
      target: typeof o.target === 'string' ? o.target : '',
      time: Number(o.time ?? 0),
    };
  });
}

export function mergeCounters(records: ImportRecord[]): Map<string, MergedCounter> {
  const map = new Map<string, MergedCounter>();
  for (const r of records) {
    const target = (r.target ?? '').trim();
    if (!target) continue;
    const time = Number(r.time) || 0;
    const effUpdatedAt = r.updatedAt ?? r.createdAt ?? null;
    const cur = map.get(target);
    if (!cur) {
      map.set(target, { count: time, createdAt: r.createdAt ?? null, updatedAt: effUpdatedAt });
    } else {
      cur.count += time;
      if (r.createdAt && (!cur.createdAt || r.createdAt < cur.createdAt)) cur.createdAt = r.createdAt;
      if (effUpdatedAt && (!cur.updatedAt || effUpdatedAt > cur.updatedAt)) cur.updatedAt = effUpdatedAt;
    }
  }
  return map;
}

const IMPORT_SQL = `
  insert into counters (target, count, created_at, updated_at) values ($1, $2, $3, $4)
  on conflict (target) do update
    set count = counters.count + excluded.count, updated_at = greatest(counters.updated_at, excluded.updated_at)
`;

function csvField(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function toIso(v: unknown): string {
  return new Date(v as string | number | Date).toISOString();
}

function parseArgs(args: string[]): { cmd?: string; file?: string; dsn?: string; dryRun?: boolean } {
  const out: { cmd?: string; file?: string; dsn?: string; dryRun?: boolean } = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--dsn') out.dsn = args[i + 1];
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === 'import' || a === 'export') out.cmd = a;
    else if (!a.startsWith('--') && !out.file) out.file = a;
  }
  return out;
}

async function runImport(file: string, dsn: string, dryRun: boolean): Promise<void> {
  const text = readFileSync(file, 'utf8');
  const records: ImportRecord[] = file.endsWith('.json')
    ? parseJson(text)
    : parseCsv(text).map((r) => ({
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        objectId: r.objectId,
        target: r.target ?? '',
        time: Number(r.time ?? 0),
      }));

  const merged = mergeCounters(records);
  let total = 0;
  for (const v of merged.values()) total += v.count;
  console.log(`${records.length} rows -> ${merged.size} targets, total PV ${total}`);

  if (dryRun) {
    const sorted = [...merged.entries()].sort((a, b) => b[1].count - a[1].count);
    for (const [target, v] of sorted) console.log(`${String(v.count).padStart(8)}  ${v.createdAt ?? ''}  ${target}`);
    return;
  }

  const ex = pgExecutor(dsn);
  for (const [target, v] of merged) {
    await ex.query(IMPORT_SQL, [
      target,
      v.count,
      v.createdAt ?? new Date().toISOString(),
      v.updatedAt ?? v.createdAt ?? new Date().toISOString(),
    ]);
  }
  await ex.end?.();
  console.log(`Imported ${merged.size} targets (total PV ${total}).`);
}

async function runExport(dsn: string): Promise<void> {
  const ex = pgExecutor(dsn);
  const rows = await ex.query('select id, target, count, created_at, updated_at from counters order by id');
  await ex.end?.();
  const lines = ['createdAt,objectId,target,time,updatedAt'];
  for (const r of rows) {
    lines.push(
      [toIso(r.created_at), String(r.id), csvField(String(r.target)), String(r.count), toIso(r.updated_at)].join(','),
    );
  }
  console.log(lines.join('\n'));
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const dsn = args.dsn ?? process.env.DATABASE_URL;
  if (!args.cmd || (args.cmd === 'import' && !args.file) || !dsn) {
    console.error('Usage: npm run migrate -- import <file.csv|file.json> --dsn <url> [--dry-run]');
    console.error('       npm run migrate -- export --dsn <url>');
    process.exit(1);
  }
  if (args.cmd === 'import') await runImport(args.file as string, dsn, !!args.dryRun);
  else if (args.cmd === 'export') await runExport(dsn);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
