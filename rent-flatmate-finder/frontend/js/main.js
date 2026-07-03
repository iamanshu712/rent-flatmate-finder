import { apiRequest, WS_BASE } from './api.js';
import { getUser, setSession, clearSession, isLoggedIn } from './state.js';

const app = document.getElementById('app');

const KEY_MARK = `<svg class="key-mark" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="2"/>
  <path d="M12 12L20 20M20 20V15M20 20H15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
</svg>`;

// ---------- Router ----------
function route() {
  const hash = window.location.hash.slice(1) || '/';
  const user = getUser();

  if (!isLoggedIn() && !['/', '/login', '/register'].includes(hash.split('?')[0])) {
    window.location.hash = '#/login';
    return;
  }

  renderShell(user);
  const outlet = document.getElementById('outlet');

  const [path, query] = hash.split('?');

  if (path === '/' && !isLoggedIn()) return renderLanding(outlet);
  if (path === '/login') return renderAuthForm(outlet, 'login');
  if (path === '/register') return renderAuthForm(outlet, 'register');
  if (path === '/' || path === '/listings') return renderListings(outlet, user);
  if (path === '/profile') return renderTenantProfile(outlet);
  if (path === '/my-listings') return renderMyListings(outlet);
  if (path === '/interests') return renderInterests(outlet, user);
  if (path === '/chat') return renderChat(outlet, new URLSearchParams(query).get('interestId'));
  if (path === '/admin') return renderAdmin(outlet);

  outlet.innerHTML = `<div class="empty-state"><h3>Not found</h3></div>`;
}

window.addEventListener('hashchange', route);
window.addEventListener('DOMContentLoaded', route);

// ---------- Shell (topbar) ----------
function renderShell(user) {
  const links = [];
  if (user) {
    if (user.role === 'tenant') {
      links.push(['#/listings', 'Browse listings'], ['#/profile', 'My profile'], ['#/interests', 'My interests'], ['#/chat', 'Chat']);
    } else if (user.role === 'owner') {
      links.push(['#/my-listings', 'My listings'], ['#/interests', 'Interest requests'], ['#/chat', 'Chat']);
    } else if (user.role === 'admin') {
      links.push(['#/admin', 'Admin']);
    }
  }

  app.innerHTML = `
    <div class="topbar">
      <div class="brand">${KEY_MARK} Keyhold</div>
      <nav id="nav">
        ${links.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}
        ${user
          ? `<span class="user-pill">${user.name} · ${user.role}</span><a id="logoutLink">Log out</a>`
          : `<a href="#/login">Log in</a><a href="#/register">Sign up</a>`}
      </nav>
    </div>
    <div id="outlet" class="container"></div>
  `;

  document.getElementById('logoutLink')?.addEventListener('click', () => {
    clearSession();
    window.location.hash = '#/login';
  });
}

// ---------- Landing ----------
function renderLanding(outlet) {
  outlet.innerHTML = `
    <div class="hero">
      <div class="eyebrow">AI-matched rooms & flatmates</div>
      <h1>Find the room, and the person, who actually fits.</h1>
      <p>List a room or look for one — Keyhold scores every match on budget and location so you spend less time scrolling and more time moving in.</p>
      <div class="cta-row">
        <button class="btn-brass" onclick="window.location.hash='#/register'">Get started</button>
        <button class="btn-ghost" onclick="window.location.hash='#/login'">I already have an account</button>
      </div>
    </div>
  `;
}

// ---------- Auth ----------
function renderAuthForm(outlet, mode) {
  const isLogin = mode === 'login';
  outlet.innerHTML = `
    <div class="container narrow">
      <div class="card">
        <h2>${isLogin ? 'Log in' : 'Create your account'}</h2>
        <div id="formMsg"></div>
        <form id="authForm">
          ${!isLogin ? `
            <div class="field"><label>Name</label><input name="name" required /></div>
            <div class="field"><label>I am a</label>
              <select name="role">
                <option value="tenant">Tenant — looking for a room</option>
                <option value="owner">Owner — listing a room</option>
              </select>
            </div>` : ''}
          <div class="field"><label>Email</label><input type="email" name="email" required /></div>
          <div class="field"><label>Password</label><input type="password" name="password" required minlength="8" /></div>
          <button class="btn-primary" style="width:100%;margin-top:1.2em" type="submit">${isLogin ? 'Log in' : 'Create account'}</button>
        </form>
        <p style="margin-top:1em;font-size:0.9rem;color:var(--ink-soft)">
          ${isLogin ? `New here? <a href="#/register">Create an account</a>` : `Already registered? <a href="#/login">Log in</a>`}
        </p>
      </div>
    </div>
  `;

  document.getElementById('authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.target));
    try {
      const data = await apiRequest(`/auth/${isLogin ? 'login' : 'register'}`, { method: 'POST', body: form, auth: false });
      setSession(data.token, data.user);
      window.location.hash = data.user.role === 'admin' ? '#/admin' : data.user.role === 'owner' ? '#/my-listings' : '#/profile';
      route();
    } catch (err) {
      document.getElementById('formMsg').innerHTML = `<div class="error-banner">${err.message}</div>`;
    }
  });
}

