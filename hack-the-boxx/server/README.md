# Authentication server

The React app uses a same-origin HTTP-only session cookie; it never stores a password, bearer token, or session ID in browser storage. The server stores account email addresses and bcrypt password hashes in SQLite. Express sessions are persisted in a separate SQLite table.

## Local development

1. In this directory, install the server dependencies: `npm install`.
2. Copy `.env.example` to `.env` and set `SESSION_SECRET` to a unique random value of at least 32 characters.
3. Start the API with `npm start` (port 4000 by default).
4. In another terminal, start the React app from the parent project directory with `npm start`. Its development proxy forwards `/api` to port 4000.

The database is created at `server/data/app.sqlite` on first start. Keep that directory private and persistent, and back it up securely.

## API

- `POST /api/auth/register` with JSON `{ "email", "password" }`: validates input, hashes the password, creates the account, rotates the session ID, and returns the signed-in user.
- `POST /api/auth/login` with JSON `{ "email", "password" }`: verifies the hash, rotates the session ID, and returns the signed-in user. Invalid credentials return the same generic error.
- `GET /api/auth/me`: returns the current user from the server-side session or 401.
- `POST /api/auth/logout`: destroys the server-side session and expires the cookie.

## Deployment

Serve the UI and API from one site, or route `/api` to this server through a same-origin reverse proxy. Set `NODE_ENV=production`, a strong private `SESSION_SECRET`, `APP_ORIGIN` to the UI's public origin, and `TRUST_PROXY=1` only when using a trusted TLS-terminating proxy. HTTPS is required so the production cookie's Secure flag can be honored. Store the SQLite file on persistent private storage. Never commit `.env` or the database.
