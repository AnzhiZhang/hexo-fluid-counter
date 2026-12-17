# hexo-fluid-counter 设计

给 [Hexo Fluid](https://github.com/fluid-dev/hexo-theme-fluid) 用的自托管浏览量计数服务。
部署在 Vercel + Neon（Postgres），一套数据、两套 API：

- **`/1.1/...`** LeanCloud Counter 兼容 —— 现有 Fluid 博客只改一个 `server_url` 就能从 LeanCloud 迁过来
- **`/api/v1/...`** 自有 API —— 给 Fluid 未来的新 source `hexo-fluid-counter` 用（之后再提 PR）

## 数据模型

一张表 `counters`：

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `bigint generated always as identity` PK | 对应 LeanCloud 的 `objectId`（JSON 里转字符串） |
| `target` | `text not null unique` | 页面 path，或保留键 `site-pv` / `site-uv` |
| `count` | `bigint not null default 0` | 浏览量 |
| `created_at` / `updated_at` | `timestamptz` | |

- `target` 唯一：顺手修掉 LeanCloud 上同 path 重复行（并发创建）的毛病
- `count` 不加 `>= 0` 约束
- 自增一条 SQL 完成：

```sql
insert into counters (target, count) values ($1, $2)
on conflict (target) do update
  set count = counters.count + excluded.count, updated_at = now()
returning *;
```

`site-pv`（站点总 PV）和 `site-uv`（站点 UV，前端 localStorage 24h 去重）只是普通 target，服务端没有特殊逻辑。

## API 一：自有 `/api/v1`

只读和自增两个端点，页面一次请求就能同时拿到“文章 + 站点”的数：

```
GET /api/v1/counts?targets=/zh-CN/2026/01/d370a8febe32/,site-pv
→ {"counts": {"/zh-CN/2026/01/d370a8febe32/": 214, "site-pv": 28161}}
   （不存在返回 0）

POST /api/v1/counts/increment
{"targets": ["/zh-CN/2026/01/d370a8febe32/", "site-pv"], "amount": 1}
→ {"counts": {"/zh-CN/2026/01/d370a8febe32/": 215, "site-pv": 28162}}
   （amount 可选、默认 1、可为负；同请求内重复 target 只加一次；最多 50 个）
```

错误：`{"error": {"code": "...", "message": "..."}}` + HTTP 状态码。

## API 二：LeanCloud 兼容 `/1.1`

只做 Fluid `leancloud.js` 实际用到的，多余的不做：

| 请求 | 响应 |
|---|---|
| `GET /1.1/classes/Counter?where={"target":"..."}` | `{"results":[{objectId,target,time,createdAt,updatedAt}]}` |
| `POST /1.1/classes/Counter` `{target,time}` | 幂等创建，返回 `{objectId,createdAt}` |
| `POST /1.1/batch`（`PUT /1.1/classes/Counter/<id>` + `__op: Increment`） | `[{"success":{"updatedAt":"..."}}]` |
| `PUT /1.1/classes/Counter/<id>` `{time:{__op:"Increment","amount":1}}` | `{"updatedAt":"..."}` |

字段名翻译：`count ↔ time`、`id ↔ objectId`、`created_at ↔ createdAt`。
`where` 只解析 `{"target":"..."}`，不支持 `$in`。

## 配置

| 环境变量 | 必填 | 说明 |
|---|---|---|
| `DATABASE_URL` | 是 | Postgres 连接串（Neon） |
| `COUNTER_KEY` | 否 | 设了之后：自有 API 要 `X-Counter-Key`，兼容 API 要 `X-LC-Key`；不设 = 开放 |
| `ALLOWED_ORIGINS` | 否 | CORS 白名单，默认 `*` |

`COUNTER_KEY` 不是安全边界（博客页面里能翻到），只挡不读页面的扫描器，默认关。

Fluid 改法（兼容模式）：

```yaml
web_analytics:
  leancloud:
    app_id: hexo-fluid-counter     # 不校验，非空即可
    app_key: <COUNTER_KEY 或任意>  # 开了 key 就填 key
    server_url: https://xxx        # 只填域名，主题会自己拼 /1.1
```

## 迁移

```
npm run migrate -- import Counter.csv --dsn $DATABASE_URL [--dry-run]
npm run migrate -- export --dsn $DATABASE_URL
```

（`npm run migrate` 是 `package.json` 里的一条 script，实际执行 `tsx scripts/migrate.ts`。）

- 读 LeanCloud 控制台导出的 CSV（`createdAt,objectId,target,time,updatedAt`）或 JSON
- 按 `target` 合并：`count = sum(time)`，`created_at = min(createdAt)`，旧 `objectId` 丢弃
- `--dry-run` 打印合并报告（这份 102 行 → 79 个 target，总 PV 28 161）

## 实现

- TypeScript；Vercel Functions；运行时 Neon HTTP driver（`@neondatabase/serverless`），本地/测试/CLI 用 `pg`
- 核心是平台无关的 `fetch(request)` 处理器，`api/index.ts` 只是薄适配层
- 包管理 npm，Node 22；作者 Andy Zhang，MIT
- 测试用 Docker 起 Postgres：`docker compose up -d db`，再 `npm test`（vitest）

```
api/index.ts        Vercel 入口
src/handler.ts      路由 / CORS / 鉴权
src/store.ts        同一套 SQL，换执行器
src/leancloud.ts    LeanCloud JSON 翻译
src/native.ts       /api/v1
sql/schema.sql
scripts/migrate.ts  import / export
docker-compose.yml  测试用 Postgres
test/
```

## 不做

- LeanCloud 的其他 class（User / Comment / ACL / master key）；`$in` 查询
- 部署用的 Docker 镜像（README 写：有需要请开 issue）
- 站内限流（交给 Vercel Firewall / Cloudflare 规则）
- 服务端 UV 去重（前端 localStorage，同 Fluid 现有实现）
