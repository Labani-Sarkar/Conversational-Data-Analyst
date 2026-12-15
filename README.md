# Conversational Data Analyst

Ask business questions about a (synthetic) Indian bank in plain English and get a computed answer with a chart, a table, KPIs and the exact calculation behind it. Natural language becomes a **validated structured intent**, never SQL. Only allowlisted, parameterized SQL runs, on a read-only connection.

**Stack:** npm workspaces · strict TypeScript · Next.js 16 / React 19 / Recharts · Express 5 · SQLite (`node:sqlite`) · Zod 4 · Vitest

## Setup

Requires Node ≥ 22.13. Developed and tested on Node 26.

```bash
npm install
cp .env.example .env
npm run dev            # API on 127.0.0.1:4000, web on http://localhost:3000
```

The database is created and seeded on first start. Development needs no credentials: sign-in is off and the intent parser runs offline.

**Production-mode run (`npm start`).** Both settings below are enforced, so the app fails closed without them:

- `npm run build`, then set `NODE_ENV=production`.
- Set `API_AUTH_TOKEN` (`openssl rand -hex 32`); the API refuses to start without it.
- Set `APP_BASIC_AUTH=user:password`; the web server answers 503 without it.

| Script | What it does |
| --- | --- |
| `npm run dev` | Watch mode: shared contracts + API + web |
| `npm run build` / `npm start` | Build shared → server → client, then run both production builds |
| `npm test` | Vitest across `shared`, `server` and `client` (16 files, 227 tests) |
| `npm run typecheck` | `tsc --noEmit` in every workspace |
| `npm run db:reset` | Recreate and reseed the SQLite file (refused in production) |
| `npm run db:verify` | Row counts plus 11 integrity checks; exits non-zero on failure |
| `npm run intent -- "<question>"` | Print the structured intent for a question (debugging) |
| `npm run clean` | Remove build output |

### Environment (`.env.example`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` enforces the service token |
| `PORT` / `HOST` | `4000` / `127.0.0.1` | API bind address. Keep it on loopback. |
| `API_AUTH_TOKEN` | — | Bearer token from web → API. At least 32 characters; required in production. |
| `RATE_LIMIT_PER_MINUTE` | `30` | Per signed-in user, on query routes (`0` disables it) |
| `DATABASE_PATH` | `./data/analyst.db` | SQLite file, relative to `server/` |
| `SEED_ON_START` | `true` | Seed when the database is empty |
| `API_URL` | `http://127.0.0.1:4000` | Where the web server forwards `/api/*`, server-side |
| `APP_BASIC_AUTH` | — | `user:pass,user2:pass2`. Required when the web app runs in production. |
| `INTENT_PROVIDER` | `mock` | `mock` (offline, deterministic) or `anthropic` |
| `INTENT_FALLBACK` | `mock` | When the LLM fails: `mock` answers offline, `none` returns 502 |
| `INTENT_TIMEOUT_MS` | `8000` | Hard deadline for one LLM call, retries included |
| `ANTHROPIC_API_KEY` | — | Backend-only. Never prefix it with `NEXT_PUBLIC_`. |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Model for the optional provider |
| `ANALYTICS_MAX_ROWS` | `500` | Row cap per answer |

## Architecture

```mermaid
flowchart LR
  U[Browser] -->|HTTPS + Basic auth| P["Next.js proxy.ts<br/>sign-in gate"]
  P --> UI[Chat UI<br/>React + Recharts]
  P --> R["/api route handler<br/>allowlists 2 paths,<br/>adds Bearer token"]
  R -->|"loopback only"| G["Express guard<br/>token check → rate limit"]
  G --> S[Analytics service]
  S --> E[Intent engine]
  E --> M[Mock parser]
  E -.->|optional| L["Claude structured output<br/>question + vocabulary only"]
  M & L --> V["Zod schema +<br/>registry validation"]
  V --> C["Compiler<br/>allowlisted SQL catalog,<br/>bound parameters"]
  C --> X["Executor<br/>read-only SQLite connection"]
  X --> PR["Presenter<br/>answer · rows · chart · KPIs ·<br/>definitions · SQL preview"]
```

| Path | Responsibility |
| --- | --- |
| `shared/` | Zod API contracts and inferred types, used by both sides |
| `server/src/semantic/` | Registry of metrics, dimensions and filters; time rules (Indian fiscal year); providers (`mock`, `anthropic`); engine with explicit fallback |
| `server/src/analytics/` | SQL catalog → compiler → executor → presenter |
| `server/src/db/` | Schema, deterministic seed, read-only connection, integrity checks |
| `server/src/middleware/` | Errors, service token, rate limit |
| `client/` | Chat UI, sign-in proxy, API forwarder, conversation history (localStorage) |

**Responses** from `POST /api/analytics/query` `{ "question": "..." }`:
- `answered`: answer, interpretation, assumptions, metric definitions, typed columns and rows, a chart recommendation, an SQL preview, and timings.
- `clarification`: a message plus options.
- `unsupported`: a reason plus suggested questions.
- Errors: `400` validation, `401` authentication, `429` rate limited, `502` provider failure, `500` query failure. Errors never contain SQL or internals.

