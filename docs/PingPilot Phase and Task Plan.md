# PingPilot: Phase and Task Plan

**Version:** 1.0 | **Owner:** Aditya | **Status:** Draft | **Companion to:** PingPilot PRD and Technical Design Document

Part 1 (API Tester) ships first, then the AI core, then Part 2 (Monitoring), then Part 3 (Virtual Users), then launch.

## 1. Assumptions

- One developer, working one phase at a time.
- Order follows the PRD: API Tester, then Monitoring, then Virtual Users. AI phases 1.9 to 1.11 come right after Part 1 because they depend on a working request model; the later AI phases sit at the end of their parts.
- Tick a task when it is merged and works, not when it is started.

## 2. Plan summary

| Stage | Phases | Milestone |
| --- | --- | --- |
| Part 1: API Tester | 1.1 to 1.8 | M1 |
| AI core | 1.9 to 1.11 | M2 |
| Part 2: Monitoring | 2.1 to 2.10 | M3 |
| Part 3: Virtual Users | 3.1 to 3.9 | M4 |
| Launch | 4.1 to 4.3 | M5 |

## 3. Milestones and definition of done

| Milestone | Done when |
| --- | --- |
| M1: API Tester | A signed-in user can paste a website URL, get a collection of detected endpoints, send requests through the proxy, and see assertions pass or fail; internal addresses are blocked |
| M2: AI core | A user can describe a request in words and get a filled request, get suggested assertions, and see an explanation for a failed response, within the daily quota |
| M3: Monitoring | A verified domain's endpoint is checked on schedule, the dashboard shows uptime and latency, and a down and recovery email arrives once per incident |
| M4: Virtual Users | A user can run a capped load test on a verified domain, watch live metrics, stop it, and download a report |
| M5: Launch | The app is deployed, documented, and monitored by PingPilot itself |

## 4. Tasks by phase

### Part 1: API Tester

#### Phase 1.1 Project setup

- [ ] 1.1.1 Create repo with client and server folders, ESLint, and Prettier
- [ ] 1.1.2 Express app with Zod config validation, pino logging, and error handler
- [ ] 1.1.3 MongoDB connection and `users` model
- [ ] 1.1.4 Clerk sign-in on the client and `requireAuth` on the server
- [ ] 1.1.5 Clerk webhook with Svix verification and user created and deleted handlers
- [ ] 1.1.6 GitHub Actions running lint and tests on pull requests

Done when: a signed-in user appears in MongoDB and `/api/me` returns it.

#### Phase 1.2 Proxy and SSRF protection

- [ ] 1.2.1 `ssrf.js` with `assertPublicUrl` and DNS pinning
- [ ] 1.2.2 SSRF test suite: localhost, `127.1`, decimal and hex IPs, `169.254.169.254`, IPv6, mapped IPv6, redirects
- [ ] 1.2.3 `undici` sender with timeout, size cap, and manual redirects
- [ ] 1.2.4 `/api/proxy/send` route with Zod validation and response shape
- [ ] 1.2.5 Per-user rate limit
- [ ] 1.2.6 Integration tests

Done when: public URLs work and internal addresses return `BLOCKED_TARGET`.

#### Phase 1.3 Request builder UI

- [ ] 1.3.1 App shell, routing, and layout
- [ ] 1.3.2 Method selector, URL bar, and send button
- [ ] 1.3.3 Params and headers key-value editors
- [ ] 1.3.4 Body tab with Monaco for JSON, text, and form
- [ ] 1.3.5 Auth tab: bearer, basic, API key
- [ ] 1.3.6 Response viewer: status, time, size, headers, pretty body
- [ ] 1.3.7 Loading, error, and truncated-body states
- [ ] 1.3.8 Connect to the proxy route with React Query

Done when: a user can build any request, send it, and read the response.

#### Phase 1.4 Collections and history

- [ ] 1.4.1 Collections model and CRUD routes
- [ ] 1.4.2 Request subdocument routes
- [ ] 1.4.3 Sidebar tree with save, rename, and delete
- [ ] 1.4.4 Open a saved request in the builder and save changes
- [ ] 1.4.5 History model, route, and panel

Done when: requests survive a page reload and appear in history.

#### Phase 1.5 Environments and variables

