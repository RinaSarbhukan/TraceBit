# PingPilot: API Specification

**Version:** 1.0 | **Owner:** Aditya | **Status:** Draft | **Companion to:** PingPilot PRD and Technical Design Document

## 1. Conventions

| Item | Rule |
| --- | --- |
| Base URL | `/api`; webhooks under `/webhooks`; health at `/health` |
| Auth | `Authorization: Bearer <Clerk session token>` on every `/api` route |
| Format | JSON requests and responses (`Content-Type: application/json`), except the SSE and PDF endpoints |
| IDs | MongoDB ObjectId strings |
| Dates | ISO 8601 UTC, for example `2026-12-12T10:30:00Z` |
| Ownership | Every resource is scoped to the signed-in user; another user's resource returns `404` |
| Pagination | `?limit=20&cursor=<id>`; list responses return `{ "items": [], "nextCursor": null }` |
| Versioning | None in v1; a breaking change gets a `/api/v2` prefix |

All errors use one shape:

```json
{ "error": { "code": "BLOCKED_TARGET", "message": "Target resolves to a private address." } }
```

## 2. Error codes

| HTTP | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Body or query failed schema validation; `error.details` lists the fields |
| 400 | `BLOCKED_TARGET` | URL failed the SSRF check (private address, bad protocol, too many redirects) |
| 400 | `LIMIT_EXCEEDED` | A plan limit was exceeded (virtual users, duration, monitor count, interval) |
| 401 | `UNAUTHENTICATED` | Missing or invalid Clerk token |
| 403 | `DOMAIN_NOT_VERIFIED` | Monitor or load test targets a domain the user has not verified |
| 404 | `NOT_FOUND` | Resource missing or owned by someone else |
| 409 | `TEST_ALREADY_RUNNING` | The user already has a running load test |
| 429 | `RATE_LIMITED` | Route rate limit hit; `Retry-After` header set |
| 429 | `AI_QUOTA_EXCEEDED` | Daily AI quota used up |
| 502 | `UPSTREAM_ERROR` | The target could not be reached (DNS, connection reset) |
| 502 | `AI_INVALID_OUTPUT` | Model output failed validation after one retry |
| 503 | `AI_UNAVAILABLE` | AI provider down or rate limited |
| 504 | `UPSTREAM_TIMEOUT` | The target did not respond within the timeout |
| 500 | `INTERNAL` | Unexpected server error |

## 3. Shared objects

**Request object**

```json
{
  "name": "Get users",
  "method": "GET",
  "url": "{{baseUrl}}/users",
  "headers": [{ "key": "Accept", "value": "application/json", "enabled": true }],
  "params": [{ "key": "page", "value": "1", "enabled": true }],
  "body": { "type": "none", "content": "" },
  "auth": { "type": "bearer", "token": "{{token}}" },
  "assertions": [{ "type": "status_equals", "value": 200 }]
}
```

| Field | Allowed values |
| --- | --- |
| `method` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS` |
| `body.type` | `none`, `json`, `text`, `form` |
| `auth.type` | `none`, `bearer` (`token`), `basic` (`username`, `password`), `apikey` (`key`, `value`, `in` set to `header` or `query`) |

**Assertion types**

| Type | Fields | Passes when |
| --- | --- | --- |
| `status_equals` | `value` | Status code equals value |
| `json_path_equals` | `path`, `value` | Value at the JSON path equals value |
| `json_path_exists` | `path` | JSON path exists |
| `header_equals` | `name`, `value` | Response header equals value |
| `body_contains` | `value` | Body contains the text |
| `response_time_lt` | `value` (ms) | Total time is below value |

## 4. Health and current user

| Method | Path | Auth | Response |
| --- | --- | --- | --- |
| GET | `/health` | No | `{ "status": "ok", "db": "up", "scheduler": "running" }` |
| GET | `/api/me` | Yes | `{ "id", "email", "createdAt", "limits": { "maxMonitors", "minIntervalSec", "maxVus", "maxTestSec", "aiDailyLimit" } }` |

## 5. Proxy

**POST `/api/proxy/send`** executes a request server-side.

Request:

```json
{
  "request": { "method": "GET", "url": "{{baseUrl}}/users", "headers": [], "params": [], "body": { "type": "none" }, "auth": { "type": "none" }, "assertions": [{ "type": "status_equals", "value": 200 }] },
  "environmentId": "665f1c..."
}
```

Response `200`:

```json
{
  "status": 200,
  "statusText": "OK",
  "headers": { "content-type": "application/json" },
  "body": "{\"users\":[]}",
  "bodyEncoding": "utf8",
  "truncated": false,
  "sizeBytes": 12,
  "timing": { "totalMs": 148 },
  "resolvedUrl": "https://api.example.com/users?page=1",
  "assertionResults": [{ "type": "status_equals", "passed": true, "actual": 200 }]
}
```

Notes: a target that responds with `4xx` or `5xx` still returns `200` from this route, with the target's status inside the body. Binary bodies return `bodyEncoding: "base64"`. Errors: `BLOCKED_TARGET`, `UPSTREAM_TIMEOUT`, `UPSTREAM_ERROR`, `VALIDATION_ERROR`. Limits: 15 s timeout, 5 MB body, 5 redirects.

## 6. Collections and history

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/collections` |  | List of `{ id, name, source, requestCount, updatedAt }` |
| POST | `/api/collections` | `{ name }` | `201` collection |
| GET | `/api/collections/:id` |  | Collection with `requests[]` |
| PUT | `/api/collections/:id` | `{ name }` | Updated collection |
| DELETE | `/api/collections/:id` |  | `204` |
| POST | `/api/collections/:id/requests` | Request object | `201` request with `id` |
| PUT | `/api/collections/:id/requests/:requestId` | Request object | Updated request |
| DELETE | `/api/collections/:id/requests/:requestId` |  | `204` |
| POST | `/api/collections/import` | Postman v2.1 collection JSON | `201` collection |
| GET | `/api/collections/:id/export` |  | Postman v2.1 JSON download |
| GET | `/api/history` |  | Last 50 sent requests with status and time |
| DELETE | `/api/history` |  | `204` |

