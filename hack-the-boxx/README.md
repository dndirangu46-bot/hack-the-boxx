# Hack the Boxx

A responsive cyber range with a React workspace, an Express API, and per-account challenge progress. Lab tools and cloud/security telemetry are simulations; they do not execute commands or connect to external providers.

## Requirements

- Node.js 22.12 or newer
- npm

## Start locally

In one terminal:

```powershell
cd server
npm install
Copy-Item .env.example .env
# Set SESSION_SECRET in .env to a unique random value of at least 32 characters.
npm start
```

In another terminal, from the project directory:

```powershell
npm install
npm start
```

Vite runs the client on port 5173 and proxies `/api` to the API on port 4000. The server loads `server/.env` and creates its SQLite database under `server/data/`.

## Features

- Account creation, sign-in, persistent HTTP-only sessions, and sign-out.
- Searchable, difficulty-filtered labs with per-user start/stop state.
- Server-validated flags, one-time point awards, and progress that survives sign-out and sign-in.
- Workspace sections for reports, the tool library, alerts, networking, coding, cloud, database, and compliance.
- Tool-library actions stage commands in the safe simulation terminal. The file browser and terminal use local demo data only.
- Progress CSV export and responsive, keyboard-operable section navigation.

## Checks

```powershell
npm test
npm run build
cd server
npm test
```

## API

- `GET /api/health`
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`
- `GET /api/challenges`, `POST /api/challenges/:id/status`, `POST /api/challenges/:id/submit`
- `GET /api/profile/summary`

For production, serve the UI and API on one site or proxy `/api` through a same-origin TLS endpoint. Set `NODE_ENV=production`, a private session secret, `APP_ORIGIN`, and `TRUST_PROXY` only when the app is behind a trusted TLS-terminating proxy. Persist and back up the SQLite file privately. See [server/README.md](server/README.md) for details.

External cloud, database, security feed, and branch-site integrations still need service URLs and access details. The current telemetry panels are clearly marked as sample data.