- [ ] 1.5.1 AES-256-GCM encrypt and decrypt helpers with tests
- [ ] 1.5.2 Environments model and CRUD routes
- [ ] 1.5.3 Environment editor and selector UI
- [ ] 1.5.4 `{{variable}}` resolver for URL, headers, params, body, and auth

Done when: `{{baseUrl}}` resolves from the selected environment and secrets are masked in responses.

#### Phase 1.6 Assertions

- [ ] 1.6.1 Assertion engine for the six types, with tests
- [ ] 1.6.2 Assertion editor UI
- [ ] 1.6.3 Results panel showing pass and fail

Done when: a saved request shows pass or fail for each assertion after sending.

#### Phase 1.7 Endpoint auto-detection

- [ ] 1.7.1 Detect job model and routes
- [ ] 1.7.2 OpenAPI and Swagger probe and path import
- [ ] 1.7.3 HTML and JS fetch with regex path extraction
- [ ] 1.7.4 Path normalization and deduplication
- [ ] 1.7.5 Create a collection of GET requests from the results
- [ ] 1.7.6 URL input, progress, and result list UI

Done when: entering a site with an OpenAPI file produces a runnable collection within 30 seconds.

#### Phase 1.8 Import and export

- [ ] 1.8.1 Postman v2.1 import parser
- [ ] 1.8.2 Export to Postman JSON
- [ ] 1.8.3 Import and export UI

Done when: a collection round-trips through export and import without losing requests.

### AI core

#### Phase 1.9 AI module, request generator, and error explainer

- [ ] 1.9.1 `generateJson` wrapper for Groq with schema validation, one retry, and 429 backoff
- [ ] 1.9.2 Secret stripping, `aiusage` daily quota, and `aicache`
- [ ] 1.9.3 Natural language to request route and UI
- [ ] 1.9.4 Error explainer route and UI

Done when: a typed description fills the builder, and the quota message appears when the limit is hit.

#### Phase 1.10 Assertion generator

- [ ] 1.10.1 Route with trimmed and masked response samples
- [ ] 1.10.2 Suggested assertions panel with accept buttons

#### Phase 1.11 AI-assisted detection

- [ ] 1.11.1 Group and name detected endpoints with the model
- [ ] 1.11.2 Label AI-suggested items as unverified in the UI
- [ ] 1.11.3 Tests with a mocked provider

### Part 2: Endpoint Monitoring

#### Phase 2.1 Monitor model and CRUD

- [ ] 2.1.1 Monitor model with indexes
- [ ] 2.1.2 CRUD, pause, and resume routes with limits
- [ ] 2.1.3 Monitor list and create form UI

#### Phase 2.2 Scheduler

- [ ] 2.2.1 Check runner using the SSRF-guarded client
- [ ] 2.2.2 Scheduler loop with atomic claim and `p-limit`
- [ ] 2.2.3 Start flags and heartbeat for `/health`
- [ ] 2.2.4 Two-instance duplicate test and restart test

Done when: monitors run on schedule, no monitor runs twice, and checks resume after a restart.

#### Phase 2.3 Check result storage

- [ ] 2.3.1 `checkresults` model with 30-day TTL
- [ ] 2.3.2 Save results and update monitor fields after each check
- [ ] 2.3.3 Paged results route

#### Phase 2.4 Dashboard

- [ ] 2.4.1 Stats route: uptime, average, and p95 latency
- [ ] 2.4.2 Monitor list with status badges
- [ ] 2.4.3 Detail page with latency chart
- [ ] 2.4.4 Incident list
- [ ] 2.4.5 Auto refresh

#### Phase 2.5 Incident logic

- [ ] 2.5.1 Failure counter and open and close incident logic
- [ ] 2.5.2 One open incident per monitor using the partial unique index
- [ ] 2.5.3 Tests for flapping and recovery

#### Phase 2.6 Resend alerts

- [ ] 2.6.1 Resend account and verified sender domain
- [ ] 2.6.2 Down and recovery email templates
- [ ] 2.6.3 Dedupe and cooldown using incident timestamps
- [ ] 2.6.4 Alert tests with a mocked sender

Done when: one down email and one recovery email arrive per incident.

#### Phase 2.7 Domain verification and limits

- [ ] 2.7.1 Domain model and routes
- [ ] 2.7.2 DNS TXT check
- [ ] 2.7.3 Well-known file check through the guarded client
- [ ] 2.7.4 Domain management UI
- [ ] 2.7.5 Enforce verification and plan limits on monitors

