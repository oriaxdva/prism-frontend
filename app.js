/* PRISM — логика фронтенда */
const API = 'http://127.0.0.1:5000';

const THEMES = {
  terminal: '#00ff66',
  cyan: '#00a8cc',
  pink: '#ff2fa0',
  blue: '#2f5bff',
  red: '#ff3344',
  beet: '#a0155f'
};
const THEME_NAMES = {
  terminal: 'Терминальный зелёный',
  cyan: 'Тёмно-циановый',
  pink: 'Яркий розовый',
  blue: 'Глубокий синий',
  red: 'Яростный красный',
  beet: 'Свекольно-фиолетовый'
};
const HEX_TO_THEME = Object.fromEntries(Object.entries(THEMES).map(([k, v]) => [v, k]));

/* ---------- Темы ---------- */

function applyTheme(name) {
  const color = THEMES[name] || THEMES.cyan;
  document.documentElement.style.setProperty('--accent', color);
  document.documentElement.style.setProperty('--accent-soft', color + '33');
  document.documentElement.style.setProperty('--accent-glow', color + '55');
  document.querySelectorAll('#theme-dots .dot, #theme-picker .dot').forEach(d => {
    d.classList.toggle('active', d.dataset.theme === name);
  });
}

function initTheme(name, saveServer) {
  applyTheme(name);
  localStorage.setItem('prism-theme', name);
  if (saveServer) {
    fetch(API + '/profile', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accent_color: name })
    }).catch(() => {});
  }
}

document.addEventListener('click', (e) => {
  const dot = e.target.closest('.dot');
  if (dot) initTheme(dot.dataset.theme, true);
});

/* ---------- Помощник запросов ---------- */

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    credentials: 'include',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    ...opts
  });
  let data = {};
  try { data = await res.json(); } catch (e) {}
  return { ok: res.ok, status: res.status, data };
}

function showMsg(el, text, ok) {
  if (!el) return;
  el.textContent = text;
  el.classList.remove('ok', 'err');
  if (ok === true) el.classList.add('ok');
  if (ok === false) el.classList.add('err');
}

/* ---------- Страница входа ---------- */

const authForm = document.getElementById('auth-form');
if (authForm) {
  const tabLogin = document.getElementById('tab-login');
  const tabRegister = document.getElementById('tab-register');
  const submit = document.getElementById('auth-submit');
  const msg = document.getElementById('auth-msg');
  let mode = 'login';

  const savedTheme = localStorage.getItem('prism-theme');
  if (savedTheme) applyTheme(savedTheme);

  function setMode(m) {
    mode = m;
    tabLogin.classList.toggle('active', m === 'login');
    tabRegister.classList.toggle('active', m === 'register');
    submit.textContent = m === 'login' ? 'Войти' : 'Зарегистрироваться';
  }
  tabLogin.addEventListener('click', () => setMode('login'));
  tabRegister.addEventListener('click', () => setMode('register'));

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nick = document.getElementById('a-nick').value.trim();
    const password = document.getElementById('a-pass').value;
    const path = mode === 'login' ? '/login' : '/register';
    const r = await api(path, { method: 'POST', body: JSON.stringify({ nick, password }) });
    if (r.ok) {
      window.location.href = 'main.html';
    } else {
      showMsg(msg, r.data.error || 'Ошибка', false);
    }
  });
}

/* ---------- Профиль ---------- */