// ---------- Tenant profile ----------
async function renderTenantProfile(outlet) {
  outlet.innerHTML = `<div class="container narrow"><div class="card"><h2>Loading…</h2></div></div>`;
  let profile = null;
  try {
    const data = await apiRequest('/tenants/me/profile');
    profile = data.profile;
  } catch { /* no profile yet */ }

  outlet.innerHTML = `
    <div class="container narrow">
      <div class="card">
        <div class="eyebrow">Tenant profile</div>
        <h2>What are you looking for?</h2>
        <p style="color:var(--ink-soft);font-size:0.9rem">This powers your AI compatibility score against every listing.</p>
        <div id="formMsg"></div>
        <form id="profileForm">
          <div class="field"><label>Preferred location</label><input name="preferred_location" value="${profile?.preferred_location || ''}" required /></div>
          <div class="form-row">
            <div class="field"><label>Min budget (₹/mo)</label><input type="number" name="budget_min" value="${profile?.budget_min ?? ''}" required /></div>
            <div class="field"><label>Max budget (₹/mo)</label><input type="number" name="budget_max" value="${profile?.budget_max ?? ''}" required /></div>
          </div>
          <div class="field"><label>Move-in date</label><input type="date" name="move_in_date" value="${profile?.move_in_date || ''}" /></div>
          <div class="field"><label>Notes (optional)</label><textarea name="notes" rows="3">${profile?.notes || ''}</textarea></div>
          <button class="btn-primary" style="width:100%;margin-top:1.2em">Save profile</button>
        </form>
      </div>
    </div>
  `;

  const profileFormElem = document.getElementById('profileForm');
  if (profileFormElem) {
    profileFormElem.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = Object.fromEntries(new FormData(e.target));
      form.budget_min = Number(form.budget_min);
      form.budget_max = Number(form.budget_max);
      try {
        await apiRequest('/tenants/me/profile', { method: 'PUT', body: form });
        document.getElementById('formMsg').innerHTML = `<div class="success-banner">Profile saved. Browse listings to see your matches.</div>`;
      } catch (err) {
        document.getElementById('formMsg').innerHTML = `<div class="error-banner">${err.message}</div>`;
      }
    });
  }
}

// ---------- Browse listings (tenant) ----------
function scoreClass(score) {
  if (score >= 80) return 'score-high';
  if (score >= 50) return 'score-mid';
  return 'score-low';
}

