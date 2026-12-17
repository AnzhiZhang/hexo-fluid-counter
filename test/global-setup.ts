import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5433/hfc_test';

export default async function setup(): Promise<void> {
  const schema = readFileSync(fileURLToPath(new URL('../sql/schema.sql', import.meta.url)), 'utf8');
  const client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  await client.query('drop table if exists counters');
  await client.query(schema);
  await client.end();
}