## Seed data

Deterministic synthetic data for FY 2025-26 (1 Apr 2025 – 31 Mar 2026). Money is stored as **integer paise**; timestamps are IST.

| Table | Rows | Contents |
| --- | --- | --- |
| `branches` | 8 | Mumbai, New Delhi, Bengaluru, Chennai, Hyderabad, Kolkata, Ahmedabad, Jaipur (North/South/East/West) |
| `customers` | 200 | 140 Retail, 45 SME, 15 Corporate; KYC, risk rating, status |
| `applications` | 600 | 265 disbursed, 70 approved, 237 rejected, 11 under review, 8 submitted, 9 withdrawn |
| `transactions` | 2,000 | 1,960 success, 30 failed, 8 reversed, 2 pending; UPI, card, NEFT/RTGS/IMPS, cash, salary, EMI, disbursements… |

STRICT tables with foreign keys and CHECK constraints. `db:verify` checks lifecycle rules, for example:
- no approval without verified KYC;
- every disbursed loan has a matching disbursement;
- EMIs only after disbursement.

## Supported questions

**Supported vocabulary:**
- **Metrics:** application volume, approved and rejected counts, approval rate, rejection rate, transaction count, transaction value, and average transaction value.
- **Group by:** branch, region, customer, segment, month, product (applications) and category (transactions).
- **Filters:** segment, branch or city, region, product, application status, transaction category, direction, and transaction status.
- **Time:** months, quarters (Q1–Q4 are fiscal), halves, `FY26`, `last/this quarter|month`, `last N months`, `since October`, `between X and Y`. Relative dates are anchored to the latest data month.
- **Ranking:** `top/bottom N`, `highest`, `lowest`, `which … most`.

Examples, the starter prompts in the UI:
- Which branch had the highest loan application volume last quarter?
- What is the approval rate for each customer segment in Q3?
- Show monthly transaction value for Retail customers in Mumbai
- Top 5 customers by average transaction value since October

**Clarification** is asked when the question is ambiguous:
- "rate" with no metric (approval or rejection?);
- "how many" with no entity (applications or transactions?);
- a mix of applications and transactions;
- more than one metric;
- "highest" with no breakdown (across what?).

**Unsupported** (with suggestions): SQL or write requests; data that doesn't exist (e.g. "women customers", "by channel"); periods finer than a month; multiple separate periods ("Q3 and Q4").

## Metric definitions

| Metric | Definition |
| --- | --- |
| Application volume | Count of applications, by `applied_on` date |
| Approved | Status `approved` or `disbursed` |
| Approval rate | Approved ÷ **decided** (approved + disbursed + rejected). Open and withdrawn applications are excluded. `null` when nothing was decided. |
| Rejection rate | Rejected ÷ decided. For example, 60 approved, 20 rejected and 20 pending → 20/80 = **25.0%** (tested). |
| Transaction count | Successful transactions, unless a status filter is given |
| Transaction value | Sum of **successful** amounts, credits and debits together |
| Average transaction value | Transaction value ÷ successful count |

All transaction metrics exclude **loan disbursements** unless the question asks about a category. Disbursements are bank-initiated credits that mirror sanctioned loans and would otherwise dominate the numbers.

Branch means the sourcing branch for applications and the customer's home branch for transactions. Rates are rounded only for display; amounts stay exact in paise until formatted as INR.

## Security

- **AI never writes SQL.** Providers return an intent. Zod (strict) and the registry validate it, and generated SQL or unknown fields are rejected. SQL text comes only from `sql-catalog.ts`, and every user-derived value is a bound parameter.
- **Read-only analytics.** It uses a separate connection with `readOnly`, `PRAGMA query_only`, and an authorizer that allows only SELECT/READ/FUNCTION. The executor also enforces a single statement.
- **Bounded output.** There is a row cap, a 16 KB body limit, and generic error messages.
- **Access.** Basic-auth sign-in protects every page and API call, and fails closed in production. Express listens on loopback and requires a Bearer service token added server-side; the token never reaches the browser (checked in the built JS). There is a per-user rate limit with `Retry-After`. Only `analytics/query` and `health` are forwarded.
- **LLM data minimisation.** Claude receives only the question and the semantic vocabulary (metric, dimension and filter ids, allowed values, the data window). It never sees customer records. The key is server-only, there is a hard timeout, and failures fall back explicitly to the mock (shown in `meta.provider`).

## Trade-offs

| Choice | Why | Cost |
| --- | --- | --- |
| Semantic intent + SQL allowlist instead of text-to-SQL | Safe, auditable and testable; every answer explains itself | Only questions the registry models can be answered |
| Deterministic mock parser as default | Works offline, is reproducible, and gives a free test oracle | Narrower language coverage than an LLM |
| SQLite (`node:sqlite`) | No infrastructure, and a real read-only mode | Single node, no concurrent writers |
| Integer paise | No float drift in money | Formatting on every display |
| Basic auth + in-memory rate limit | Minimal and dependency-free | Not SSO; the limit is per instance |
| Next.js route handler as the only API entry point | Secrets stay server-side; small public surface | An extra hop |

