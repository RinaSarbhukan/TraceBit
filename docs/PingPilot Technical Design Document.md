# PingPilot: Technical Design Document

**Version:** 1.0 | **Owner:** Aditya | **Status:** Draft | **Companion to:** PingPilot PRD

## 1. Purpose and scope

This document defines how PingPilot is built: architecture, modules, data design, and the key algorithms for the API tester, endpoint monitoring, virtual users, and AI features. Endpoint-level request and response shapes live in the separate API Specification.

**Design principles**

- Simple first: one deployable backend, MongoDB only, no Redis.
- Safe by default: every outbound request passes the same SSRF guard.
- Replaceable parts: scheduler, load runner, and AI provider sit behind small interfaces.

## 2. Architecture

| Component | Tech | Responsibility |
| --- | --- | --- |
| Web client | React, Monaco, Recharts | UI for tester, monitors, load tests, AI helpers |
| API server | Node.js, Express | REST API, auth, proxy, detection, AI module |
| Scheduler | Node loop inside the server process (flag-enabled) | Runs due monitor checks |
| Load runner | `worker_threads` inside the server process | Runs virtual users and aggregates metrics |
| Database | MongoDB Atlas | All persistent data |
| Auth | Clerk | Login, sessions, session JWTs |
| Email | Resend | Down, recovery, and report emails |
| AI | Groq API (free tier) | Request, assertion, and summary generation |

**Process model (v1):** one backend deployable. The scheduler and load runner start through env flags (`ENABLE_SCHEDULER`, `ENABLE_LOADRUNNER`), so they can move to a separate worker service later without code changes. Live load metrics are streamed from memory by SSE; if the runner is split out, switch the stream to read from MongoDB.

**Typical request flow:** browser sends request with Clerk token, Express verifies it, the proxy module validates the target URL, sends the request, and returns status, headers, body, and timing.

## 3. Repository structure

```
pingpilot/
  client/
    src/features/{tester,monitors,loadtests,ai}
    src/components, src/lib/api.js
  server/
    src/app.js, src/server.js
    src/config/        env validation, db connection
    src/middleware/    auth, rateLimit, errorHandler, validate
    src/modules/
      proxy/ collections/ detect/ monitors/
      loadtests/ ai/ domains/ webhooks/
    src/jobs/          scheduler.js, loadRunner.js, worker.js
    src/utils/         ssrf.js, normalizePath.js, stats.js
```

Each module has `routes.js`, `controller.js`, `service.js`, `model.js`, and a Zod `schema.js`.

## 4. Authentication and users

- Client uses Clerk components; every API call sends the Clerk session token.
- Server uses `clerkMiddleware()` globally and `requireAuth()` on all `/api` routes; `getAuth(req).userId` scopes every query.
- A Clerk webhook (`user.created`, `user.deleted`) syncs users into MongoDB. The webhook route verifies the Svix signature and is the only unauthenticated route besides `/health`.
- Every document stores `userId`; services never query without it.
- Authorization rule: a user can only read or write documents where `userId` matches.

## 5. Request proxy and SSRF protection

The proxy executes user requests server-side. It is the highest-risk module.

**Pipeline:** validate input (Zod) → resolve variables (`{{baseUrl}}`) → SSRF check → send with `undici` → cap body size → return result.

```js
import dns from 'node:dns/promises';
import ipaddr from 'ipaddr.js';

export async function assertPublicUrl(raw) {
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Bad protocol');
  const addrs = await dns.lookup(url.hostname, { all: true });
  for (const { address } of addrs) {
    if (ipaddr.parse(address).range() !== 'unicast') throw new Error('Blocked address');
  }
  return addrs[0].address; // connect to this IP to prevent DNS rebinding
}
```

**Rules**

- Allow only `http` and `https`; block any address whose range is not public unicast (loopback, private, link-local, multicast, IPv4-mapped IPv6).
- Resolve DNS once and connect to that IP with the original `Host` header, so a second lookup cannot rebind to an internal address.
- Follow redirects manually, up to 5, re-running the check on every hop.
- Timeout 15 seconds, response body capped at 5 MB (truncate and flag it).
- Strip the user's Clerk token and cookies; never forward server headers.
- Per-user rate limit on the proxy route (for example 60 requests per minute).

## 6. Endpoint auto-detection

**Input:** a website URL. **Output:** a collection of GET requests with source and confidence.

| Step | Method | Confidence |
| --- | --- | --- |
| 1 | Probe `/openapi.json`, `/swagger.json`, `/v3/api-docs`, `/api-docs` and import paths | High |
| 2 | Fetch HTML; collect `<script src>` URLs (same origin, max 20 files, 2 MB each) | n/a |
| 3 | Regex JS for string paths matching `/api/...`, `/v1/...`, and `fetch(` or `axios.` calls | Medium |
| 4 | Normalize (`/users/123` becomes `/users/:id`), dedupe by method and path | n/a |
| 5 | Optional AI step: group, name, and guess schemas; labeled AI-suggested | Low |

