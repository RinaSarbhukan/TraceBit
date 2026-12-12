# PingPilot: Product Requirements Document

**Version:** 1.0 | **Owner:** Aditya | **Status:** Draft

## 1. Overview

PingPilot is a web platform that lets developers **test APIs**, **monitor endpoint uptime**, and **simulate virtual users** from one place, with AI assistance for setup and for explaining results. The user enters a website URL, and PingPilot auto-detects its endpoints and turns them into a ready-to-use collection that feeds all three features.

## 2. Why we need it

**Problem**

- Developers use separate tools: Postman for testing, UptimeRobot for monitoring, k6 or JMeter for load testing. Each has its own setup, data, and learning curve.
- Creating test requests means manually copying endpoints from docs or browser dev tools.
- Small teams and students find load testing tools hard to set up.
- Most monitors only ping a homepage, not the real API endpoints.

**Opportunity**\
One request collection can drive all three: the endpoint you test is the same one you monitor and the same one you load test. Auto-detection removes the slowest step, which is manual setup.

## 3. Goals and non-goals

**Goals**

1. Send and inspect API requests with collections, environments, and assertions.
2. Auto-detect endpoints from a website URL.
3. Monitor endpoints on a schedule with alerts and uptime history.
4. Run basic load tests with virtual users and show latency and error metrics.
5. Be safe by default (no SSRF, no abuse for DoS).
6. Use AI to generate requests and assertions and to explain failures and results, always as suggestions the user approves.

**Non-goals (v1)**

- Team workspaces, roles, and billing
- Distributed or multi-region load generation
- Full scripting sandbox (pre-request and test scripts)
- GraphQL, WebSocket, and gRPC testing
- Mobile apps
- AI that runs or changes requests on its own, or custom model training

## 4. Target users

| User | Need |
| --- | --- |
| Solo or full-stack developer | Quickly test and debug APIs |
| Student or portfolio builder | Free, simple tool for demos |
| Small startup team | Cheap uptime monitoring plus basic load checks |

## 5. Tech stack and rationale

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | React, Monaco editor, Recharts | Rich editor for request bodies, simple charts for latency and uptime |
| Backend | Node.js, Express | Async I/O suits many outbound HTTP calls; matches the team's existing skills |
| Database | MongoDB (Atlas) | Flexible documents for requests, collections, and results; free hosted tier |
| Auth | Clerk, with JWT verification in Express | Hosted login, sessions, and social sign-in; Clerk's session JWT is verified on every API call, so no custom auth to maintain |
| Email | Resend | Simple API for downtime and recovery alerts, and for report emails |
| Scheduler | Mongo polling loop (`nextRunAt` plus atomic claim) | No Redis needed for v1; can migrate to Agenda or BullMQ later |
| Load runner | Node `worker_threads` | Keeps load generation off the API's main thread |
| Realtime | SSE or Socket.IO | Live load test metrics |
| AI | Groq API (free tier), called from a backend `/ai` module | Generates requests and assertions and explains failures; server-side only, so the key stays private and secrets can be stripped first |
| Hosting | Vercel/Netlify (frontend), Render/Railway (API and workers) | Workers need a long-running process, so no serverless for the backend |

## 6. Product scope and phases

Priority order: **Part 1 API Tester, then Part 2 Monitoring, then Part 3 Virtual Users.**

### Part 1: API Tester

**Why:** It is the core value and the foundation. Collections created here are reused by Parts 2 and 3.

| Phase | Deliverable |
| --- | --- |
| 1.1 | Project setup, Clerk login, user sync webhook into MongoDB |
| 1.2 | Server-side proxy endpoint with SSRF protection, timeout, and response size limit |
| 1.3 | Request builder UI (method, URL, params, headers, body, auth) and response viewer (status, time, size, headers, body) |
| 1.4 | Collections, folders, and request history |
| 1.5 | Environments and `{{variables}}` |
| 1.6 | Assertions: status code, JSON path value, response time |
| 1.7 | Endpoint auto-detection from a URL: probe `/openapi.json`, `/swagger.json`, `/api-docs`; otherwise parse HTML and JS for `/api/...` paths; GET only |
| 1.8 | Import and export of Postman collections |

