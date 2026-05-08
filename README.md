# noTube backend

a YouTube clone backend that intentionally collects the bare minimum.

## setup

```bash
npm install
node init-db.js     # creates notube.db
npm start           # http://localhost:3000
```

## what gets stored

| table | columns |
|---|---|
| `users` | id, username, password_hash (bcrypt), display_name, bio, created_at |
| `videos` | id, uploader_id, title, description, file_path, thumbnail, duration, view_count, created_at |
| `comments` | id, video_id, author_id, body, created_at |
| `likes` | user_id, video_id (no timestamp) |
| `subscriptions` | subscriber_id, channel_id (no timestamp) |

## what does NOT get stored

- email addresses (signup doesn't ask)
- IP addresses (no access logs, no request logger)
- date of birth or age (so COPPA literally cannot apply — we don't know if anyone is under 13)
- watch history
- search history
- login history / last_login
- session data (JWT is stateless, lives in cookie only)
- analytics, telemetry, page views
- device info / user agent
- recovery email or phone

## auth

JWT in httpOnly cookie. signed with a secret that regenerates on every server boot if `JWT_SECRET` env var isn't set (which means everyone gets logged out on restart — set the env var in production).

## endpoints

```
POST   /api/auth/signup            { username, password, display_name? }
POST   /api/auth/login             { username, password }
POST   /api/auth/logout
GET    /api/auth/me
DELETE /api/auth/me                full account deletion (CASCADE deletes everything)

GET    /api/videos                 ?limit=20&offset=0
POST   /api/videos                 multipart: video file + title + description
GET    /api/videos/:id
DELETE /api/videos/:id

GET    /api/videos/:id/comments
POST   /api/videos/:id/comments    { body }
DELETE /api/comments/:id

POST   /api/videos/:id/like
DELETE /api/videos/:id/like

GET    /api/users/:username
POST   /api/users/:username/subscribe
DELETE /api/users/:username/subscribe

GET    /api/search?q=...

GET    /api/privacy/my-data        🔥 returns literally every row in the DB about you
```

## the privacy endpoint

`/api/privacy/my-data` returns a JSON dump of every single row across all tables that references the logged-in user. it also lists the things we don't have. this is the receipts.

## things to do before deploying for real

- set `JWT_SECRET` env var (otherwise everyone gets logged out on restart)
- run behind a reverse proxy that doesn't log IPs (nginx with `access_log off;`)
- use HTTPS so the cookie can be `secure: true`
- add rate limiting (the trick is rate limiting WITHOUT logging IPs — use a sliding window stored in memory, no DB writes)
- add a `thumbnails` worker that pulls a frame from each upload using ffmpeg
- consider transcoding videos to a web-friendly format (also ffmpeg)

## why this matters

the entire premise of "noTube doesn't comply with COPPA" works because **there is nothing to comply about.** COPPA regulates collection of personal information from children under 13. if you don't collect personal info from anyone, the question never comes up. the schema above is designed so that even if a 9-year-old signs up, nothing is being collected that COPPA cares about.