#### Phase 2.8 Public status page, optional

- [ ] 2.8.1 Public status route and page
- [ ] 2.8.2 Opt-in toggle per monitor
- [ ] 2.8.3 Response caching

#### Phase 2.9 AI incident summaries and weekly report

- [ ] 2.9.1 Incident summary route using the last 20 results
- [ ] 2.9.2 Add the summary to the down email
- [ ] 2.9.3 Weekly health report job and email

#### Phase 2.10 Latency anomaly detection

- [ ] 2.10.1 Rolling mean and standard deviation detector
- [ ] 2.10.2 Drift flag on the dashboard
- [ ] 2.10.3 AI explanation of the drift
- [ ] 2.10.4 Tests

### Part 3: Virtual Users

#### Phase 3.1 Test configuration

- [ ] 3.1.1 `loadtests` model with the one-running-test index
- [ ] 3.1.2 Start and get routes with validation
- [ ] 3.1.3 Configuration form UI

#### Phase 3.2 Runner

- [ ] 3.2.1 Worker thread script with the virtual user loop
- [ ] 3.2.2 Orchestration and staggered ramp-up
- [ ] 3.2.3 Caps, stop conditions, and kill
- [ ] 3.2.4 Mark stale running tests as failed on boot
- [ ] 3.2.5 Tests against a local mock server

Done when: a 20-user, 30-second test completes and `worker.terminate()` stops a test on demand.

#### Phase 3.3 Metrics

- [ ] 3.3.1 Latency histogram buckets
- [ ] 3.3.2 Merge worker snapshots
- [ ] 3.3.3 Percentile calculation with tests
- [ ] 3.3.4 Final summary and timeline

#### Phase 3.4 Live results

- [ ] 3.4.1 SSE route
- [ ] 3.4.2 `EventSource` hook on the client
- [ ] 3.4.3 Live charts for RPS and p95
- [ ] 3.4.4 Live counters and kill button

#### Phase 3.5 History and comparison

- [ ] 3.5.1 Run history route and list UI
- [ ] 3.5.2 Compare two runs view

#### Phase 3.6 Safety

- [ ] 3.6.1 Verified domain check on start
- [ ] 3.6.2 Rate limit and one-running-test rule
- [ ] 3.6.3 Abuse tests: unverified domain, oversized config, double start

#### Phase 3.7 Report export

- [ ] 3.7.1 PDF report generator
- [ ] 3.7.2 Download route
- [ ] 3.7.3 Email report through Resend
- [ ] 3.7.4 Report buttons in the UI

#### Phase 3.8 AI scenario generator

- [ ] 3.8.1 Route that turns a described flow into a test configuration
- [ ] 3.8.2 Suggestion UI
- [ ] 3.8.3 Tests with a mocked provider

#### Phase 3.9 AI result analysis

- [ ] 3.9.1 Analysis route using summary and timeline
- [ ] 3.9.2 Findings panel
- [ ] 3.9.3 Tests

### Launch

#### Phase 4.1 Hardening

- [ ] 4.1.1 Re-run the full SSRF suite, review rate limits, audit dependencies, and check error handling
- [ ] 4.1.2 End-to-end test of the main flow with Playwright

#### Phase 4.2 Deployment

- [ ] 4.2.1 API on Render or Railway, client on Vercel or Netlify, Atlas IP allowlist, and environment variables
- [ ] 4.2.2 Health check, and a PingPilot monitor on PingPilot's own API

#### Phase 4.3 Documentation and policies

- [ ] 4.3.1 README with screenshots
- [ ] 4.3.2 Deployment and environment guide
- [ ] 4.3.3 Terms of Use and Privacy Policy
- [ ] 4.3.4 Short user guide

## 5. Working rules

- Finish one phase before starting the next; each phase ends with something demonstrable.
- Write the SSRF and safety tests in the same phase as the feature, not later.
- If a phase takes much longer than expected, stop and re-plan the remaining phases.
- Keep the PRD, Technical Design Document, and API Specification updated when a decision changes.

## 6. What to cut first if time runs short

| Order | Item |
| --- | --- |
| 1 | 2.8 Public status page |
| 2 | 2.10 Anomaly detection |
| 3 | 3.5 Run comparison (keep history) |
| 4 | 1.8 Postman import and export |
| 5 | 3.7 PDF report (keep email-free JSON summary) |
| 6 | 1.11 AI-assisted detection |