**Outcome:** A user can paste a website URL, get a collection of detected endpoints, run them, and check responses with assertions.

### Part 2: Endpoint Monitoring

**Why:** Turns one-off tests into continuous checks, so users know when an endpoint breaks before their customers do.

| Phase | Deliverable |
| --- | --- |
| 2.1 | Monitor model and CRUD (URL or saved request, interval, expected status, timeout) |
| 2.2 | Scheduler loop that claims due monitors atomically |
| 2.3 | Check result storage with TTL cleanup |
| 2.4 | Dashboard: uptime %, latency chart, recent checks |
| 2.5 | Incident logic (N consecutive failures marks a monitor down) |
| 2.6 | Resend alerts for down and recovered, with cooldown |
| 2.7 | Domain ownership verification and plan limits (monitor count, minimum interval) |
| 2.8 | Public status page (optional) |

**Outcome:** Users get alerted by email within one check interval of an outage and can see uptime history.

### Part 3: Virtual Users (Traffic Generator)

**Why:** Lets users see how an endpoint behaves under concurrent load, without learning a separate load tool.

| Phase | Deliverable |
| --- | --- |
| 3.1 | Test config (target request, user count, duration, ramp-up) |
| 3.2 | Worker-thread runner with hard caps |
| 3.3 | Metrics: average, p95, p99 latency, requests per second, error rate |
| 3.4 | Live results in the UI |
| 3.5 | Run history and comparison between runs |
| 3.6 | Safety: verified domains only, per-user rate limits, kill switch |
| 3.7 | Report export (PDF) and email via Resend |

**Outcome:** Users can run a short load test on a verified endpoint and see latency percentiles and error rates.

### AI Features (cross-cutting)

**Why:** The slowest and most error-prone steps are writing requests, writing assertions, and interpreting results. AI removes that manual work and turns raw data into explanations. AI is built after Part 1 works, since it depends on a solid request model.

| Phase | Area | Deliverable |
| --- | --- | --- |
| 1.9 | API Tester | Natural language to request ("POST a new user with name and email" becomes a filled request); plain-language error explainer for 401, 500, and CORS failures |
| 1.10 | API Tester | Assertion generator: suggests status, JSON path, and type checks from a sample response |
| 1.11 | API Tester | AI-assisted endpoint detection: groups and names detected endpoints and guesses body schemas from JS code; marked "AI-suggested, unverified" |
| 2.9 | Monitoring | AI incident summaries in alert emails (what changed, when it started, likely cause) and a weekly health report via Resend |
| 2.10 | Monitoring | Latency anomaly detection: rolling average and standard deviation flag drift, AI explains it |
| 3.8 | Virtual Users | Scenario generator: a described user flow becomes a test config |
| 3.9 | Virtual Users | Result analysis: interprets p95 and p99, error spikes, and the estimated breaking point |

**Stack and design rules**

- Groq API (free tier) called from a backend `/ai` module only, never from the browser.
- Structured JSON output validated with a schema (Zod) before use.
- Per-user daily AI quota, caching by response hash, and trimmed samples to control cost; retry with backoff on Groq rate limits (HTTP 429) and show a clear message when the free quota is used up.
- Auth headers, tokens, and secrets are stripped before any data reaches the model.
- AI output is a suggestion the user approves; AI never auto-runs non-GET requests.

**Outcome:** Users go from a description or a URL to a working request, assertions, and a readable explanation of failures and load results with far less manual setup.

## 7. Functional requirements (summary)

- **FR1:** All endpoints require a valid Clerk session; all data is scoped by `userId`.
- **FR2:** Requests are executed server-side only, never from the browser.
- **FR3:** Auto-detection never sends non-GET requests; other methods are marked unverified.
- **FR4:** Monitors run at the configured interval with no duplicate runs across instances.
- **FR5:** Alerts send once per incident, plus one recovery notice.
- **FR6:** Load tests stop automatically at the configured duration or on manual kill.