## Limitations

- Questions outside the registry are refused rather than approximated. The mock parser is pattern-based.
- Time resolves to months, with one continuous range per question. There is no week or day grain, and no quarter-over-quarter grouping.
- At a top-N cutoff, tied rows beyond N are dropped silently.
- Clarification options don't carry the original filters; the UI prefixes the original question as a workaround.
- Rates follow the `applied_on` cohort, so recent months include undecided applications (right-censoring).
- Conversations are kept in browser localStorage with no expiry.
- If the LLM key is wrong, the app silently degrades to the mock; this is only visible in `meta.provider` and the server logs.
- The SQL preview shows `LIMIT n+1`, which is used for truncation detection.
- `/api/chat` is a leftover stub. It is guarded and not forwarded, but still present.
- The data is synthetic and single-tenant, with no row-level permissions.

## AWS productionization (proposed, not implemented)

```mermaid
flowchart LR
  User --> CF[CloudFront + WAF<br/>rate rules] --> ALB["ALB<br/>OIDC auth (Cognito / IdP)"]
  ALB --> WEB[ECS Fargate: Next.js]
  WEB -->|private, Service Connect| API[ECS Fargate: Express]
  API --> RDS[("Aurora PostgreSQL<br/>read-only role / reader endpoint")]
  API --> REDIS[(ElastiCache<br/>rate limits)]
  API -.-> LLM[Claude via Claude Platform on AWS / Bedrock]
  SM[Secrets Manager] -.-> WEB & API
  API & WEB --> CW[CloudWatch logs, metrics, alarms]
```

- **Identity:** replace Basic auth with ALB OIDC or Cognito (SSO), and forward the verified user to the API.
- **Data:** move to Aurora PostgreSQL. Point the catalog SQL at a reader endpoint, as a role with only `SELECT` on curated views, and set `statement_timeout`. ETL comes from core banking, not a seed.
- **Network:** both services in private subnets, with the API reachable only from the web service's security group. VPC endpoints for Secrets Manager and the LLM.
- **Secrets:** `API_AUTH_TOKEN` and the LLM key in Secrets Manager with rotation. A later step is to replace the shared token with IAM or mTLS between services.
- **Abuse and cost:** WAF rate rules plus a Redis-backed per-user limit, and an LLM budget alarm.
- **Delivery:** CI runs `npm test`, typecheck and build, then pushes images to ECR. Infrastructure as code (CDK/Terraform) with blue/green deploys.
- **Audit:** log question, intent, user and latency to CloudWatch. Customer rows stay out of logs. The LLM path needs an Anthropic client configured for the chosen AWS platform.

## Architectural decisions

**Decided by the author:**
- npm-workspace monorepo with a `shared` Zod contract package; the Next.js, Express, SQLite, Zod, Recharts and Vitest stack.
- Normalized schema with money in paise and deterministic seed data.
- A provider-agnostic intent engine with a semantic registry and a deterministic mock, with **no raw SQL from AI** and no per-question hard-coding.
- Allowlisted, parameterized, bounded and read-only query execution.
- Rates over decided applications, excluding unsuccessful transactions, with explicit zero-denominator handling.
- An *optional* LLM provider behind the same interface: structured outputs, backend-only secrets, a timeout, an explicit mock fallback, and only the question plus vocabulary sent.
- Independent verification against direct SQL before the UI, and a skeptical review before shipping.
- High-severity review findings (exposure and auth, silent qualifier dropping) fixed first; medium and low findings deferred and listed above.

**Proposed by the AI assistant and accepted:**
- Indian fiscal quarters, and time anchored to the latest data month.
- Rolling transactions up to the home branch, and excluding loan disbursements from transaction metrics by default.
- Basic auth with the token-forwarding route handler (Next 16 `proxy.ts`) and an in-memory rate limiter.
- Refusing unknown qualifiers instead of ignoring them.

## AI usage disclosure

- **Development.** This project was built with **Claude Code (Claude Opus 5.5)** as a pair programmer. The author set requirements, constraints and priorities step by step and reviewed each increment. The assistant:
  - wrote most of the code, tests and documentation;
  - verified correctness with direct SQL, the test suite and a headless-browser run;
  - performed the review whose findings are listed above.

  The author made all commits.
- **Runtime.** By default, answers involve **no AI**: the offline deterministic parser produces the intent, and SQL computes the numbers. With `INTENT_PROVIDER=anthropic`, Claude only translates the question into a validated intent. It never sees data, writes SQL or produces the numbers.
- **Not verified live.** The Anthropic provider is tested against a mocked SDK client: schema, refusal, timeout, invalid output and fallback. No live API call was made during development, since no key was available.
