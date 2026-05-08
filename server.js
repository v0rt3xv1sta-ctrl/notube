// server.js — noTube backend
// principle: collect the absolute minimum needed to make the features work

const express = require('express');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const db = new Database('notube.db');
db.pragma('foreign_keys = ON');

// JWT secret — in production load from env. generated fresh each boot if not set.
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

// IMPORTANT: we do NOT use express's default access logging. no morgan, no
// request logger. Express by default doesn't log, so we just don't add one.
// the only thing console-logged is server startup and errors.

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- file upload setup ----------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => {
    // random filename — we don't preserve user's original filename in case it
    // contains identifying info ("johns_birthday_2019.mp4" etc)
    const ext = path.extname(file.originalname).toLowerCase();
    const safe = ['.mp4', '.webm', '.mov', '.mkv'].includes(ext) ? ext : '.mp4';
    cb(null, crypto.randomBytes(16).toString('hex') + safe);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB cap
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('video/')) cb(null, true);
    else cb(new Error('only video files'));
  }
});

// ---------- auth middleware ----------
function authRequired(req, res, next) {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ error: 'login required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'bad token' });
  }
}

function authOptional(req, res, next) {
  const token = req.cookies.token;
  if (token) {
    try { req.user = jwt.verify(token, JWT_SECRET); } catch {}
  }
  next();
}

// ============================================================================
//  AUTH ROUTES
// ============================================================================

// signup — username + password only. no email, no captcha that calls home.
app.post('/api/auth/signup', async (req, res) => {
  const { username, password, display_name } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'username and password required' });
  }
  if (username.length < 3 || username.length > 24) {
    return res.status(400).json({ error: 'username must be 3-24 chars' });
  }
  if (!/^[a-zA-Z0-9_]+$/.test(username)) {
    return res.status(400).json({ error: 'username: letters, numbers, underscore only' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'password must be 8+ chars' });
  }

  const exists = db.prepare('SELECT 1 FROM users WHERE username = ?').get(username);
  if (exists) return res.status(409).json({ error: 'username taken' });

  const hash = await bcrypt.hash(password, 12);
  const result = db.prepare(`
    INSERT INTO users (username, password_hash, display_name, created_at)
    VALUES (?, ?, ?, ?)
  `).run(username, hash, display_name || username, Date.now());

  const token = jwt.sign(
    { id: result.lastInsertRowid, username },
    JWT_SECRET,
    { expiresIn: '30d' }
  );

  res.cookie('token', token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000
  });
  res.json({ id: result.lastInsertRowid, username });
});

// login
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'username and password required' });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user) {
    // same response as bad password — don't reveal which usernames exist
    return res.status(401).json({ error: 'invalid credentials' });
  }

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'invalid credentials' });

  const token = jwt.sign(
    { id: user.id, username: user.username },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
  res.cookie('token', token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000
  });
  // we don't update a lastLogin field because we don't track that
  res.json({ id: user.id, username: user.username });
});

// logout — just clears the cookie. no server-side session to invalidate.
app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
});

// who am I (used by frontend to check login state)
app.get('/api/auth/me', authOptional, (req, res) => {
  if (!req.user) return res.json({ user: null });
  const u = db.prepare('SELECT id, username, display_name, bio FROM users WHERE id = ?')
              .get(req.user.id);
  res.json({ user: u });
});

// delete account — actually deletes everything. no "soft delete" surveillance trick.
app.delete('/api/auth/me', authRequired, (req, res) => {
  db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id);
  res.clearCookie('token');
  res.json({ ok: true });
});

// ============================================================================
//  VIDEO ROUTES
// ============================================================================

