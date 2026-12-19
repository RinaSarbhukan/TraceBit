# Tracebit: Database Schema

**Version:** 1.0 | **Owner:** Aditya | **Status:** Draft | **Companion to:** Tracebit PRD, Technical Design Document, and API Specification

## 1. Overview

Tracebit stores all data in MongoDB Atlas, accessed through the MongoDB Node.js driver. The running server uses the native driver (not Mongoose). There are 12 collections. Every user-owned document carries `userId` (the Clerk user id string), and every query filters by it.

**Decisions**

- Requests are embedded in their collection document (capped at 200 requests per collection) so one read loads a whole collection.
- Check results are stored one per document with a 30-day TTL; percentiles are computed from them on read.
- Load test timelines are embedded in the test document (at most 60 points).
- Secrets (environment values, literal auth tokens) are encrypted with AES-256-GCM before saving.
- Conventions: collection names are lowercase plural, fields are camelCase, dates are UTC `Date` values, and timestamps (`createdAt`, `updatedAt`) come from Mongoose.

## 2. Collections at a glance

| Collection | Purpose | Owner field | Retention |
| --- | --- | --- | --- |
| `users` | Synced Clerk users | `clerkId` | Until user deleted |
| `collections` | Request collections with embedded requests | `userId` | Until deleted |
| `environments` | Variable sets | `userId` | Until deleted |
| `history` | Recently sent requests | `userId` | TTL 30 days |
| `detectjobs` | Endpoint detection jobs | `userId` | TTL 7 days |
| `verifieddomains` | Domain ownership records | `userId` | Until deleted |
| `monitors` | Uptime monitors | `userId` | Until deleted |
| `checkresults` | One document per monitor check | `userId` | TTL 30 days |
| `incidents` | Down periods per monitor | `userId` | Until monitor deleted |
| `loadtests` | Load test config, summary, timeline | `userId` | Until deleted |
| `aiusage` | Daily AI counters | `userId` | TTL 90 days |
| `aicache` | Cached AI responses | `userId` | TTL 24 hours |

## 3. Relationships

| Parent | Child | Link | On parent delete |
| --- | --- | --- | --- |
| `users` | Every other collection | `userId` | Delete all of the user's documents (Clerk `user.deleted` webhook) |
| `collections` | `detectjobs` | `detectjobs.collectionId` | Keep the job; set `collectionId` to null |
| `monitors` | `checkresults`, `incidents` | `monitorId` | Delete children |
| `verifieddomains` | `monitors`, `loadtests` | Matched by hostname | Pause the user's monitors on that domain; block new load tests |
| `collections.requests` | `loadtests` | `requestId` (optional) | Load test keeps its own copy of the target |

## 4. Collection definitions

### 4.1 `users`

| Field | Type | Notes |
| --- | --- | --- |
| `clerkId` | String | Required, unique |
| `email` | String | Required |
| `createdAt`, `updatedAt` | Date | Automatic |

Index: unique `{ clerkId: 1 }`.

### 4.2 `collections`

| Field | Type | Notes |
| --- | --- | --- |
| `userId` | String | Required |
| `name` | String | Required, max 100 characters |
| `source` | String | `manual`, `detected`, or `imported` |
| `requests` | Array of request subdocuments | Max 200 |
| `createdAt`, `updatedAt` | Date | Automatic |

**Request subdocument**

