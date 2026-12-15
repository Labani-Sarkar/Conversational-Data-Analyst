# Conversational-Data-Analyst
Build a full-stack application where a user can ask business questions in natural language and receive an answer derived from structured data.

## Stack

npm workspaces · strict TypeScript · Node ≥ 22.13

| Workspace | Purpose |
| --- | --- |
| `shared/` | Zod API contracts + inferred types (built to `dist/`) |
| `server/` | Express 5 API, SQLite via built-in `node:sqlite` |
| `client/` | Next.js (App Router) + React + Recharts; proxies `/api/*` to the server |

## Getting started

```bash
npm install
cp .env.example .env
npm run dev          # shared (watch) + server :4000 + client :3000
```

Open http://localhost:3000. The SQLite DB is created and seeded with demo banking data on first start.

| Script | Description |
| --- | --- |
| `npm run dev` | Run all workspaces in watch mode |
| `npm run build` | Build shared → server → client |
| `npm start` | Run the production builds |
| `npm run typecheck` | Type-check all workspaces |
| `npm test` | Run Vitest across all workspaces |
| `npm run db:reset` | Delete, recreate and reseed the local SQLite DB (refuses in production) |
| `npm run db:verify` | Print row counts and run integrity checks (non-zero exit on failure) |
| `npm run intent -- "<question>"` | Print the structured intent for one or more questions |

## Data model

Synthetic, deterministic Indian banking data for FY 2025-26 (1 Apr 2025 – 31 Mar 2026). All money is stored as **integer paise** (₹1 = 100); timestamps are IST.

| Table | Rows | Notes |
| --- | --- | --- |
| `branches` | 8 | Metro + tier-2 cities, IFSC, region |
| `customers` | 200 | Retail / SME / Corporate; KYC, risk rating, status |
| `applications` | 600 | Loan/card applications with full lifecycle statuses |
| `transactions` | 2000 | UPI, card, NEFT/RTGS/IMPS, cash, salary, disbursements, EMIs |

## Intent engine

Questions become a **Zod-validated structured intent**, never SQL: `metric`, `groupBy`, `filters`, `timeRange`, `sort`, `limit`, plus `assumptions`. A question that can't be answered as asked becomes a `clarification` or an `unsupported` result instead.

```
question → provider (mock | anthropic) → IntentResultSchema (Zod, strict) → registry validation/normalization → intent
```

- **Semantic registry** (`server/src/semantic/registry.ts`): metrics, dimensions and filters with synonyms. Metrics are defined by signature (entity × measure × outcome).
- **Providers** (`server/src/semantic/providers/`): pluggable via `INTENT_PROVIDER`. The deterministic `mock` composes intents from concepts, with no per-question rules; it is the default and needs no network.
- **LLM provider** (`INTENT_PROVIDER=anthropic`, needs `ANTHROPIC_API_KEY` on the server): Claude with structured outputs constrained to registry enums. It receives only the question and the semantic vocabulary (metric/dimension/filter ids, definitions, allowed values such as branch names, and the data window), never customer records or SQL. Output goes through the same Zod and registry validation as the mock. Calls have a hard `INTENT_TIMEOUT_MS` deadline; on failure, `INTENT_FALLBACK=mock` answers with the mock and reports `meta.provider: "mock (fallback from anthropic)"`, `none` returns a 502. Without a key, `INTENT_FALLBACK=mock` starts offline with a warning; `none` refuses to start.
- **Time**: relative dates are anchored to the latest data month; quarters and halves follow the Indian fiscal year (Apr–Mar).
- `POST /api/intent` `{ "question": "..." }` returns `{ provider, result, interpretation }`.

## Access control

- **Sign-in**: `client/proxy.ts` puts HTTP Basic auth (`APP_BASIC_AUTH`) in front of every page and API call. Production fails closed (503) if no users are configured. This is a minimal gate; use your SSO provider for real deployments.
- **API not on the network**: Express binds to `HOST` (default `127.0.0.1`). Browsers call `/api/*` on Next.js, whose route handler (`client/app/api/[...path]/route.ts`) forwards only `analytics/query` and `health`, attaching `API_AUTH_TOKEN` server-side.
- **Service token**: data routes require `Authorization: Bearer $API_AUTH_TOKEN` (required in production; the server refuses to start without it). `/api/health` stays open.
- **Rate limit**: `RATE_LIMIT_PER_MINUTE` per signed-in user (429 with `Retry-After`), applied after the token check so unauthenticated traffic can't use up a user's quota. In-memory, so per server instance.

## Analytics API

`POST /api/analytics/query` with `{ "question": "..." }`

```
question → intent engine → allowlisted SQL catalog (parameterized) → read-only SQLite → typed answer
```

| `status` | HTTP | Contents |
| --- | --- | --- |
| `answered` | 200 | `answer`, `interpretation`, `intent`, `assumptions`, `metric` + `dimensions` definitions, typed `columns`, `rows`, `chart` recommendation, `sql.preview`, `meta` (timings, row count, truncation) |
| `clarification` | 200 | `message` + `options` |
| `unsupported` | 200 | `message` + `suggestions` |
| error | 400 / 502 / 500 | `VALIDATION_ERROR` / `INTENT_PROVIDER_ERROR` / `QUERY_FAILED` (no SQL or internals leaked) |

**Safety**
- SQL text comes only from `server/src/analytics/sql-catalog.ts`. Every user-derived value is a bound parameter.
- Analytics uses its own connection, with three write barriers: `readOnly`, `PRAGMA query_only`, and an authorizer that allows only SELECT/READ/FUNCTION.
- Results are capped at `ANALYTICS_MAX_ROWS`; `meta.truncated` reports when that cap applies.
- `sql.preview` is display-only: it inlines escaped parameter values, and its `LIMIT` is one more than the requested row count, used to detect truncation.

**Metric rules**
- Approval and rejection rates use *decided* applications (approved + disbursed + rejected) as the denominator. If nothing is decided, the rate is `null` and the answer says why.
- Transaction value and average count successful transactions only.