## 8. Non-functional requirements

- **Security:** Block private and internal IPs (localhost, 10.x, 172.16-31.x, 192.168.x, 169.254.x) after DNS resolution; limit redirects; enforce timeouts and size caps.
- **Abuse prevention:** Domain ownership verification (DNS TXT or `/.well-known` file) is required before monitoring or load testing.
- **Performance:** API responds in under 300 ms for non-proxy routes; dashboards load in under 2 seconds.
- **Reliability:** Scheduler recovers after restart by re-querying `nextRunAt` from MongoDB.
- **Limits (v1 defaults):** Max 50 virtual users, 60-second tests, minimum 1-minute monitor interval.
- **AI:** Responses return within 10 seconds; per-user daily quota; auth headers and tokens stripped before any model call; output validated against a schema.

## 9. High-level architecture

1. React app calls the Express API with a Clerk token.
2. Express verifies the token, then routes to the proxy, collections, monitors, or load test modules.
3. A scheduler process polls MongoDB for due monitors, runs checks, and writes results.
4. A load runner spawns worker threads, aggregates metrics, and streams them to the UI.
5. Resend sends alert and report emails.
6. An `/ai` module calls the Groq API to generate requests and assertions and to summarize incidents and load results.

## 10. Core data models

- **User:** clerkId, email, createdAt
- **Collection:** userId, name, requests\[\], source (manual, detected, imported)
- **Request:** method, url, headers, params, body, auth, assertions\[\]
- **Environment:** userId, name, variables
- **Monitor:** userId, url, method, interval, expectedStatus, timeout, status, nextRunAt
- **CheckResult:** monitorId, status, latencyMs, statusCode, checkedAt
- **Incident:** monitorId, startedAt, resolvedAt
- **LoadTest:** userId, target, users, duration, rampUp, status, metrics
- **VerifiedDomain:** userId, domain, token, verifiedAt
- **AIUsage:** userId, feature, tokens, createdAt

## 11. Success metrics

| Metric | Target |
| --- | --- |
| Time from URL entry to a runnable collection | under 60 seconds |
| Auto-detect hit rate on sites with an OpenAPI spec | over 90% |
| Alert delivery after a failure is confirmed | under 1 minute |
| Monitor check accuracy (no false downs from the platform) | over 99% |
| Load test completion without runner crash | over 95% |
| AI-suggested requests and assertions accepted by users | over 60% |

## 12. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| SSRF via the proxy | IP blocklist after DNS resolution, redirect limits, no internal network access |
| Platform used for DoS | Domain verification, hard caps, rate limits, kill switch |
| Auto-detect misses endpoints behind login | Document the limit; later add session or HAR import |
| Scheduler duplicates with multiple instances | Atomic `findOneAndUpdate` claim |
| Free-tier limits (Atlas, Resend, hosting) | Plan limits and data TTL; upgrade path |
| Alert fatigue | Consecutive-failure threshold and cooldown |
| AI produces wrong or unsafe output | Schema validation, user approval, no auto-run of non-GET requests, "unverified" labels |
| AI cost grows with usage | Per-user daily quota, caching by response hash, trimmed samples |
| Secrets leak to the model | Strip auth headers and tokens before every call |

## 13. Expected outcome

A single platform where a developer enters a URL and within minutes can test endpoints, get uptime alerts, and see how the API holds up under load. The same collection powers all three features, which reduces setup time and tool switching. AI assistance cuts manual work further by generating requests and assertions and explaining failures and load results.

## 14. Future scope

- Redis and BullMQ for scale
- Playwright-based browser capture for SPA endpoint detection
- Scripting sandbox, GraphQL support, team workspaces
- Multi-region monitoring and Slack or webhook alerts
- CI integration with API keys

## 15. Open questions

- Pricing and free-tier limits?
- Should auto-detection of authenticated APIs be in v1?
- Is the public status page needed at launch?
- Which Groq model and daily AI quota per user fit the free tier's rate limits?