async function renderListings(outlet, user) {
  outlet.innerHTML = `
    <div class="eyebrow">Browse</div>
    <h2>Ranked for you</h2>
    <div class="form-row" style="max-width:500px">
      <input id="locFilter" placeholder="Filter by location" />
      <input id="budgetFilter" type="number" placeholder="Max rent" />
      <button class="btn-ghost" id="applyFilter">Filter</button>
    </div>
    <div id="msg"></div>
    <div id="listGrid" class="listing-grid"><p>Loading…</p></div>
  `;

  async function load() {
    const loc = document.getElementById('locFilter').value;
    const budget = document.getElementById('budgetFilter').value;
    const qs = new URLSearchParams();
    if (loc) qs.set('location', loc);
    if (budget) qs.set('max_budget', budget);
    const grid = document.getElementById('listGrid');
    try {
      const { listings } = await apiRequest(`/listings?${qs.toString()}`);
      if (!listings.length) {
        grid.innerHTML = `<div class="empty-state"><h3>No listings match yet</h3><p>Try widening your filters.</p></div>`;
        return;
      }
      grid.innerHTML = listings.map(l => `
        <div class="key-tag">
          <div class="tag-header">
            <div>
              <strong>${l.title}</strong>
              <div class="meta"><span>${l.location}</span></div>
            </div>
            <div class="rent">₹${l.rent}/mo</div>
          </div>
          <div class="meta"><span>${l.room_type}</span><span>${l.furnishing_status}</span><span>from ${l.available_from}</span></div>
          <span class="score-badge ${scoreClass(l.compatibility.score)}">${l.compatibility.score}/100 match</span>
          <div class="explanation">${l.compatibility.explanation}</div>
          <div class="tag-actions">
            <button class="btn-brass btn-small" data-id="${l.id}">Express interest</button>
          </div>
        </div>
      `).join('');

      grid.querySelectorAll('button[data-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await apiRequest('/interests', { method: 'POST', body: { listing_id: Number(btn.dataset.id) } });
            btn.textContent = 'Interest sent ✓';
          } catch (err) {
            document.getElementById('msg').innerHTML = `<div class="error-banner">${err.message}</div>`;
            btn.disabled = false;
          }
        });
      });
    } catch (err) {
      grid.innerHTML = `<div class="error-banner">${err.message}</div>`;
    }
  }

  document.getElementById('applyFilter').addEventListener('click', load);
  load();
}

// ---------- Owner: my listings ----------
async function renderMyListings(outlet) {
  outlet.innerHTML = `
    <div class="eyebrow">Owner dashboard</div>
    <h2>Your listings</h2>
    <div class="card" style="margin-bottom:1.6em">
      <h3>Post a new room</h3>
      <div id="formMsg"></div>
      <form id="listingForm">
        <div class="field"><label>Title</label><input name="title" required placeholder="Sunny room near tech park" /></div>
        <div class="form-row">
          <div class="field"><label>Location</label><input name="location" required /></div>
          <div class="field"><label>Rent (₹/mo)</label><input type="number" name="rent" required /></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Available from</label><input type="date" name="available_from" required /></div>
          <div class="field"><label>Room type</label>
            <select name="room_type"><option>Private room</option><option>Shared room</option><option>Entire unit</option></select>
          </div>
        </div>
        <div class="field"><label>Furnishing status</label>
          <select name="furnishing_status"><option>Furnished</option><option>Semi-furnished</option><option>Unfurnished</option></select>
        </div>
        <div class="field"><label>Description</label><textarea name="description" rows="3"></textarea></div>
        <button class="btn-primary" style="margin-top:1em">Post listing</button>
      </form>
    </div>
    <div id="myGrid" class="listing-grid"><p>Loading…</p></div>
  `;

  document.getElementById('listingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.target));
    form.rent = Number(form.rent);
    try {
      await apiRequest('/listings', { method: 'POST', body: form });
      e.target.reset();
      document.getElementById('formMsg').innerHTML = `<div class="success-banner">Listing posted.</div>`;
      loadMine();
    } catch (err) {
      document.getElementById('formMsg').innerHTML = `<div class="error-banner">${err.message}</div>`;
    }
  });

  async function loadMine() {
    const grid = document.getElementById('myGrid');
    try {
      const { listings } = await apiRequest('/listings/mine');
      if (!listings.length) {
        grid.innerHTML = `<div class="empty-state"><h3>No listings yet</h3><p>Post your first room above.</p></div>`;
        return;
      }
      grid.innerHTML = listings.map(l => `
        <div class="key-tag">
          ${l.status === 'filled' ? '<span class="status-filled">FILLED</span>' : ''}
          <div class="tag-header">
            <div><strong>${l.title}</strong><div class="meta"><span>${l.location}</span></div></div>
            <div class="rent">₹${l.rent}/mo</div>
          </div>
          <div class="meta"><span>${l.room_type}</span><span>${l.furnishing_status}</span></div>
          <div class="tag-actions">
            ${l.status === 'active' ? `<button class="btn-ghost btn-small" data-id="${l.id}">Mark as filled</button>` : ''}
          </div>
        </div>
      `).join('');
      grid.querySelectorAll('button[data-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
          await apiRequest(`/listings/${btn.dataset.id}/fill`, { method: 'PATCH' });
          loadMine();
        });
      });
    } catch (err) {
      grid.innerHTML = `<div class="error-banner">${err.message}</div>`;
    }
  }
  loadMine();
}