**Rules:** all fetches go through the SSRF guard; the whole job has a 30-second budget; only GET endpoints are saved as runnable, and other methods are saved as unverified. Detection runs as a request-time job with status stored on the collection (`detecting`, `ready`, `failed`).

## 7. Monitoring scheduler

**Loop:** every 5 seconds, claim due monitors one at a time so two instances can never run the same monitor.

```js
const now = new Date();
const m = await Monitor.findOneAndUpdate(
  { active: true, nextRunAt: { $lte: now }, lockedUntil: { $lt: now } },
  { $set: { lockedUntil: new Date(now.getTime() + 30000) } },
  { sort: { nextRunAt: 1 }, returnDocument: 'after' }
);
```

`lockedUntil` defaults to `new Date(0)` so new monitors match the query. Claimed monitors run through a concurrency limiter (`p-limit`, 20 at a time).

**After each check**

1. Save a `CheckResult` (status, latency, statusCode, error).
2. Set `nextRunAt = now + interval` and clear `lockedUntil`.
3. Update `consecutiveFailures`; at 3 failures open an `Incident` and send one down email through Resend.
4. On the first success after an incident, close it and send one recovery email.

**Recovery on restart:** nothing in memory is required; the loop re-queries MongoDB, and expired locks free stuck monitors automatically.

**Domain verification:** user adds a TXT record `_pingpilot.<domain>` or hosts `/.well-known/pingpilot.txt` with a generated token. Monitors and load tests require a verified domain.

## 8. Virtual users (load runner)

**Flow:** user starts a test, server validates caps and domain, creates a `LoadTest` document, spawns workers, streams metrics, and stores the final summary.

- **Workers:** up to 4 `worker_threads`; virtual users are split evenly across them. Each virtual user runs an async loop: send request, record latency, wait think time, repeat until the deadline.
- **Ramp-up:** virtual users start staggered across the ramp-up period.
- **HTTP client:** `undici` with a shared connection pool per worker.
- **Metrics:** each worker posts a 1-second snapshot (count, errors, a latency histogram) to the main thread, which merges them. Percentiles (p50, p95, p99) are computed from merged histogram buckets, so raw latencies are never stored.
- **Live view:** SSE endpoint `/api/loadtests/:id/stream` emits one snapshot per second.
- **Stop conditions:** duration reached, user presses kill (`worker.terminate()`), or error rate above 90% for 10 seconds.
- **Hard caps (v1):** 50 virtual users, 60 seconds, one running test per user, target must be a verified domain.
- **Result:** summary (requests, RPS, avg, p95, p99, error rate, status code counts) plus a per-second timeline saved in the `LoadTest` document.

## 9. AI module

All AI runs on the backend in `modules/ai` behind one function, `generateJson({ task, input, schema })`, so the provider can change without touching features.

```js
const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + process.env.GROQ_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    model: process.env.GROQ_MODEL,
    response_format: { type: 'json_object' },
    messages
  })
});
```

**Features and tasks**

| Feature | Input sent to model | Output (validated with Zod) |
| --- | --- | --- |
| Natural language to request | User text, active environment variable names | method, url, headers, body |
| Assertion generator | Trimmed response sample (first 2 KB, values masked for keys like token or password) | assertions\[\] |
| Error explainer | Status, headers (secrets removed), short body excerpt | cause, fix |
| Incident summary | Last 20 check results around the incident | summary text |
| Load result analysis | Summary metrics and timeline | findings\[\] |

**Controls**

- Strip `Authorization`, `Cookie`, API-key headers, and values of sensitive keys before every call.
- Invalid JSON or schema failure: retry once, then return a friendly error.
- Groq rate limit (HTTP 429): exponential backoff, then show a quota message.
- Per-user daily quota tracked in `AIUsage`; cache identical inputs by hash.
- AI output is only ever a suggestion; the user must approve before anything is saved or run.

## 10. Data model and indexes

| Collection | Key fields | Indexes |
| --- | --- | --- |
| `users` | clerkId, email | unique `clerkId` |
| `collections` | userId, name, source, requests\[\] | `userId` |
| `environments` | userId, name, variables | `userId` |
| `monitors` | userId, url, method, interval, expectedStatus, timeout, active, nextRunAt, lockedUntil, consecutiveFailures | `{active, nextRunAt, lockedUntil}`, `userId` |
| `checkresults` | monitorId, status, latencyMs, statusCode, checkedAt | `{monitorId, checkedAt: -1}`, TTL on `checkedAt` (30 days) |
| `incidents` | monitorId, startedAt, resolvedAt | `{monitorId, startedAt: -1}` |
| `loadtests` | userId, target, users, duration, rampUp, status, summary, timeline | `{userId, createdAt: -1}` |
| `verifieddomains` | userId, domain, token, verifiedAt | unique `{userId, domain}` |
| `aiusage` | userId, feature, tokens, day | `{userId, day}` |

