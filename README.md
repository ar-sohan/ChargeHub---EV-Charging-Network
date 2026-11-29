# ChargeHub API

Marketplace backend for EV parking and charging in Dhaka.

- **Garage owners** list their space: parking bays and charging bays with connector, power and hourly price.
- **Drivers** find a garage near them, book a time window, pay, and check in.
- **Technicians** pick up maintenance jobs when a bay breaks or an owner wants an upgrade.
- **Admins** approve garages and technicians, validate payments, handle refunds and payouts.

NestJS 11 · PostgreSQL 16 · Redis 7 · BullMQ · Socket.IO · TypeORM migrations

---

## Contents

- [Architecture](#architecture)
- [How the main flows work](#how-the-main-flows-work)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Scripts](#scripts)
- [API](#api)
- [Testing](#testing)
- [Deployment](#deployment)
- [Project layout](#project-layout)

## Architecture

```mermaid
flowchart LR
  web[Next.js web app] -- "/api/* (same-origin proxy, httpOnly cookies)" --> api
  web -- "Socket.IO + 1-min ticket" --> api
  subgraph api[ChargeHub API]
    auth[auth / users]
    garages
    bookings
    payments
    maintenance
    notifications
    admin
  end
  api --> pg[(PostgreSQL)]
  api --> redis[(Redis)]
  redis --- q[[BullMQ workers]]
  q --> mail[SMTP]
  payments <-- "signed webhooks" --> gw[Payment gateway<br/>sandbox today]
```

| Concern | How it is handled |
| --- | --- |
| Double booking | Postgres **exclusion constraint** on `(bay_id, tstzrange(starts_at, ends_at))` for holding statuses, plus a Redis lock per bay for friendly 409s. Ten concurrent drivers on one bay produce exactly one booking. |
| Money correctness | Price snapshot on each booking; append-only **owner ledger**; payouts serialised per owner with an advisory lock; one live payment per booking; a wallet TrxID can only be used once. |
| Auth | 15-min JWT access token + rotating opaque refresh token (hashed, family reuse detection), both in httpOnly cookies. Deny-by-default guard with `@Public`, `@Roles`, `@AllowPending`. Role/status cached in Redis and evicted on change, so suspensions apply instantly. |
| Caching | Read-through Redis cache with versioned namespaces (O(1) invalidation): garage search on a ~100 m grid, garage detail, day availability, admin overview. Degrades to the database if Redis is down. |
| Background work | BullMQ (not `setInterval`): hold expiry, reminders, a once-per-cluster minute sweep (no-shows, forgotten check-outs), ticket auto-close, email, webhook delivery with retries and backoff. |
| Realtime | Socket.IO with the Redis adapter (works across instances), user/role rooms, live `availability.changed` events. |
| Ops | Joi-validated env, structured JSON logs with request ids and secret redaction, helmet, Redis-backed rate limits, `/health/live` and `/health/ready`, audit log of every admin action, graceful shutdown. |

## How the main flows work

**Listing.** An owner creates a draft garage, adds bays and opening hours, then submits it. Admins approve, reject (with a reason) or later suspend it. Only `ACTIVE` garages appear in search.

**Booking.** The driver picks a bay and a window on a 15-minute grid, from 30 minutes up to 12 hours and at most 30 days ahead. The window must fall inside the garage's opening hours in its own time zone. The bay is held as `PENDING_PAYMENT` for `BOOKING_HOLD_MINUTES`, and an unpaid hold expires automatically.

```
PENDING_PAYMENT ─▶ PAYMENT_REVIEW ─▶ CONFIRMED ─▶ CHECKED_IN ─▶ COMPLETED
       │                 │               ├─▶ CANCELLED (refund by policy)
       └─▶ EXPIRED       └─▶ (rejected: back to PENDING_PAYMENT)  └─▶ NO_SHOW
```

**Paying.** There are two methods:

| Method | What happens |
| --- | --- |
| Card (sandbox gateway) | Hosted checkout page with test cards. The result arrives by HMAC-signed webhook and confirms the booking immediately; an admin reconciles it later. |
| bKash / Nagad | The driver sends money to the merchant number and submits the TrxID. The booking waits in `PAYMENT_REVIEW` until an admin verifies or rejects it. |

Test cards:

| Card | Result |
| --- | --- |
| `4242 4242 4242 4242` | Success |
| `4000 0000 0000 0002` | Declined |
| `4000 0000 0000 9995` | Insufficient funds |

**Refunds.** A driver who cancels 2 hours or more before the start gets 100% back, and 50% after that. Cancellations by an owner, admin or the system always refund 100%. Card refunds go through the gateway. Wallet refunds wait as `REFUND_PENDING` until an admin records the transfer ID.

**Earnings.** A booking settles into the owner's ledger once its payment is admin-verified and the session is over (completed, no-show, or partially refunded). Owners then request payouts to their bKash, Nagad or bank account, and an admin marks each payout paid.

**Maintenance.** Any involved party reports a fault (drivers only at garages they used).

- **HIGH or CRITICAL faults** take the bay `OUT_OF_SERVICE`. Affected bookings move to an equivalent free bay, or are cancelled with a full refund.
- **Technicians** claim jobs from the board (nearest first), then start, hold and resolve them, recording parts used and labour hours.
- **The bay comes back online** once its last ticket is resolved. The owner confirms or reopens the fix, and resolved tickets close themselves after 72 hours.

## Getting started

Requirements: Node 22+, Docker (or a local Postgres 16 and Redis 7).

```bash
cp .env.example .env               # then set JWT_ACCESS_SECRET and SANDBOX_WEBHOOK_SECRET
docker compose up -d postgres redis
npm install
npm run seed                       # migrations + demo data
npm run start:dev                  # http://localhost:3000, docs at /api/docs
```

All demo accounts use the password `Password123`:

| Role | Email |
| --- | --- |
| Admin | `admin@chargehub.dev` |
| Garage owner | `owner@chargehub.dev` (also `owner2@`, `owner3@`) |
| Driver | `driver@chargehub.dev` (also `driver2@`) |
| Technician | `tech@chargehub.dev` (`tech2@` is waiting for approval) |

To run everything in containers: `docker compose --profile full up --build`.

## Configuration

Every variable is validated at boot (`src/config/env.validation.ts`), and the app refuses to start with bad values. See `.env.example` for the full list. The important ones:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` or `DB_*` | Postgres connection. `DATABASE_URL` (Neon, Supabase, Render) wins. |
| `REDIS_URL` | Cache, locks, rate limits, queues, Socket.IO fan-out. `rediss://` for TLS (Upstash). |
| `JWT_ACCESS_SECRET` | 32+ random characters. |
| `SANDBOX_WEBHOOK_SECRET` | HMAC secret for gateway webhooks. |
| `FRONTEND_URL`, `CORS_ORIGINS` | Web app origin(s), used for CORS, emails and payment redirects. |
| `API_PUBLIC_URL` | Set it to deliver sandbox webhooks over real HTTP; leave it empty to deliver them in-process. |
| `MERCHANT_BKASH_NUMBER`, `MERCHANT_NAGAD_NUMBER` | Wallets drivers send money to. Leave empty to hide that method. |
| `PLATFORM_FEE_PERCENT`, `BOOKING_HOLD_MINUTES` | Marketplace rules. |
| `MAIL_*` | SMTP. With no `MAIL_HOST`, emails are logged, including password reset links. |
| `DB_RUN_MIGRATIONS` | Apply pending migrations at boot (default `true`). |

## Scripts

| Script | What it does |
| --- | --- |
| `start:dev` / `start:prod` | Watch mode / compiled server |
| `build`, `typecheck`, `lint` | |
| `test`, `test:e2e` | Unit tests; end-to-end tests against Postgres and Redis (uses the `chargehub_test` database and Redis db 1) |
| `migration:generate -- src/database/migrations/Name` | Diff the entities against the database |
| `migration:run`, `migration:revert` | Apply or roll back migrations |
| `migration:check` | Fails if entities and migrations have drifted (runs in CI) |
| `seed`, `seed:reset` | Demo data (refuses to run in production) |

## API

The interactive OpenAPI docs are at **`/api/docs`** (JSON at `/api/docs/openapi.json`). Everything lives under `/api/v1`.

| Area | Endpoints |
| --- | --- |
| Auth | `POST /auth/register` `login` `refresh` `logout` `logout-all` `forgot-password` `reset-password` · `GET /auth/socket-ticket` |
| Me | `GET/PATCH /users/me` · `PATCH /users/me/password` `owner-profile` `technician-profile` |
| Discovery | `GET /garages?lat&lng&radiusKm&connector&minPowerKw&kind&from&to&q` · `GET /garages/:id` · `GET /garages/:id/availability?date=` |
| Bookings | `GET /bookings/quote` · `POST /bookings` · `GET /bookings` · `POST /bookings/:id/cancel` `check-in` `check-out` |
| Payments | `GET /payments/methods` · `POST /payments/checkout` `manual` · sandbox `GET/POST /payments/sandbox/sessions/:id[/pay]` |
| Owner | `/owner/garages` (CRUD, submit, bays) · `/owner/earnings` · `/owner/payouts` |
| Maintenance | `/maintenance/tickets` (create, list, assign, claim, start, hold, resolve, close, reopen, cancel, notes) · `/maintenance/board` |
| Admin | `/admin/overview` · `/admin/users` · `/admin/garages` · `/admin/payments` (verify, reject, refund) · `/admin/payouts` · `/admin/audit-logs` |
| Realtime | Socket.IO namespace `/realtime`, auth `{ ticket }`. Events: `notification`, `availability.changed` |

Every error has the same shape:

```json
{
  "statusCode": 409,
  "error": "CONFLICT",
  "message": "That bay is already booked for part of this window",
  "path": "/api/v1/bookings",
  "requestId": "…",
  "timestamp": "…"
}
```

## Testing

```bash
npm test          # 34 unit tests: pricing, window rules, time zones, refunds, transitions, webhook signatures
npm run test:e2e  # 20 end-to-end tests: the full marketplace over HTTP with real Postgres and Redis
```

The e2e suite covers:

- concurrent booking races
- declined and successful card payments
- forged webhooks
- TrxID reuse
- admin validation with audit logging
- refunds and owner settlement
- bay outages with automatic re-assignment
- technician approval
- instant suspension

## Deployment

The image is built from the multi-stage `Dockerfile`. It runs as a non-root user and has a built-in health check. Any container host works. One cheap setup:

| Piece | Option |
| --- | --- |
| API | Render, Railway or Fly.io (Docker) |
| Database | Neon or Supabase Postgres. `btree_gist` and `uuid-ossp` are available on both. |
| Redis | Upstash (`rediss://…`) |

Production checklist:

- Set `NODE_ENV=production`, strong secrets, `FRONTEND_URL`, `CORS_ORIGINS` and `API_PUBLIC_URL`.
- Point health checks at `/health/ready`.
- Run several instances freely: locks, rate limits, jobs and sockets are all coordinated through Redis.

CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests, migrations plus the drift check, e2e tests and a Docker build on every push.

## Project layout

```
src/
  main.ts, setup-app.ts        bootstrap shared by the server and e2e tests
  config/                      env schema
  common/                      error filter, pagination, audit interceptor, time helpers, throttling
  database/                    data source, naming strategy, migrations, seed
  redis/                       client, CacheService (cache, locks, idempotency)
  queue/                       BullMQ root config
  health/
  modules/
    auth/  users/              accounts, roles, tokens, guards
    garages/                   listings, bays, search
    bookings/                  reservations, rules, jobs
    payments/                  gateway (sandbox), manual wallets, refunds, ledger, payouts
    maintenance/               tickets, technician workflow, bay outages
    notifications/             in-app, Socket.IO gateway, email queue
    admin/                     overview, user management, audit log
test/                          e2e suites and helpers
```
