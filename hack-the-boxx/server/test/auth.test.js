const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { after, before, test } = require('node:test');
const Database = require('better-sqlite3');

let child;
let baseUrl;
let databasePath;
let temporaryDirectory;

async function unusedPort() {
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return port;
}

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch (_) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw new Error('Authentication API did not start in time.');
}

async function request(route, { method = 'GET', cookie, body, origin } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (origin) headers.Origin = origin;
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = response.status === 204 ? '' : await response.text();
  return {
    status: response.status,
    data: text ? JSON.parse(text) : null,
    cookie: response.headers.get('set-cookie')?.split(';')[0],
    rawCookie: response.headers.get('set-cookie') || '',
  };
}

before(async () => {
  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'hack-the-boxx-auth-'));
  databasePath = path.join(temporaryDirectory, 'auth.sqlite');
  const port = await unusedPort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['index.js'], {
    cwd: __dirname + '/..',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      SESSION_SECRET: 'test-only-session-secret-that-is-long-enough-123456789',
      DATABASE_PATH: databasePath,
    },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([once(child, 'exit'), new Promise(resolve => setTimeout(resolve, 3000))]);
  }
  if (temporaryDirectory) fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test('registration, durable sessions, challenge progress, and logout work end to end', async () => {
  assert.deepEqual((await request('/api/health')).data, { status: 'ok' });
  assert.equal((await request('/api/challenges')).status, 401);

  const invalid = await request('/api/auth/register', { method: 'POST', body: { email: 'bad', password: 'short' } });
  assert.equal(invalid.status, 400);
  const emptyRegister = await request('/api/auth/register', { method: 'POST' });
  assert.equal(emptyRegister.status, 400);

  const registration = await request('/api/auth/register', {
    method: 'POST', body: { email: 'Analyst@example.test', password: 'safe-password-123' },
  });
  assert.equal(registration.status, 201);
  assert.equal(registration.data.user.email, 'analyst@example.test');
  assert.match(registration.rawCookie, /HttpOnly/i);
  assert.match(registration.rawCookie, /SameSite=Lax/i);
  const cookie = registration.cookie;
  assert.ok(cookie, 'registration should set a session cookie');

  const me = await request('/api/auth/me', { cookie });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, 'analyst@example.test');
  const challenges = await request('/api/challenges', { cookie });
  assert.equal(challenges.status, 200);
  assert.equal(challenges.data.challenges.length, 3);
  assert.equal(Object.hasOwn(challenges.data.challenges[0], 'realFlag'), false);

  const stoppedSubmit = await request('/api/challenges/1/submit', { method: 'POST', cookie, body: { flag: 'anything' } });
  assert.equal(stoppedSubmit.status, 409);
  const wrongFlag = await request('/api/challenges/2/submit', { method: 'POST', cookie, body: { flag: 'incorrect' } });
  assert.equal(wrongFlag.status, 422);
  const missingStatus = await request('/api/challenges/1/status', { method: 'POST', cookie });
  assert.equal(missingStatus.status, 400);
  const originRejected = await request('/api/challenges/1/status', { method: 'POST', cookie, body: { status: 'Running' }, origin: 'https://untrusted.example' });
  assert.equal(originRejected.status, 403);

  const firstCapture = await request('/api/challenges/2/submit', { method: 'POST', cookie, body: { flag: 'HTB{rce_via_user_agent_header}' } });
  assert.equal(firstCapture.status, 200);
  assert.equal(firstCapture.data.awarded, 40);
  assert.equal(firstCapture.data.points, 40);
  const duplicateCapture = await request('/api/challenges/2/submit', { method: 'POST', cookie, body: { flag: 'HTB{rce_via_user_agent_header}' } });
  assert.equal(duplicateCapture.status, 409);

  const start = await request('/api/challenges/1/status', { method: 'POST', cookie, body: { status: 'Running' } });
  assert.equal(start.status, 200);
  assert.equal(start.data.challenge.status, 'Running');
  const secondCapture = await request('/api/challenges/1/submit', { method: 'POST', cookie, body: { flag: 'HTB{ms08_067_is_classic}' } });
  assert.equal(secondCapture.status, 200);
  assert.equal(secondCapture.data.points, 60);

  const summary = await request('/api/profile/summary', { cookie });
  assert.equal(summary.data.points, 60);
  assert.equal(summary.data.captures.length, 2);
  const logout = await request('/api/auth/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 204);
  assert.equal((await request('/api/auth/me', { cookie })).status, 401);

  const wrongLogin = await request('/api/auth/login', { method: 'POST', body: { email: 'analyst@example.test', password: 'wrong-password' } });
  assert.equal(wrongLogin.status, 401);
  const login = await request('/api/auth/login', { method: 'POST', body: { email: 'analyst@example.test', password: 'safe-password-123' } });
  assert.equal(login.status, 200);
  assert.ok(login.cookie);
  assert.notEqual(login.cookie, cookie, 'sign-in should rotate the session identifier');
  assert.equal((await request('/api/profile/summary', { cookie: login.cookie })).data.points, 60);

  const secondAccount = await request('/api/auth/register', { method: 'POST', body: { email: 'second@example.test', password: 'another-safe-pass-123' } });
  assert.equal(secondAccount.status, 201);
  assert.equal((await request('/api/profile/summary', { cookie: secondAccount.cookie })).data.points, 0);

  const db = new Database(databasePath, { readonly: true });
  const stored = db.prepare('SELECT password_hash FROM users WHERE email = ?').get('analyst@example.test');
  db.close();
  assert.notEqual(stored.password_hash, 'safe-password-123');
  assert.match(stored.password_hash, /^\$2[aby]\$/);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    await request('/api/auth/login', { method: 'POST', body: { email: 'analyst@example.test', password: 'wrong-password' } });
  }
  const rateLimited = await request('/api/auth/login', { method: 'POST', body: { email: 'analyst@example.test', password: 'wrong-password' } });
  assert.equal(rateLimited.status, 429);
});