const profilePage = document.getElementById('p-nick');
if (profilePage) {
  let currentTheme = 'cyan';

  async function loadProfile() {
    const r = await api('/profile');
    if (!r.ok) { window.location.href = 'index.html'; return; }
    document.getElementById('p-nick').value = r.data.nick;
    document.getElementById('p-status').value = r.data.status_text || '';
    document.getElementById('p-hide-online').checked = r.data.hide_online_status;
    document.getElementById('p-hide-read').checked = r.data.hide_read_receipts;
    document.getElementById('p-only-friends').checked = r.data.only_friends_can_dm;

    let theme = HEX_TO_THEME[r.data.accent_color] || r.data.accent_color || 'cyan';
    if (!THEMES[theme]) theme = 'cyan';
    currentTheme = theme;

    // Сетка тем в профиле
    const picker = document.getElementById('theme-picker');
    picker.innerHTML = Object.entries(THEMES).map(([key, color]) => `
      <button class="dot" data-theme="${key}" title="${THEME_NAMES[key]}"
        style="background:${color}"></button>
    `).join('');
    applyTheme(theme);

    // Автосохранение переключателей
    ['p-hide-online', 'p-hide-read', 'p-only-friends'].forEach(id => {
      document.getElementById(id).addEventListener('change', savePrivacy);
    });
  }

  async function savePrivacy() {
    const body = {
      hide_online_status: document.getElementById('p-hide-online').checked,
      hide_read_receipts: document.getElementById('p-hide-read').checked,
      only_friends_can_dm: document.getElementById('p-only-friends').checked
    };
    const r = await api('/profile', { method: 'PUT', body: JSON.stringify(body) });
    showMsg(document.getElementById('profile-msg'),
      r.ok ? 'Настройки приватности сохранены' : (r.data.error || 'Ошибка сохранения'), r.ok);
  }

  document.getElementById('btn-save-profile').addEventListener('click', async () => {
    const body = {
      accent_color: currentTheme,
      status_text: document.getElementById('p-status').value.trim()
    };
    const r = await api('/profile', { method: 'PUT', body: JSON.stringify(body) });
    showMsg(document.getElementById('profile-msg'), r.ok ? 'Сохранено!' : (r.data.error || 'Ошибка'), r.ok);
  });

  document.getElementById('btn-save-nick').addEventListener('click', async () => {
    const nick = document.getElementById('p-nick').value.trim();
    const r = await api('/profile', { method: 'PUT', body: JSON.stringify({ nick }) });
    showMsg(document.getElementById('profile-msg'),
      r.ok ? 'Ник изменён на «' + nick + '»' : (r.data.error || 'Ошибка'), r.ok);
  });

  document.getElementById('btn-change-pass').addEventListener('click', async () => {
    const msgEl = document.getElementById('pass-msg');
    const old_password = document.getElementById('p-old-pass').value;
    const new_password = document.getElementById('p-new-pass').value;
    const new_password2 = document.getElementById('p-new-pass2').value;

    if (new_password !== new_password2) {
      showMsg(msgEl, 'Новые пароли не совпадают', false);
      return;
    }
    const r = await api('/profile/password', {
      method: 'POST',
      body: JSON.stringify({ old_password, new_password })
    });
    if (r.ok) {
      showMsg(msgEl, 'Пароль обновлён', true);
      ['p-old-pass', 'p-new-pass', 'p-new-pass2'].forEach(id => document.getElementById(id).value = '');
    } else {
      showMsg(msgEl, r.data.error || 'Ошибка', false);
    }
  });

  loadProfile();
}

/* ---------- Панель (main.html) ---------- */

