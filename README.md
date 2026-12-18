# hexo-fluid-counter

A self-hosted page-view counter for [Hexo Fluid](https://github.com/fluid-dev/hexo-theme-fluid),
designed to run on **Vercel + Neon (Postgres)**. One table, two APIs:

- **`/1.1/...`** — LeanCloud Counter-compatible. Point your existing Fluid `server_url`
  at it and migrate off LeanCloud without touching your theme's fetch code.
- **`/api/v1/...`** — a small native API, intended for a future Fluid `hexo-fluid-counter`
  source (a theme PR, not this repo).

## How it works

Requests are served by explicit Vercel functions under `api/` — one file per route (Vercel's
plain API functions do not support `[...path]` catch-all routing). Each is a thin wrapper that
exports the Web-standard `fetch(request)` handler from `src/handler.ts`.

- `/api/v1/*` is handled by `api/v1/counts.ts` and `api/v1/counts/increment.ts`.
- `/1.1/*` is rewritten to `/api/1.1/*` by `vercel.json` (handled by
  `api/1.1/classes/Counter.ts`, `api/1.1/classes/Counter/[id].ts`, and `api/1.1/batch.ts`),
  then normalized back to `/1.1/` inside the handler. So
  `https://<your-domain>/1.1/classes/Counter` works exactly as LeanCloud clients expect.

Requests hit one shared `counters` table and are resolved with atomic SQL upserts, so
concurrent increments never lose or duplicate a counter.

## Fluid configuration

### LeanCloud-compatible mode

Only change `server_url` (and, if you set `COUNTER_KEY`, `app_key`). `app_id` is not
validated — any non-empty value works.

```yaml
web_analytics:
  leancloud:
    app_id: hexo-fluid-counter     # not validated; any non-empty string
    app_key: <your COUNTER_KEY>    # or any value when COUNTER_KEY is unset
    server_url: https://your-app.vercel.app   # domain only; the theme appends /1.1
```

### Native mode (`hexo-fluid-counter` source)

For a future Fluid source that speaks `/api/v1` directly, set `DATABASE_URL` and then read
counts with:

```
GET /api/v1/counts?targets=/post/slug/,site-pv
POST /api/v1/counts/increment   {"targets": ["/post/slug/"], "amount": 1}
```

The concrete theme-side source lives in Hexo Fluid itself; this repo only provides the API.

## Deploy on Vercel + Neon

1. Create a Neon project and copy its connection string.
2. Apply the schema: run `sql/schema.sql` against that database (Neon SQL editor,
   `psql`, or any Postgres client). It is idempotent:
   ```sql
   create table if not exists counters (
     id bigint generated always as identity primary key,
     target text not null unique,
     count bigint not null default 0,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   );
   ```
3. Push this repo to GitHub and import it into Vercel (no build step or framework preset
   needed — the functions are auto-detected under `api/`).
4. In the Vercel project settings, add the environment variables below.
5. Redeploy.

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string (Neon). |
| `COUNTER_KEY` | no | When set, the native API requires `X-Counter-Key` and the compatible API requires `X-LC-Key`. When unset, both are open. |
| `ALLOWED_ORIGINS` | no | Comma-separated CORS allowlist. Defaults to `*`. |

> `COUNTER_KEY` is not a security boundary — it ships in page source and only deters
> scanners that don't read the page. Leave it unset for a default-open counter.

## Migrating from LeanCloud

Export your Counter data from the LeanCloud console (CSV or JSON), then:

```bash
npm install
npm run migrate -- import Counter.csv --dsn "$DATABASE_URL" [--dry-run]
npm run migrate -- export --dsn "$DATABASE_URL"   # dump the merged table back out
```

Records are merged by `target`: `count` is the sum of `time`, `created_at` is the earliest
`createdAt`, `updated_at` is the latest `updatedAt`, and old `objectId` values are discarded
(the schema assigns fresh ids).
Use `--dry-run` to print the merge report before writing.

## API summary

| Method & path | Body / query | Returns |
|---|---|---|
| `GET /api/v1/counts?targets=a,b` | comma-separated targets (max 50, each ≤ 2048 chars) | `{"counts":{"a":5,"b":0}}` |
| `POST /api/v1/counts/increment` | `{"targets":["a"],"amount":1}` (amount optional, may be negative) | `{"counts":{"a":6}}` |
| `GET /1.1/classes/Counter?where={"target":"..."}` | — | `{"results":[{objectId,target,time,createdAt,updatedAt}]}` |
| `POST /1.1/classes/Counter` | `{"target":"...","time":0}` (idempotent) | `{"objectId":"...","createdAt":"..."}` |
| `PUT /1.1/classes/Counter/<id>` | `{"time":{"__op":"Increment","amount":1}}` | `{"updatedAt":"..."}` |
| `POST /1.1/batch` | array of the above PUTs | `[{"success":{"updatedAt":"..."}},{"error":{"code":101,"error":"Object not found."}}]` |

Errors use `{"error":{"code","message"}}` on `/api/v1` and `{"code","error"}` on `/1.1`.

## Non-goals

- LeanCloud classes beyond Counter (User, Comment, ACL, master key) and `$in` queries.
- A production Docker image. Need Docker/self-host? Please open an issue.
- Server-side rate limiting (use Vercel Firewall / Cloudflare rules).
- Server-side UV de-duplication (client-side `localStorage`, same as Fluid today).

## Local development

```bash
docker compose up -d db    # Postgres on localhost:5433
npm test                   # vitest (starts the docker db and runs tests)
npm run typecheck          # tsc --noEmit
```

Tests exercise the handler against a real Postgres via the `pg` driver; production uses the
Neon HTTP driver (`@neondatabase/serverless`) through the same `Executor` interface.

## License

[MIT](./LICENSE) — Copyright (c) 2026 Andy Zhang.