// ---------- Interests ----------
async function renderInterests(outlet, user) {
  outlet.innerHTML = `<div class="eyebrow">Interests</div><h2>${user.role === 'owner' ? 'Requests received' : 'Requests sent'}</h2><div id="body"><p>Loading…</p></div>`;
  const body = document.getElementById('body');

  try {
    if (user.role === 'owner') {
      const { interests } = await apiRequest('/interests/received');
      if (!interests.length) return (body.innerHTML = emptyState('No interest requests yet'));
      body.innerHTML = `<table><thead><tr><th>Tenant</th><th>Listing</th><th>Match</th><th>Status</th><th></th></tr></thead><tbody>
        ${interests.map(i => `
          <tr>
            <td>${i.tenant_name}<br><span style="color:var(--ink-soft);font-size:0.8rem">${i.tenant_email}</span></td>
            <td>${i.listing_title}</td>
            <td><span class="score-badge ${scoreClass(i.compatibility_score || 0)}">${i.compatibility_score ?? '—'}/100</span></td>
            <td>${i.status}</td>
            <td>
              ${i.status === 'pending' ? `
                <button class="btn-brass btn-small" data-id="${i.id}" data-status="accepted">Accept</button>
                <button class="btn-ghost btn-small" data-id="${i.id}" data-status="declined">Decline</button>
              ` : i.status === 'accepted' ? `<a href="#/chat?interestId=${i.id}"><button class="btn-ghost btn-small">Open chat</button></a>` : ''}
            </td>
          </tr>`).join('')}
      </tbody></table>`;

      body.querySelectorAll('button[data-status]').forEach(btn => {
        btn.addEventListener('click', async () => {
          await apiRequest(`/interests/${btn.dataset.id}`, { method: 'PATCH', body: { status: btn.dataset.status } });
          renderInterests(outlet, user);
        });
      });
    } else {
      const { interests } = await apiRequest('/interests/sent');
      if (!interests.length) return (body.innerHTML = emptyState('You have not expressed interest in any listing yet'));
      body.innerHTML = `<table><thead><tr><th>Listing</th><th>Location</th><th>Rent</th><th>Status</th><th></th></tr></thead><tbody>
        ${interests.map(i => `
          <tr>
            <td>${i.listing_title}</td><td>${i.location}</td><td>₹${i.rent}/mo</td><td>${i.status}</td>
            <td>${i.status === 'accepted' ? `<a href="#/chat?interestId=${i.id}"><button class="btn-ghost btn-small">Open chat</button></a>` : ''}</td>
          </tr>`).join('')}
      </tbody></table>`;
    }
  } catch (err) {
    body.innerHTML = `<div class="error-banner">${err.message}</div>`;
  }
}

function emptyState(text) {
  return `<div class="empty-state"><h3>${text}</h3></div>`;
}

// ---------- Chat ----------
let activeSocket = null;

async function renderChat(outlet, initialInterestId) {
  outlet.innerHTML = `
    <div class="eyebrow">Chat</div>
    <h2>Conversations</h2>
    <div class="chat-shell">
      <div class="chat-list" id="chatList"><p style="padding:1em">Loading…</p></div>
      <div class="chat-panel">
        <div class="chat-messages" id="chatMessages"><div class="empty-state"><h3>Select a conversation</h3></div></div>
        <div class="chat-input-row">
          <input id="chatInput" placeholder="Type a message…" disabled />
          <button class="btn-brass" id="sendBtn" disabled>Send</button>
        </div>
      </div>
    </div>
  `;

  const { conversations } = await apiRequest('/chat/conversations');
  const list = document.getElementById('chatList');
  if (!conversations.length) {
    list.innerHTML = `<p style="padding:1em;color:var(--ink-soft)">No accepted conversations yet.</p>`;
    return;
  }
  list.innerHTML = conversations.map(c => `
    <div class="chat-list-item" data-id="${c.interest_id}">
      <strong>${c.counterpart_name}</strong>
      <div style="font-size:0.8rem;color:var(--ink-soft)">${c.listing_title}</div>
    </div>
  `).join('');

  list.querySelectorAll('.chat-list-item').forEach(item => {
    item.addEventListener('click', () => openConversation(item.dataset.id, list));
  });

  const target = initialInterestId || conversations[0].interest_id;
  openConversation(String(target), list);
}