const workArea = document.querySelector('.work-area');
if (workArea) {
  let myId = null;
  let currentChatId = null;
  let chatTimer = null;

  // Проверка авторизации
  api('/profile').then(r => {
    if (!r.ok) { window.location.href = 'index.html'; return; }
    myId = r.data;
    const badge = document.getElementById('online-badge');
    if (badge) badge.textContent = 'Онлайн: ' + r.data.nick;
    loadStats();
    loadChats();
    chatTimer = setInterval(loadChats, 3000);
  });

  // Переключение видов
  document.querySelectorAll('.menu-item[data-view]').forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      document.querySelectorAll('.menu-item[data-view]').forEach(i => i.classList.remove('active'));
      item.classList.add('active');
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      document.getElementById('view-' + item.dataset.view).classList.add('active');
      if (item.dataset.view === 'friends') loadFriends();
      if (item.dataset.view === 'work') loadStats();
    });
  });

  async function loadStats() {
    const r = await api('/stats');
    if (!r.ok) return;
    document.getElementById('metric-messages').textContent = r.data.total_messages;
    document.getElementById('metric-users').textContent = r.data.total_users;
    document.getElementById('metric-friends').textContent = r.data.total_friends;
  }

  // ---- Чаты ----
  async function loadChats() {
    const r = await api('/chats');
    if (!r.ok) return;
    const list = document.getElementById('chat-list');
    list.innerHTML = r.data.chats.map(c => `
      <li class="chat-item ${c.id === currentChatId ? 'active' : ''}" data-id="${c.id}">
        <span class="chat-nick">${escapeHtml(c.nick)}</span>
        ${c.unread ? `<span class="unread-badge">${c.unread}</span>` : ''}
      </li>
    `).join('') || '<li class="chat-empty small">Пока нет чатов. Добавь друзей!</li>';
    list.querySelectorAll('.chat-item').forEach(el => {
      el.addEventListener('click', () => openChat(+el.dataset.id, el.dataset.nick));
    });
    loadStats();
  }

  async function openChat(id, nick) {
    currentChatId = id;
    document.getElementById('chat-empty').style.display = 'none';
    document.getElementById('chat-active').style.display = 'flex';
    document.getElementById('chat-title').textContent = nick;
    await refreshChat();
    loadChats();
  }

  async function refreshChat() {
    if (!currentChatId) return;
    const r = await api('/messages/' + currentChatId);
    if (!r.ok) return;
    const box = document.getElementById('chat-messages');
    box.innerHTML = r.data.messages.map(m => {
      const mine = m.sender_id === myId.user_id;
      return `
        <div class="msg ${mine ? 'mine' : 'theirs'}">
          <div class="msg-text">${escapeHtml(m.content)}</div>
          <div class="msg-meta">${mine ? (m.read ? '✓✓' : '✓') : ''}</div>
        </div>`;
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  setInterval(refreshChat, 3000);

  document.getElementById('msg-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('msg-input');
    const content = input.value.trim();
    if (!content || !currentChatId) return;
    const r = await api('/messages', {
      method: 'POST',
      body: JSON.stringify({ to: currentChatId, content })
    });
    if (r.ok) { input.value = ''; await refreshChat(); }
    else alert(r.data.error || 'Не отправилось');
  });

  // ---- Друзья ----
  let searchTimer = null;
  document.getElementById('friend-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(e.target.value.trim()), 300);
  });

  async function runSearch(q) {
    const box = document.getElementById('search-results');
    if (q.length < 2) { box.innerHTML = ''; return; }
    const r = await api('/users/search?q=' + encodeURIComponent(q));
    if (!r.ok) return;
    box.innerHTML = r.data.users.map(u => `
      <li class="friend-item">
        <span>${escapeHtml(u.nick)}</span>
        <button class="btn tiny" data-uid="${u.id}">+ Добавить</button>
      </li>`).join('') || '<li class="chat-empty small">Никого не найдено</li>';
    box.querySelectorAll('button[data-uid]').forEach(b => {
      b.addEventListener('click', async () => {
        const res = await api('/friends/request', {
          method: 'POST', body: JSON.stringify({ user_id: +b.dataset.uid })
        });
        b.textContent = res.ok ? 'Отправлено' : 'Ошибка';
        b.disabled = true;
      });
    });
  }

  async function loadFriends() {
    const rq = await api('/friends/requests');
    if (rq.ok) {
      const reqBox = document.getElementById('friend-requests');
      reqBox.innerHTML = rq.data.requests.map(r => `
        <li class="friend-item">
          <span>${escapeHtml(r.nick)}</span>
          <button class="btn tiny" data-req="${r.id}">✓ Принять</button>
        </li>`).join('') || '<li class="chat-empty small">Заявок нет</li>';
      reqBox.querySelectorAll('button[data-req]').forEach(b => {
        b.addEventListener('click', async () => {
          await api('/friends/accept', { method: 'POST', body: JSON.stringify({ request_id: +b.dataset.req }) });
          loadFriends();
          loadChats();
        });
      });
    }
    const fr = await api('/friends');
    if (fr.ok) {
      const listBox = document.getElementById('friends-list');
      listBox.innerHTML = fr.data.friends.map(f => `
        <li class="friend-item">
          <span>${escapeHtml(f.nick)}</span>
          <button class="btn tiny" data-write="${f.id}" data-nick="${escapeHtml(f.nick)}">Написать</button>
        </li>`).join('') || '<li class="chat-empty small">Пока никого. Найди друзей через поиск!</li>';
      listBox.querySelectorAll('button[data-write]').forEach(b => {
        b.addEventListener('click', () => {
          openChat(+b.dataset.write, b.dataset.nick);
          document.querySelector('.menu-item[data-view="chat"]').click();
        });
      });
    }
  }

  // ---- Выход ----
  const logoutBtn = document.getElementById('btn-logout');
  if (logoutBtn) logoutBtn.addEventListener('click', async () => {
    await api('/logout', { method: 'POST' });
    window.location.href = 'index.html';
  });

  // ---- Тема из профиля при загрузке ----
  api('/profile').then(r => {
    if (!r.ok) return;
    let theme = HEX_TO_THEME[r.data.accent_color] || r.data.accent_color || localStorage.getItem('prism-theme') || 'cyan';
    if (!THEMES[theme]) theme = 'cyan';
    applyTheme(theme);
    localStorage.setItem('prism-theme', theme);
  });
}

function escapeHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}
