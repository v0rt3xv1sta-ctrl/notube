// notube.js - shared frontend helpers

// API helper
const api = {
  async get(url) {
    const r = await fetch(url, { credentials: 'include' });
    if (!r.ok) throw new Error((await r.json()).error || 'request failed');
    return r.json();
  },
  async post(url, body) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error((await r.json()).error || 'request failed');
    return r.json();
  },
  async del(url) {
    const r = await fetch(url, { method: 'DELETE', credentials: 'include' });
    if (!r.ok) throw new Error((await r.json()).error || 'request failed');
    return r.json();
  },
  async upload(url, formData) {
    const r = await fetch(url, { method: 'POST', credentials: 'include', body: formData });
    if (!r.ok) throw new Error((await r.json()).error || 'upload failed');
    return r.json();
  }
};

// format relative time (no timezone, no exact timestamps shown)
function timeAgo(ms) {
  const diff = Date.now() - ms;
  const s = Math.floor(diff / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return m + ' minute' + (m===1?'':'s') + ' ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' hour' + (h===1?'':'s') + ' ago';
  const d = Math.floor(h / 24);
  if (d < 30) return d + ' day' + (d===1?'':'s') + ' ago';
  const mo = Math.floor(d / 30);
  if (mo < 12) return mo + ' month' + (mo===1?'':'s') + ' ago';
  return Math.floor(mo / 12) + ' year' + (Math.floor(mo/12)===1?'':'s') + ' ago';
}

// safe text - escape HTML
function esc(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

// render the topbar with current user state
async function renderHeader() {
  let userInfo = { user: null };
  try { userInfo = await api.get('/api/auth/me'); } catch {}

  const userArea = userInfo.user
    ? `<span>signed in as <a href="/channel.html?u=${esc(userInfo.user.username)}"><b>${esc(userInfo.user.username)}</b></a></span>
       <a href="/upload.html">Upload</a>
       <a href="/privacy.html">My data</a>
       <a href="#" id="logout-link">Sign out</a>`
    : `<a href="/login.html">Sign in</a> <a href="/signup.html">Create account</a>`;

  document.body.insertAdjacentHTML('afterbegin', `
    <div class="topbar">
      <a href="/" class="logo">
        <span class="no">no</span><span class="tube">Tube</span><span class="beta">beta</span>
      </a>
      <form class="search" onsubmit="event.preventDefault(); location.href='/search.html?q='+encodeURIComponent(this.q.value)">
        <input type="text" name="q" placeholder="Search" />
        <button type="submit">Search</button>
      </form>
      <div class="nav-links">
        <a href="/">Home</a>
        <a href="/upload.html">Upload</a>
      </div>
      <span class="privacy-badge">0 trackers</span>
      <div class="user-area">${userArea}</div>
    </div>
    <div class="ribbon">
      <strong>Privacy notice:</strong> we don't collect emails, IPs, watch history, or any analytics. <a href="/privacy.html">See for yourself</a>.
    </div>
  `);

  const logout = document.getElementById('logout-link');
  if (logout) {
    logout.onclick = async (e) => {
      e.preventDefault();
      await api.post('/api/auth/logout', {});
      location.href = '/';
    };
  }

  return userInfo.user;
}

function renderFooter() {
  document.body.insertAdjacentHTML('beforeend', `
    <div class="footer">
      noTube &copy; 2009-forever &middot;
      <a href="/privacy.html">Privacy</a> &middot;
      <a href="/about.html">About</a>
      <br><br>
      <em>"Broadcast Yourself. We won't remember."</em>
    </div>
  `);
}

// page-level error helper
function showError(containerId, msg) {
  const el = document.getElementById(containerId);
  if (el) el.innerHTML = `<div class="error-msg">${esc(msg)}</div>`;
}