`source` is `manual`, `detected`, or `imported`.

## 7. Environments

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/environments` |  | List of environments |
| POST | `/api/environments` | `{ name, variables: [{ key, value, secret }] }` | `201` environment |
| PUT | `/api/environments/:id` | Same as create | Updated environment |
| DELETE | `/api/environments/:id` |  | `204` |

Values of variables marked `secret: true` are encrypted at rest and returned masked as `"********"`. Sending the mask back on update keeps the stored value.

## 8. Endpoint detection

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| POST | `/api/detect` | `{ url, useAi?: boolean }` | `202 { id, status: "detecting" }` |
| GET | `/api/detect/:id` |  | Job status and result |

Completed job:

```json
{
  "id": "6660aa...",
  "status": "ready",
  "collectionId": "6660ab...",
  "endpoints": [
    { "method": "GET", "path": "/api/users/:id", "source": "openapi", "confidence": "high" },
    { "method": "GET", "path": "/api/orders", "source": "js", "confidence": "medium" }
  ],
  "error": null
}
```

`status` is `detecting`, `ready`, or `failed`. `source` is `openapi`, `html`, `js`, or `ai`. Only `GET` endpoints are created as runnable; other methods are listed as unverified. Poll every 2 seconds; jobs finish within 30 seconds.

## 9. Domains

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/domains` |  | List of verified and pending domains |
| POST | `/api/domains` | `{ domain }` | `201` with the verification instructions below |
| POST | `/api/domains/:id/verify` |  | `{ status: "verified" }` or `{ status: "pending", reason }` |
| DELETE | `/api/domains/:id` |  | `204` |

```json
{
  "id": "6661bb...",
  "domain": "example.com",
  "status": "pending",
  "txtHost": "_pingpilot.example.com",
  "txtValue": "pingpilot-verify=9f3a...",
  "wellKnownPath": "/.well-known/pingpilot.txt"
}
```

Verification passes if either the TXT record or the well-known file contains the token.

## 10. Monitors

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/monitors` | List monitors with current status |
| POST | `/api/monitors` | Create a monitor |
| GET | `/api/monitors/:id` | One monitor |
| PUT | `/api/monitors/:id` | Update a monitor |
| DELETE | `/api/monitors/:id` | Delete a monitor and its results |
| POST | `/api/monitors/:id/pause` | Set `active` to false |
| POST | `/api/monitors/:id/resume` | Set `active` to true and schedule now |
| GET | `/api/monitors/:id/results` | Paged check results (`from`, `to`, `limit`, `cursor`) |
| GET | `/api/monitors/:id/incidents` | Paged incidents |
| GET | `/api/monitors/:id/stats` | Uptime and latency for `range` of `24h`, `7d`, or `30d` |

Create request:

```json
{
  "name": "Users API",
  "url": "https://api.example.com/health",
  "method": "GET",
  "headers": [],
  "expectedStatus": 200,
  "timeoutMs": 10000,
  "intervalSec": 300,
  "alertEmail": "me@example.com"
}
```

Response `201`:

```json
{
  "id": "6662cc...",
  "status": "pending",
  "active": true,
  "nextRunAt": "2026-12-12T10:35:00Z",
  "consecutiveFailures": 0
}
```

`status` is `pending`, `up`, or `down`. Stats response:

```json
{ "range": "24h", "uptimePct": 99.65, "avgLatencyMs": 182, "p95LatencyMs": 410, "checks": 288, "failures": 1 }
```

Rules: `intervalSec` minimum 60 and `timeoutMs` maximum 30000 (v1 defaults, configurable). The domain must be verified (`DOMAIN_NOT_VERIFIED`). Plan limits return `LIMIT_EXCEEDED`.

## 11. Load tests

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/loadtests` | Start a test |
| GET | `/api/loadtests` | Paged run history |
| GET | `/api/loadtests/:id` | Config, status, summary, timeline |
| GET | `/api/loadtests/:id/stream` | Live metrics over Server-Sent Events |
| POST | `/api/loadtests/:id/kill` | Stop a running test |
| GET | `/api/loadtests/:id/report.pdf` | PDF report of a finished test |

