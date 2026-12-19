# Tracebit

A focused API testing workspace built from the Tracebit product and technical specifications.

## API Tester MVP

- Send HTTP requests through a server-side proxy
- Edit params, headers, body, and authentication
- View status, timing, size, headers, and pretty/raw response bodies
- Run status, body, JSON, header, and response-time assertions
- Explain HTTP responses with Groq AI
- Save requests to an in-memory starter collection
- View recent request history
- SSRF protection blocks private and internal addresses

## Run locally

Terminal 1:

```powershell
# Configure Atlas credentials first; see "MongoDB Atlas" below.
npm run dev:server
```

Terminal 2:

```powershell
npm run dev:client
```

Open `http://localhost:5173`.

The Vite development server forwards `/api` requests to `http://localhost:3001`, so the browser uses the same origin for the client and API. For separate frontend and backend deployments, set `VITE_API_BASE` to the backend's public origin in the frontend build environment.

## Deploying frontend and backend separately

The frontend and API can be deployed as separate Vercel projects from this repository:

1. Create a frontend project with **Root Directory** set to `client`. Vercel detects Vite and builds the app from that directory.
2. Create an API project with **Root Directory** set to `server`. Vercel detects the Express app exported from `index.js`. For a different Node.js host, use `npm start`.
3. Set `VITE_API_BASE` in the frontend project's environment to the API's public origin, for example `https://your-api.example.com` (no trailing slash). This is a public build-time value, not a secret; changing it requires a new frontend deployment.
4. Set `CLIENT_ORIGIN` in the API project's environment to the frontend's exact origin, such as `https://your-frontend.example.com`. Multiple trusted origins can be comma-separated. The API only enables CORS for these origins.
5. Set `MONGODB_URI` and a `JWT_SECRET` of at least 32 characters in the API project's environment. Add `MONGODB_DB`, `GROQ_API_KEY`, `RESEND_API_KEY`, and `EMAIL_FROM` there as needed.

The root multi-service Vercel configuration is intentionally not used for this setup. Configure each project's root directory separately. Allow the API host's outbound IPs in MongoDB Atlas Network Access; the frontend does not connect to MongoDB.

Vercel functions do not keep the in-process monitor scheduler running between requests; scheduled monitor checks need a separate persistent worker or scheduled execution setup.

To test an endpoint running at `http://localhost:5000` through the request proxy, set `ALLOW_LOCALHOST_PROXY=true` in `server/.env` and restart the API. This development-only option permits only `localhost:5000` when it resolves exclusively to loopback addresses; private and internal targets remain blocked, and the option is disabled in production.

API rate limits are disabled by default outside production for local development. They remain enabled in production unless `DISABLE_RATE_LIMIT=true` is explicitly set.

## MongoDB Atlas

The server uses MongoDB Atlas for runtime records. Create a database user and allow your development machine's IP in Atlas **Network Access**, then copy `server/.env.example` to `server/.env` and set:

- `MONGODB_URI`: the connection string from Atlas **Connect → Drivers**. Replace the username, password, and cluster host; URL-encode special characters in the password.
- `MONGODB_DB`: database name (defaults to `tracebit`).

Keep `server/.env` private and never commit it. The tracked `.env.example` contains placeholders only. Start the server with `npm run dev:server`; it connects to Atlas and reports `db: "mongodb"` from `/health`. Startup fails clearly if the MongoDB URI is missing, the database cannot be reached, or the JWT secret is missing.

To copy existing local records into Atlas, configure `server/.env` and run `npm --prefix server run migrate:json` once. The migration is safe to rerun: it inserts only records whose IDs are not already present. The JSON file store remains available to automated tests; the running server uses Atlas.

## Accounts and authentication

Authentication uses email/password accounts and signed JWT bearer tokens. Set `JWT_SECRET` in the private `server/.env` to a random secret of at least 32 characters (for example, generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`). Users can register or sign in from the landing page; passwords are stored as scrypt hashes, and JWTs expire after seven days. Health and public status endpoints remain unauthenticated; workspace API routes require a valid JWT.

## Automatic monitor email alerts

Set `RESEND_API_KEY` and `EMAIL_FROM` in `server/.env` to enable Resend delivery. Copy `server/.env.example` as a starting point; never commit `.env` or paste API keys into source files. `EMAIL_FROM` accepts a Resend-verified sender, such as `Tracebit <onboarding@resend.dev>` for development.

Add an alert email when creating or editing a monitor to opt in. The server sends an email after three consecutive failed checks and another when the monitor recovers. Failed delivery is retried on subsequent failed checks; without a Resend API key, no email is marked as sent.

## AI response explanations

Set `GROQ_API_KEY` in the private `server/.env` to enable **Explain with AI** in the response viewer. The key stays on the server. When requested, the response status, content type, and up to 12,000 characters of the response body are sent to Groq; common secret fields and email addresses are redacted first. Avoid sending responses containing sensitive data. The endpoint is rate-limited to 25 explanations per user per day.
