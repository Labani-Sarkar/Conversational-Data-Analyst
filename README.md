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
question → provider (mock | future LLM) → IntentResultSchema (Zod, strict) → registry validation/normalization → intent
```

- **Semantic registry** (`server/src/semantic/registry.ts`): metrics, dimensions and filters with synonyms. Metrics are defined by signature (entity × measure × outcome).
- **Providers** (`server/src/semantic/providers/`): pluggable via `INTENT_PROVIDER`. The deterministic `mock` composes intents from concepts, with no per-question rules.
- **Time**: relative dates are anchored to the latest data month; quarters and halves follow the Indian fiscal year (Apr–Mar).
- `POST /api/intent` `{ "question": "..." }` returns `{ provider, result, interpretation }`.
