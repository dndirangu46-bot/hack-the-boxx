const fs = require('fs');
const path = require('path');
const express = require('express');
const crypto = require('crypto');
const session = require('express-session');
const { rateLimit } = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error('SESSION_SECRET must be set to a random value with at least 32 characters.');
}

if (process.env.TRUST_PROXY) {
  app.set('trust proxy', Number(process.env.TRUST_PROXY));
}

const databasePath = process.env.DATABASE_PATH || path.join(__dirname, 'data', 'app.sqlite');
fs.mkdirSync(path.dirname(databasePath), { recursive: true });
const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

class SQLiteSessionStore extends session.Store {
  constructor(database) {
    super();
    this.db = database;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        sess TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);
    `);
    this.getSession = this.db.prepare('SELECT sess, expires_at FROM sessions WHERE sid = ?');
    this.saveSession = this.db.prepare(`
      INSERT INTO sessions (sid, sess, expires_at) VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires_at = excluded.expires_at
    `);
    this.deleteSession = this.db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.removeExpired = this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  }

  get(sid, callback) {
    try {
      const row = this.getSession.get(sid);
      if (!row || row.expires_at <= Date.now()) {
        if (row) this.deleteSession.run(sid);
        callback(null, null);
        return;
      }
      callback(null, JSON.parse(row.sess));
    } catch (error) {
      callback(error);
    }
  }

  set(sid, sess, callback = () => {}) {
    try {
      const expiresAt = sess.cookie && sess.cookie.expires
        ? new Date(sess.cookie.expires).getTime()
        : Date.now() + 7 * 24 * 60 * 60 * 1000;
      this.saveSession.run(sid, JSON.stringify(sess), expiresAt);
      this.removeExpired.run(Date.now());
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  touch(sid, sess, callback = () => {}) {
    this.set(sid, sess, callback);
  }

  destroy(sid, callback = () => {}) {
    try {
      this.deleteSession.run(sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }
}

const store = new SQLiteSessionStore(db);
const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Try again later.' },
});
app.use(express.json({ limit: '10kb' }));
app.use('/api/auth/login', authRateLimit);
app.use('/api/auth/register', authRateLimit);

// Accept unsafe requests only from the configured app origin (or this host).
app.use('/api/auth', (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next();
  const expectedOrigin = process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`;
  if (origin !== expectedOrigin) return res.status(403).json({ error: 'Request origin is not allowed.' });
  next();
});

app.use(session({
  name: 'hacktheboxx.sid',
  secret: sessionSecret,
  store,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  },
}));

const findUserById = db.prepare('SELECT id, email FROM users WHERE id = ?');
const findUserByEmail = db.prepare('SELECT id, email, password_hash FROM users WHERE email = ? COLLATE NOCASE');
const insertUser = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)');

function passwordDigest(password) {
  // SHA-256 pre-hashing keeps long UTF-8 passwords within bcrypt's 72-byte input limit.
  return crypto.createHash('sha256').update('hack-the-boxx-auth:').update(password, 'utf8').digest('hex');
}

function publicUser(user) {
  return { id: user.id, email: user.email };
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate(error => error ? reject(error) : resolve());
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save(error => error ? reject(error) : resolve());
  });
}

app.post('/api/auth/register', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (password.length < 12 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 12 and 128 characters.' });
    }

    const passwordHash = await bcrypt.hash(passwordDigest(password), 12);
    let result;
    try {
      result = insertUser.run(email, passwordHash);
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'An account with that email already exists.' });
      }
      throw error;
    }

    await regenerateSession(req);
    req.session.userId = Number(result.lastInsertRowid);
    await saveSession(req);
    return res.status(201).json({ user: { id: Number(result.lastInsertRowid), email } });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const user = findUserByEmail.get(email);
    const valid = user && password.length <= 128 && await bcrypt.compare(passwordDigest(password), user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Email or password is incorrect.' });

    await regenerateSession(req);
    req.session.userId = user.id;
    await saveSession(req);
    return res.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not signed in.' });
  const user = findUserById.get(req.session.userId);
  if (!user) {
    return req.session.destroy(() => res.status(401).json({ error: 'Not signed in.' }));
  }
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(error => {
    if (error) return res.status(500).json({ error: 'Could not sign out.' });
    res.clearCookie('hacktheboxx.sid', {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      path: '/',
    });
    res.status(204).end();
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  console.error(error);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

const port = Number(process.env.PORT || 4000);
const server = app.listen(port, () => {
  console.log(`Authentication API listening on port ${port}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