Start request:

```json
{
  "name": "Health endpoint, 20 users",
  "target": { "method": "GET", "url": "https://api.example.com/health", "headers": [], "body": { "type": "none" } },
  "users": 20,
  "durationSec": 30,
  "rampUpSec": 5,
  "thinkTimeMs": 200
}
```

`target` can be replaced by `requestId` to reuse a saved request. Limits (v1): `users` 1 to 50, `durationSec` 5 to 60, `rampUpSec` 0 to 30, one running test per user. Response `201`: `{ "id": "6663dd...", "status": "running", "startedAt": "..." }`.

SSE stream (`Content-Type: text/event-stream`), one `snapshot` event per second and a final `done` event:

```
event: snapshot
data: {"t":12,"activeUsers":20,"requests":2310,"rps":196,"errors":4,"avgMs":101,"p95Ms":240,"p99Ms":390}

event: done
data: {"status":"completed"}
```

Final summary on `GET /api/loadtests/:id`:

```json
{
  "status": "completed",
  "summary": {
    "requests": 5890, "rps": 196, "errorRate": 0.004,
    "avgMs": 101, "p50Ms": 92, "p95Ms": 240, "p99Ms": 390,
    "statusCodes": { "200": 5866, "500": 24 }
  },
  "timeline": [{ "t": 1, "rps": 40, "p95Ms": 120, "errors": 0 }]
}
```

`status` is `running`, `completed`, `killed`, or `failed`. Errors: `DOMAIN_NOT_VERIFIED`, `TEST_ALREADY_RUNNING`, `LIMIT_EXCEEDED`.

## 12. AI

All AI routes return suggestions only; nothing is saved or run until the client sends a normal create or send call.

| Method | Path | Request | Response |
| --- | --- | --- | --- |
| POST | `/api/ai/request` | `{ prompt, environmentId? }` | `{ suggestion: { method, url, headers, body } }` |
| POST | `/api/ai/assertions` | `{ response: { status, headers, body, timingMs } }` | `{ assertions: [ ... ] }` using the assertion types above |
| POST | `/api/ai/explain` | `{ status, headers, bodyExcerpt, url? }` | `{ cause, fix }` |
| POST | `/api/ai/analyze` | `{ type: "incident" or "loadtest", id }` | `{ summary }` for incidents, `{ findings: [ ... ] }` for load tests |
| GET | `/api/ai/usage` |  | `{ used, limit, resetsAt }` |

Example:

```json
POST /api/ai/request
{ "prompt": "POST a new user with name and email", "environmentId": "665f1c..." }

200
{ "suggestion": { "method": "POST", "url": "{{baseUrl}}/users", "headers": [{ "key": "Content-Type", "value": "application/json", "enabled": true }], "body": { "type": "json", "content": "{\"name\":\"\",\"email\":\"\"}" } } }
```

Errors: `AI_QUOTA_EXCEEDED`, `AI_INVALID_OUTPUT`, `AI_UNAVAILABLE`. Auth headers and secret values are stripped from inputs before they reach the model.

## 13. Webhooks

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| POST | `/webhooks/clerk` | Svix signature headers (`svix-id`, `svix-timestamp`, `svix-signature`) | `user.created` creates the user; `user.deleted` deletes the user and their data; returns `200` |

Invalid signatures return `400`.

## 14. Rate limits

| Route group | Limit per user |
| --- | --- |
| `/api/proxy/send` | 60 per minute |
| `/api/detect` | 10 per hour |
| `/api/ai/*` | 20 per minute, plus the daily quota |
| `/api/loadtests` (start) | 5 per hour |
| All other `/api` routes | 300 per minute |

Limited responses return `429` with `Retry-After` in seconds.

## 15. Implementation notes

- The History routes need a `history` collection (userId, request summary, status, createdAt, TTL 30 days), which is not yet in the Technical Design Document.
- Add Zod schemas for every body above and reuse them for client-side validation.
- Publish this spec as an OpenAPI 3.1 file once routes stabilize, so PingPilot can also import its own API.