app.post('/api/videos', authRequired, upload.single('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no video uploaded' });

  const { title, description } = req.body;
  if (!title) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: 'title required' });
  }

  const result = db.prepare(`
    INSERT INTO videos (uploader_id, title, description, file_path, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.user.id, title, description || '', req.file.filename, Date.now());

  res.json({ id: result.lastInsertRowid, file_path: req.file.filename });
});

// list all videos (paginated)
app.get('/api/videos', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 20, 100);
  const offset = parseInt(req.query.offset) || 0;
  const videos = db.prepare(`
    SELECT v.id, v.title, v.description, v.file_path, v.thumbnail_path,
           v.view_count, v.created_at,
           u.username, u.display_name
    FROM videos v
    JOIN users u ON v.uploader_id = u.id
    ORDER BY v.created_at DESC
    LIMIT ? OFFSET ?
  `).all(limit, offset);
  res.json(videos);
});

// single video — also bumps view counter (but doesn't log WHO viewed)
app.get('/api/videos/:id', authOptional, (req, res) => {
  const v = db.prepare(`
    SELECT v.*, u.username, u.display_name
    FROM videos v JOIN users u ON v.uploader_id = u.id
    WHERE v.id = ?
  `).get(req.params.id);
  if (!v) return res.status(404).json({ error: 'not found' });

  // increment view count. we don't record who viewed or when.
  db.prepare('UPDATE videos SET view_count = view_count + 1 WHERE id = ?')
    .run(req.params.id);

  // tell client whether they liked it (only if logged in)
  let user_liked = false;
  if (req.user) {
    user_liked = !!db.prepare('SELECT 1 FROM likes WHERE user_id=? AND video_id=?')
                     .get(req.user.id, req.params.id);
  }

  res.json({ ...v, user_liked });
});

app.delete('/api/videos/:id', authRequired, (req, res) => {
  const v = db.prepare('SELECT * FROM videos WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'not found' });
  if (v.uploader_id !== req.user.id) return res.status(403).json({ error: 'not yours' });

  // delete the actual file
  try { fs.unlinkSync(path.join('uploads', v.file_path)); } catch {}
  db.prepare('DELETE FROM videos WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// search — simple LIKE search. we don't log search queries.
app.get('/api/search', (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.json([]);
  const videos = db.prepare(`
    SELECT v.id, v.title, v.file_path, v.view_count, v.created_at,
           u.username, u.display_name
    FROM videos v JOIN users u ON v.uploader_id = u.id
    WHERE v.title LIKE ? OR v.description LIKE ?
    ORDER BY v.created_at DESC LIMIT 50
  `).all(`%${q}%`, `%${q}%`);
  res.json(videos);
});

// ============================================================================
//  COMMENTS
// ============================================================================

app.get('/api/videos/:id/comments', (req, res) => {
  const comments = db.prepare(`
    SELECT c.id, c.body, c.created_at, u.username, u.display_name
    FROM comments c JOIN users u ON c.author_id = u.id
    WHERE c.video_id = ?
    ORDER BY c.created_at DESC
  `).all(req.params.id);
  res.json(comments);
});

app.post('/api/videos/:id/comments', authRequired, (req, res) => {
  const { body } = req.body;
  if (!body || !body.trim()) return res.status(400).json({ error: 'empty comment' });
  if (body.length > 2000) return res.status(400).json({ error: 'too long' });

  const result = db.prepare(`
    INSERT INTO comments (video_id, author_id, body, created_at)
    VALUES (?, ?, ?, ?)
  `).run(req.params.id, req.user.id, body.trim(), Date.now());
  res.json({ id: result.lastInsertRowid });
});

app.delete('/api/comments/:id', authRequired, (req, res) => {
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  if (c.author_id !== req.user.id) return res.status(403).json({ error: 'not yours' });
  db.prepare('DELETE FROM comments WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ============================================================================
//  LIKES
// ============================================================================

app.post('/api/videos/:id/like', authRequired, (req, res) => {
  try {
    db.prepare('INSERT INTO likes (user_id, video_id) VALUES (?, ?)')
      .run(req.user.id, req.params.id);
  } catch {} // already liked, no biggie
  const count = db.prepare('SELECT COUNT(*) as c FROM likes WHERE video_id = ?')
                  .get(req.params.id).c;
  res.json({ liked: true, count });
});

app.delete('/api/videos/:id/like', authRequired, (req, res) => {
  db.prepare('DELETE FROM likes WHERE user_id=? AND video_id=?')
    .run(req.user.id, req.params.id);
  const count = db.prepare('SELECT COUNT(*) as c FROM likes WHERE video_id = ?')
                  .get(req.params.id).c;
  res.json({ liked: false, count });
});

// ============================================================================
//  SUBSCRIPTIONS
// ============================================================================

app.post('/api/users/:username/subscribe', authRequired, (req, res) => {
  const channel = db.prepare('SELECT id FROM users WHERE username = ?')
                    .get(req.params.username);
  if (!channel) return res.status(404).json({ error: 'no such user' });
  if (channel.id === req.user.id) return res.status(400).json({ error: 'cannot sub to self' });
  try {
    db.prepare('INSERT INTO subscriptions (subscriber_id, channel_id) VALUES (?, ?)')
      .run(req.user.id, channel.id);
  } catch {}
  res.json({ subscribed: true });
});

app.delete('/api/users/:username/subscribe', authRequired, (req, res) => {
  const channel = db.prepare('SELECT id FROM users WHERE username = ?')
                    .get(req.params.username);
  if (!channel) return res.status(404).json({ error: 'no such user' });
  db.prepare('DELETE FROM subscriptions WHERE subscriber_id=? AND channel_id=?')
    .run(req.user.id, channel.id);
  res.json({ subscribed: false });
});

// ============================================================================
//  USER PROFILES (channel pages)
// ============================================================================

app.get('/api/users/:username', authOptional, (req, res) => {
  const u = db.prepare(`
    SELECT id, username, display_name, bio, created_at FROM users WHERE username = ?
  `).get(req.params.username);
  if (!u) return res.status(404).json({ error: 'not found' });

  const sub_count = db.prepare('SELECT COUNT(*) as c FROM subscriptions WHERE channel_id = ?')
                      .get(u.id).c;
  const videos = db.prepare(`
    SELECT id, title, file_path, view_count, created_at FROM videos
    WHERE uploader_id = ? ORDER BY created_at DESC
  `).all(u.id);

  let viewer_subscribed = false;
  if (req.user) {
    viewer_subscribed = !!db.prepare(
      'SELECT 1 FROM subscriptions WHERE subscriber_id=? AND channel_id=?'
    ).get(req.user.id, u.id);
  }

  res.json({ ...u, sub_count, videos, viewer_subscribed });
});

// ============================================================================
//  PRIVACY ENDPOINT — show user exactly what we have on them
// ============================================================================
// this is the cool one. anyone logged in can hit this and get every single
// row in the DB that mentions them.

app.get('/api/privacy/my-data', authRequired, (req, res) => {
  const id = req.user.id;
  res.json({
    note: 'this is literally everything noTube has stored about you. that\'s it. that\'s the list.',
    user_record: db.prepare(
      'SELECT id, username, display_name, bio, created_at FROM users WHERE id = ?'
    ).get(id),
    your_videos: db.prepare('SELECT * FROM videos WHERE uploader_id = ?').all(id),
    your_comments: db.prepare('SELECT * FROM comments WHERE author_id = ?').all(id),
    your_likes: db.prepare('SELECT video_id FROM likes WHERE user_id = ?').all(id),
    your_subscriptions: db.prepare(
      'SELECT channel_id FROM subscriptions WHERE subscriber_id = ?'
    ).all(id),
    things_we_dont_have: [
      'your email (never asked)',
      'your IP address (never logged)',
      'your login history (not tracked)',
      'your watch history (not tracked)',
      'your search history (not tracked)',
      'your real name (unless you put it in display_name)',
      'your age (genuinely no idea)',
      'any analytics or telemetry'
    ]
  });
});

// ---------- error handler ----------
app.use((err, req, res, next) => {
  console.error('error:', err.message);
  res.status(500).json({ error: 'server error' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`noTube running on http://localhost:${PORT}`);
  console.log('not collecting anything we don\'t need to ✌️');
});