async function openConversation(interestId, listEl) {
  listEl.querySelectorAll('.chat-list-item').forEach(el => el.classList.toggle('active', el.dataset.id === interestId));

  const user = getUser();
  const messagesEl = document.getElementById('chatMessages');
  const input = document.getElementById('chatInput');
  const sendBtn = document.getElementById('sendBtn');
  messagesEl.innerHTML = `<p>Loading…</p>`;

  const { messages } = await apiRequest(`/chat/${interestId}/messages`);
  renderMessages(messages, user.id, messagesEl);

  if (activeSocket) activeSocket.close();
  const token = localStorage.getItem('kh_token');
  activeSocket = new WebSocket(`${WS_BASE}?token=${token}&interestId=${interestId}`);

  activeSocket.addEventListener('open', () => {
    input.disabled = false;
    sendBtn.disabled = false;
  });
  activeSocket.addEventListener('message', (ev) => {
    const payload = JSON.parse(ev.data);
    if (payload.type === 'message') {
      appendMessage(payload.message, user.id, messagesEl);
    }
  });
  activeSocket.addEventListener('close', () => {
    input.disabled = true;
    sendBtn.disabled = true;
  });

  function send() {
    if (!input.value.trim()) return;
    activeSocket.send(JSON.stringify({ type: 'message', body: input.value.trim() }));
    input.value = '';
  }
  sendBtn.onclick = send;
  input.onkeydown = (e) => { if (e.key === 'Enter') send(); };
}

function renderMessages(messages, myId, el) {
  el.innerHTML = '';
  messages.forEach(m => appendMessage(m, myId, el));
}

function appendMessage(m, myId, el) {
  const div = document.createElement('div');
  div.className = `msg ${m.sender_id === myId ? 'mine' : 'theirs'}`;
  div.innerHTML = `${escapeHtml(m.body)}<span class="ts">${new Date(m.created_at + 'Z').toLocaleTimeString()}</span>`;
  el.appendChild(div);
  el.scrollTop = el.scrollHeight;
}

function escapeHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

// ---------- Admin ----------
async function renderAdmin(outlet) {
  outlet.innerHTML = `
    <div class="eyebrow">Admin</div>
    <h2>Platform activity</h2>
    <div id="stats" class="stat-grid"><p>Loading…</p></div>
    <div class="tab-row">
      <button class="active" data-tab="users">Users</button>
      <button data-tab="listings">Listings</button>
    </div>
    <div id="tabBody"></div>
  `;

  const { activity } = await apiRequest('/admin/activity');
  document.getElementById('stats').innerHTML = Object.entries(activity).map(([k, v]) => `
    <div class="stat-card"><div class="value">${typeof v === 'number' ? Math.round(v * 10) / 10 : v}</div><div class="label">${k.replaceAll('_', ' ')}</div></div>
  `).join('');

  const tabBtns = document.querySelectorAll('.tab-row button');
  async function showTab(tab) {
    tabBtns.forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    const body = document.getElementById('tabBody');
    if (tab === 'users') {
      const { users } = await apiRequest('/admin/users');
      body.innerHTML = `<table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th><th></th></tr></thead><tbody>
        ${users.map(u => `<tr><td>${u.name}</td><td>${u.email}</td><td>${u.role}</td><td>${u.created_at}</td>
          <td>${u.role !== 'admin' ? `<button class="btn-ghost btn-small" data-id="${u.id}">Remove</button>` : ''}</td></tr>`).join('')}
      </tbody></table>`;
      body.querySelectorAll('button[data-id]').forEach(btn => btn.addEventListener('click', async () => {
        await apiRequest(`/admin/users/${btn.dataset.id}`, { method: 'DELETE' });
        showTab('users');
      }));
    } else {
      const { listings } = await apiRequest('/admin/listings');
      body.innerHTML = `<table><thead><tr><th>Title</th><th>Owner</th><th>Location</th><th>Rent</th><th>Status</th><th></th></tr></thead><tbody>
        ${listings.map(l => `<tr><td>${l.title}</td><td>${l.owner_name}</td><td>${l.location}</td><td>₹${l.rent}</td><td>${l.status}</td>
          <td><button class="btn-ghost btn-small" data-id="${l.id}">Remove</button></td></tr>`).join('')}
      </tbody></table>`;
      body.querySelectorAll('button[data-id]').forEach(btn => btn.addEventListener('click', async () => {
        await apiRequest(`/admin/listings/${btn.dataset.id}`, { method: 'DELETE' });
        showTab('listings');
      }));
    }
  }
  tabBtns.forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  showTab('users');
}