Secrets stored in environments (tokens) are encrypted at rest with AES-256-GCM using a server key (`ENCRYPTION_KEY`).

## 11. API surface (summary)

| Area | Routes |
| --- | --- |
| Proxy | `POST /api/proxy/send` |
| Collections | `GET/POST /api/collections`, `PUT/DELETE /api/collections/:id` |
| Environments | `GET/POST /api/environments`, `PUT/DELETE /api/environments/:id` |
| Detection | `POST /api/detect`, `GET /api/detect/:id` |
| Monitors | `GET/POST /api/monitors`, `PUT/DELETE /api/monitors/:id`, `GET /api/monitors/:id/results` |
| Domains | `POST /api/domains`, `POST /api/domains/:id/verify` |
| Load tests | `POST /api/loadtests`, `GET /api/loadtests/:id`, `GET /api/loadtests/:id/stream`, `POST /api/loadtests/:id/kill` |
| AI | `POST /api/ai/request`, `/api/ai/assertions`, `/api/ai/explain`, `/api/ai/analyze` |
| Webhooks | `POST /webhooks/clerk` |
| Health | `GET /health` |

Responses use one error format: `{ error: { code, message } }`.

## 12. Configuration

| Variable | Purpose |
| --- | --- |
| `MONGO_URI` | MongoDB connection |
| `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `CLERK_WEBHOOK_SECRET` | Auth and webhook verification |
| `RESEND_API_KEY`, `ALERT_FROM_EMAIL` | Alert emails |
| `GROQ_API_KEY`, `GROQ_MODEL` | AI provider |
| `ENCRYPTION_KEY` | Encrypts stored secrets |
| `ENABLE_SCHEDULER`, `ENABLE_LOADRUNNER` | Process role flags |
| `AI_DAILY_LIMIT`, `MAX_VUS`, `MAX_TEST_SECONDS` | Limits |

The server validates all variables with Zod at startup and exits on missing values.

## 13. Cross-cutting concerns

- **Validation:** Zod schemas on every route; reject unknown fields.
- **Rate limiting:** `express-rate-limit` per user on proxy, detect, AI, and load test routes.
- **Logging:** `pino` structured logs with request ids; never log request bodies or tokens.
- **Security headers:** `helmet`; CORS limited to the client origin.
- **Errors:** central error handler; no stack traces to clients.
- **Frontend state:** React Query for server data, local state for the request builder.

## 14. Testing strategy

| Level | Tool | Focus |
| --- | --- | --- |
| Unit | Vitest or Jest | SSRF guard, path normalization, percentile math, variable resolution |
| Integration | Supertest with a test MongoDB | Auth scoping, proxy, monitor CRUD, claim logic |
| Scheduler | Two simulated instances | No monitor runs twice |
| Load runner | Local mock server | Metrics accuracy, kill switch, caps |
| AI | Mocked provider | Schema validation, secret stripping, quota |
| End to end | Playwright (optional) | Send request, save to collection, create monitor |

The SSRF guard needs a dedicated suite: localhost, `127.1`, decimal and hex IPs, `169.254.169.254`, IPv6 loopback, IPv4-mapped IPv6, and redirects to internal hosts.

## 15. Deployment

- **Client:** Vercel or Netlify.
- **Server:** Render or Railway as a long-running web service (the scheduler and load runner need a persistent process).
- **Database:** MongoDB Atlas free cluster with an IP allowlist.
- **CI:** GitHub Actions running lint and tests on every pull request.
- **Health check:** `/health` checks the database and scheduler heartbeat.
- **Free-tier note:** hosts that sleep when idle will pause the scheduler; use an always-on plan for monitoring.

## 16. Technical risks

| Risk | Mitigation |
| --- | --- |
| Free hosting sleeps and stops monitoring | Always-on instance, or an external ping to keep it awake during development |
| Load runner affects API latency | Cap workers, run on a separate service when traffic grows |
| Groq free-tier limits | Quotas, caching, backoff, and a graceful fallback with AI disabled |
| Auto-detect false positives | Confidence labels and a GET probe before marking an endpoint live |
| Large collections slow the UI | Store requests in a separate collection and paginate if collections grow |

## 17. Build order mapping

| PRD phase | Technical focus |
| --- | --- |
| 1.1 to 1.2 | Auth middleware, webhook, config, proxy with SSRF guard |
| 1.3 to 1.6 | Client features, collections and environments models, variable resolver, assertions |
| 1.7 to 1.8 | Detection pipeline, import and export |
| 2.1 to 2.7 | Monitor model, scheduler claim loop, incidents, Resend, domain verification |
| 3.1 to 3.7 | Runner, histogram metrics, SSE, kill switch, report export |
| 1.9 to 3.9 | AI module and its five tasks |
