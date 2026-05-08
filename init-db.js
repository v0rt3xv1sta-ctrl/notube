// init-db.js — creates the SQLite database with intentionally minimal schemas
// no email columns, no IP columns, no last_login, no device_id, no anything

const Database = require('better-sqlite3');
const db = new Database('notube.db');

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// USERS: username + password hash. that's it.
// no email, no recovery question, no phone, no birthdate (lol can't violate COPPA
// if you don't know how old anyone is)
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT,
    bio TEXT,
    created_at INTEGER NOT NULL
  );
`);

// VIDEOS: file path on disk + metadata. uploader_id is a foreign key but we
// don't track upload IP or device.
db.exec(`
  CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uploader_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    file_path TEXT NOT NULL,
    thumbnail_path TEXT,
    duration_seconds INTEGER,
    view_count INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (uploader_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// COMMENTS: linked to user + video. no edit history, no IP.
db.exec(`
  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id INTEGER NOT NULL,
    author_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
    FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// LIKES: just user_id + video_id. no timestamp because we don't need to know
// WHEN someone liked something. one row = one like.
db.exec(`
  CREATE TABLE IF NOT EXISTS likes (
    user_id INTEGER NOT NULL,
    video_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, video_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
  );
`);

// SUBSCRIPTIONS: user follows another user. same deal, no timestamp.
db.exec(`
  CREATE TABLE IF NOT EXISTS subscriptions (
    subscriber_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,
    PRIMARY KEY (subscriber_id, channel_id),
    FOREIGN KEY (subscriber_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (channel_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// NOTE: things we deliberately did NOT create:
//   - sessions table (using stateless JWT instead, nothing stored server-side)
//   - watch_history table (we literally don't care what you watch)
//   - search_history table (same)
//   - login_log / audit_log (no surveillance theatre)
//   - analytics / events table

console.log('database initialised. tables created:');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
tables.forEach(t => console.log('  -', t.name));

db.close();