| Field | Type | Notes |
| --- | --- | --- |
| `_id` | ObjectId | Used as `requestId` in the API |
| `name` | String |  |
| `method` | String | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS` |
| `url` | String | May contain `{{variables}}` |
| `headers`, `params` | Array of `{ key, value, enabled }` |  |
| `body` | `{ type, content }` | `type` is `none`, `json`, `text`, or `form`; content max 1 MB |
| `auth` | `{ type, token, username, password, key, value, in }` | Literal secrets stored encrypted |
| `assertions` | Array of `{ type, path, name, value }` | Types listed in the API Specification |
| `order` | Number | Position in the collection |

Index: `{ userId: 1, updatedAt: -1 }`.

### 4.3 `environments`

| Field | Type | Notes |
| --- | --- | --- |
| `userId` | String | Required |
| `name` | String | Required |
| `variables` | Array of `{ key, value, secret }` | When `secret` is true, `value` holds `enc:v1:<iv>:<tag>:<ciphertext>` |

Index: `{ userId: 1, name: 1 }`, unique. Max 100 variables per environment.

### 4.4 `history`

| Field | Type | Notes |
| --- | --- | --- |
| `userId` | String | Required |
| `method`, `url` | String | URL stored with variables unresolved |
| `status` | Number | Response status, or 0 on network error |
| `durationMs` | Number |  |
| `createdAt` | Date | TTL field |

Indexes: `{ userId: 1, createdAt: -1 }`; TTL `{ createdAt: 1 }` with 30 days. Request and response bodies are never stored.

### 4.5 `detectjobs`

| Field | Type | Notes |
| --- | --- | --- |
| `userId` | String | Required |
| `url` | String | Site being scanned |
| `useAi` | Boolean |  |
| `status` | String | `detecting`, `ready`, or `failed` |
| `endpoints` | Array of `{ method, path, source, confidence }` |  |
| `collectionId` | ObjectId | Set when the job finishes |
| `error` | String | Null unless failed |

Indexes: `{ userId: 1, createdAt: -1 }`; TTL `{ createdAt: 1 }` with 7 days.

### 4.6 `verifieddomains`

| Field | Type | Notes |
| --- | --- | --- |
| `userId` | String | Required |
| `domain` | String | Lowercase hostname, no scheme or path |
| `token` | String | Random 32-byte hex |
| `status` | String | `pending` or `verified` |
| `method` | String | `dns` or `file`, set on success |
| `verifiedAt` | Date |  |

Index: unique `{ userId: 1, domain: 1 }`.

### 4.7 `monitors`

| Field | Type | Notes |
| --- | --- | --- |
| `userId` | String | Required |
| `name`, `url` | String |  |
| `method` | String | Default `GET` |
| `headers` | Array of `{ key, value }` | Values encrypted if marked secret |
| `expectedStatus` | Number | Default 200 |
| `timeoutMs` | Number | Default 10000, max 30000 |
| `intervalSec` | Number | Minimum 60 |
| `alertEmail` | String |  |
| `active` | Boolean | Default true |
| `status` | String | `pending`, `up`, or `down` |
| `nextRunAt` | Date | When the next check is due |
| `lockedUntil` | Date | Default `new Date(0)`; claim lock for the scheduler |
| `consecutiveFailures` | Number | Default 0; 3 opens an incident |
| `openIncidentId` | ObjectId | Null when up |
| `lastCheckedAt`, `lastLatencyMs` | Date, Number | For the list view |
| `lastAlertAt` | Date | Alert cooldown |

Indexes: `{ active: 1, nextRunAt: 1, lockedUntil: 1 }` (scheduler claim query); `{ userId: 1, createdAt: -1 }`.

### 4.8 `checkresults`

| Field | Type | Notes |
| --- | --- | --- |
| `monitorId` | ObjectId | Required |
| `userId` | String | Required |
| `ok` | Boolean | Status matched and no error |
| `statusCode` | Number | Null on network error |
| `latencyMs` | Number |  |
| `error` | String | Timeout, DNS, TLS, or similar |
| `checkedAt` | Date | TTL field |

Indexes: `{ monitorId: 1, checkedAt: -1 }`; TTL `{ checkedAt: 1 }` with 30 days. A monitor checked every minute stores about 43,000 results in 30 days, so the free Atlas tier suits roughly 10 such monitors.

### 4.9 `incidents`

| Field | Type | Notes |
| --- | --- | --- |
| `monitorId` | ObjectId | Required |
| `userId` | String | Required |
| `isOpen` | Boolean | True until resolved |
| `startedAt`, `resolvedAt` | Date |  |
| `failureCount` | Number | Checks failed during the incident |
| `lastError` | String |  |
| `downEmailSentAt`, `recoveryEmailSentAt` | Date | Prevents duplicate emails |
| `aiSummary` | String | Optional, from the AI module |

Indexes: `{ monitorId: 1, startedAt: -1 }`; unique partial `{ monitorId: 1 }` where `isOpen` is true, which guarantees one open incident per monitor.

### 4.10 `loadtests`

| Field | Type | Notes |
| --- | --- | --- |
| `userId` | String | Required |
| `name` | String |  |
| `target` | `{ method, url, headers, body }` | Copy taken at start |
| `requestId` | ObjectId | Optional source request |
| `users`, `durationSec`, `rampUpSec`, `thinkTimeMs` | Number | Validated against limits |
| `status` | String | `running`, `completed`, `killed`, or `failed` |
| `startedAt`, `finishedAt` | Date |  |
| `summary` | Object | `requests`, `rps`, `errorRate`, `avgMs`, `p50Ms`, `p95Ms`, `p99Ms`, `statusCodes` |
| `timeline` | Array of `{ t, rps, p95Ms, errors }` | One point per second, max 60 |
| `error` | String | Set when failed |
| `aiAnalysis` | Object | Optional findings from the AI module |

Indexes: `{ userId: 1, createdAt: -1 }`; unique partial `{ userId: 1 }` where `status` is `running`, which enforces one running test per user. On server start, any test still marked `running` is set to `failed`.

### 4.11 `aiusage`

| Field | Type | Notes |
| --- | --- | --- |
| `userId` | String | Required |
| `day` | String | UTC date, `YYYY-MM-DD` |
| `count` | Number | Calls made that day |
| `tokens` | Number | Total tokens reported by the provider |
| `byFeature` | Object | Counts per feature name |
| `expireAt` | Date | TTL field, 90 days after creation |

Index: unique `{ userId: 1, day: 1 }`. Updated with an atomic `$inc` upsert; the quota check reads `count` before each call.

### 4.12 `aicache`

| Field | Type | Notes |
| --- | --- | --- |
| `key` | String | `sha256(userId + feature + sanitized input)` |
| `userId` | String | Required |
| `response` | Object | Validated model output |
| `createdAt` | Date | TTL field |

Indexes: unique `{ key: 1 }`; TTL `{ createdAt: 1 }` with 24 hours. Including `userId` in the key prevents one user from reading another user's cached output.

## 5. Mongoose sketches (illustrative)

These sketches describe the intended model constraints; the current server enforces the applicable indexes through the native MongoDB driver.

```js
const monitorSchema = new Schema({
  userId: { type: String, required: true },
  name: String,
  url: { type: String, required: true },
  method: { type: String, default: 'GET' },
  expectedStatus: { type: Number, default: 200 },
  timeoutMs: { type: Number, default: 10000, max: 30000 },
  intervalSec: { type: Number, default: 300, min: 60 },
  active: { type: Boolean, default: true },
  status: { type: String, enum: ['pending', 'up', 'down'], default: 'pending' },
  nextRunAt: { type: Date, default: Date.now },
  lockedUntil: { type: Date, default: () => new Date(0) },
  consecutiveFailures: { type: Number, default: 0 },
  openIncidentId: { type: Schema.Types.ObjectId, default: null }
}, { timestamps: true });

monitorSchema.index({ active: 1, nextRunAt: 1, lockedUntil: 1 });
monitorSchema.index({ userId: 1, createdAt: -1 });
```

```js
const checkResultSchema = new Schema({
  monitorId: { type: Schema.Types.ObjectId, required: true },
  userId: { type: String, required: true },
  ok: Boolean,
  statusCode: Number,
  latencyMs: Number,
  error: String,
  checkedAt: { type: Date, default: Date.now }
});

checkResultSchema.index({ monitorId: 1, checkedAt: -1 });
checkResultSchema.index({ checkedAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });
```

```js
incidentSchema.index(
  { monitorId: 1 },
  { unique: true, partialFilterExpression: { isOpen: true } }
);

loadTestSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { status: 'running' } }
);
```

## 6. Key queries

| Use | Query |
| --- | --- |
| Scheduler claim | `findOneAndUpdate({ active: true, nextRunAt: { $lte: now }, lockedUntil: { $lt: now } }, { $set: { lockedUntil } }, { sort: { nextRunAt: 1 } })` |
| Uptime for a range | Count `ok` versus total in `checkresults` where `monitorId` matches and `checkedAt` is in range |
| Latency percentiles | Aggregate `latencyMs` in range, sort, and pick the 95th percentile index |
| Collection list | Find by `userId`, project `name`, `source`, `updatedAt`, and `{ $size: '$requests' }` |
| AI quota check | Find `aiusage` by `{ userId, day }` and compare `count` to `AI_DAILY_LIMIT` |

## 7. Data protection

- **Encryption:** `ENCRYPTION_KEY` (32 bytes) encrypts secret environment values, literal auth secrets, and secret monitor headers. Each value gets a random 12-byte IV; the stored string is `enc:v1:<iv>:<tag>:<ciphertext>`. The `v1` prefix allows key rotation later.
- **Masking:** API responses return `********` for encrypted values; only the proxy and monitor runner decrypt them in memory.
- **No body storage:** `history` and `checkresults` never keep request or response bodies.
- **Scoping:** every service function takes `userId` and adds it to the query filter.
- **Account deletion:** the Clerk `user.deleted` webhook runs a deleteMany by `userId` across all collections.
- **Atlas:** IP allowlist for the host, a database user limited to this database, and backups enabled where the plan allows.

## 8. Capacity and migration notes

- Free Atlas tier gives 512 MB. Check results are the largest collection; the 30-day TTL and the plan limits on monitors and intervals keep it in range.
- If collections grow past a few hundred requests each, move `requests` to their own collection keyed by `collectionId`; the API shape does not change.
- If check volume grows, switch `checkresults` to a MongoDB time-series collection with `monitorId` as the meta field.
- Create indexes through Mongoose `autoIndex` in development and through a one-time migration script in production.
- This schema adds a `history` collection, `detectjobs`, and `aicache`, and defines `aiusage` as one counter document per user per day. The Technical Design Document should be updated to match.
