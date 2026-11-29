/* PRISM — мессенджер: личные чаты + группы */

const API = 'http://127.0.0.1:5000';
const THEMES = {
  terminal: '#00ff66',
  cyan: '#00a8cc',
  pink: '#ff2fa0',
  blue: '#2f5bff',
  red: '#ff3344',
  beet: '#a0155f',
};
const EMOJIS = ['👍', '❤️', '🔥', '😂', '😮', '😢'];
const ROLE_LABEL = { owner: 'владелец', admin: 'админ', member: 'участник' };

let me = null;
let activeChat = null;   // id друга (личный чат)
let activeGroup = null;  // id группы
let groupInfo = null;
let chats = [];
let groups = [];
let chatCache = {};
let groupCache = {};
let editingMsgId = null;

const $ = (id) => document.getElementById(id);
const esc = (s) => (s == null ? '' : String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    credentials: 'include',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    ...opts,
  });
  if (res.status === 401 && !path.includes('/login') && !path.includes('/register') && !path.includes('/recover')) {
    location.href = 'index.html';
    throw new Error('unauthorized');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Ошибка сервера'), { data });
  return data;
}

function toast(msg, ok = true) {
  const t = $('toast');
  if (!t) { console.log(msg); return; }
  t.textContent = msg;
  t.className = 'toast show ' + (ok ? 'ok' : 'err');
  clearTimeout(t._tm);
  t._tm = setTimeout(() => { t.className = 'toast'; }, 3200);
}

function applyTheme(name) {
  if (!THEMES[name]) name = 'cyan';
  document.documentElement.style.setProperty('--accent', THEMES[name]);
  document.body.dataset.theme = name;
  localStorage.setItem('prism_theme', name);
  document.querySelectorAll('.dot').forEach((d) => d.classList.toggle('active', d.dataset.theme === name));
  document.querySelectorAll('.theme-card').forEach((c) => c.classList.toggle('active', c.dataset.theme === name));
}

function initThemeDots() {
  document.querySelectorAll('.dot').forEach((d) => d.addEventListener('click', () => {
    applyTheme(d.dataset.theme);
    if (me) api('/profile', { method: 'PUT', body: JSON.stringify({ accent_color: d.dataset.theme }) }).catch(() => {});
  }));
}

function avatarColor(nick) {
  let h = 0;
  for (const ch of nick) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return 'hsl(' + h + ', 70%, 55%)';
}

function initials(nick) {
  return (nick || '?').slice(0, 2).toUpperCase();
}

/* ================= АВТОРИЗАЦИЯ (index.html) ================= */

function initAuthPage() {
  applyTheme(localStorage.getItem('prism_theme') || 'cyan');
  initThemeDots();
  const show = (which) => {
    $('login-form').style.display = which === 'login' ? '' : 'none';
    $('register-form').style.display = which === 'register' ? '' : 'none';
    $('auth-error').textContent = '';
  };
  $('show-register').onclick = (e) => { e.preventDefault(); show('register'); };
  $('show-login').onclick = (e) => { e.preventDefault(); show('login'); };

  $('register-form').onsubmit = async (e) => {
    e.preventDefault();
    const nick = $('reg-nick').value.trim();
    const p1 = $('reg-pass').value, p2 = $('reg-pass2').value;
    if (p1 !== p2) { $('auth-error').textContent = 'Пароли не совпадают'; return; }
    try {
      await api('/register', { method: 'POST', body: JSON.stringify({ nick, password: p1 }) });
      location.href = 'main.html';
    } catch (err) { $('auth-error').textContent = err.message; }
  };

  $('login-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/login', { method: 'POST', body: JSON.stringify({ nick: $('login-nick').value.trim(), password: $('login-pass').value }) });
      location.href = 'main.html';
    } catch (err) {
      $('auth-error').textContent = err.message;
      $('recover-block').style.display = err.data && err.data.has_recovery ? '' : 'none';
    }
  };

  $('btn-recover').onclick = async () => {
    try {
      await api('/recover', { method: 'POST', body: JSON.stringify({ nick: $('login-nick').value.trim(), code: $('recover-code').value }) });
      location.href = 'main.html';
    } catch (err) { $('auth-error').textContent = err.message; }
  };
}

/* ================= ПАНЕЛЬ (main.html) ================= */

function showView(name) {
  document.querySelectorAll('.menu-item').forEach((m) => m.classList.toggle('active', m.dataset.view === name));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
}

function initPanel() {
  applyTheme(localStorage.getItem('prism_theme') || 'cyan');
  initThemeDots();

  document.querySelectorAll('.menu-item').forEach((m) =>
    m.addEventListener('click', (e) => { e.preventDefault(); showView(m.dataset.view); }));

  $('btn-logout').onclick = async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    location.href = 'index.html';
  };
  $('btn-support').onclick = () => toast('Техподдержка: опишите проблему — и она станет задачей в «В работе»');

  initProfileView();
  initFriendsView();
  initChatView();
  initGroupsView();

  refreshEverything();
  pollTimer = setInterval(refreshCurrent, 3000);
}

async function refreshEverything() {
  try {
    const d = await api('/me');
    me = d.user;
    updateProfileCard();
    document.documentElement.style.setProperty('--accent', THEMES[me.accent_color] || THEMES.cyan);
    document.querySelectorAll('.dot').forEach((x) => x.classList.toggle('active', x.dataset.theme === me.accent_color));
    await Promise.all([loadChats(), loadGroups(), loadBadges(), loadEvents(), fillProfileView()]);
  } catch (e) { /* редирект уже выполнен в api() */ }
}

function updateProfileCard() {
  $('my-avatar').textContent = initials(me.nick);
  $('my-avatar').style.background = avatarColor(me.nick);
  $('my-nick').textContent = me.nick;
  $('my-status').textContent = me.status || 'онлайн';
}

async function loadBadges() {
  const d = await api('/stats');
  const fr = await api('/friends/requests');
  setBadge('badge-chats', d.unread_private > 0 ? d.unread_private : '');
  setBadge('badge-groups', d.unread_groups > 0 ? d.unread_groups : '');
  setBadge('badge-friends', fr.requests.length > 0 ? fr.requests.length : '');
  $('metric-friends').textContent = d.total_friends;
  $('metric-groups').textContent = d.total_groups;
  $('metric-unread').textContent = d.unread;
}

function setBadge(id, val) {
  const b = $(id);
  b.style.display = val ? '' : 'none';
  b.textContent = val;
}

async function loadEvents() {
  const d = await api('/events');
  const ul = $('events-list');
  if (!d.events.length) { ul.innerHTML = '<li class="event-empty">Пока тихо…</li>'; return; }
  ul.innerHTML = d.events.map((e) =>
    '<li class="event-item"><span class="ev-time">' + esc((e.created_at || '').slice(5, 16)) + '</span>' + esc(e.message) + '</li>'
  ).join('');
}

/* ================= ЛИЧНЫЕ ЧАТЫ ================= */

function initChatView() {
  $('chat-search').oninput = () => renderChatList();
  $('msg-form').onsubmit = async (e) => {
    e.preventDefault();
    const text = $('msg-input').value.trim();
    if (!text || activeChat == null) return;
    try {
      await api('/messages', { method: 'POST', body: JSON.stringify({ to: activeChat, content: text }) });
      $('msg-input').value = '';
      await loadMessages(activeChat, true);
    } catch (err) { toast(err.message, false); }
  };
  $('msg-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('msg-form').requestSubmit(); }
  });
}

async function loadChats() {
  const d = await api('/chats');
  chats = d.chats;
  renderChatList();
}

function renderChatList() {
  const q = ($('chat-search').value || '').toLowerCase();
  const sorted = [...chats].sort((a, b) => (b.last_at || '').localeCompare(a.last_at || ''));
  const ul = $('chat-list');
  ul.innerHTML = sorted
    .filter((c) => c.nick.toLowerCase().includes(q))
    .map((c) =>
      '<li class="chat-item' + (activeChat === c.id ? ' active' : '') + '" data-id="' + c.id + '">' +
      '<div class="avatar sm" style="background:' + avatarColor(c.nick) + '">' + esc(initials(c.nick)) + '</div>' +
      '<div class="ci-body"><div class="ci-top"><span class="ci-nick">' + esc(c.nick) + '</span>' +
      (c.online ? '<span class="online-dot"></span>' : '') +
      (c.unread ? '<span class="unread-pill">' + c.unread + '</span>' : '') + '</div>' +
      '<div class="ci-preview">' + esc(c.last_content ? c.last_content.slice(0, 40) : 'нет сообщений') + '</div></div></li>'
    ).join('') || '<li class="event-empty">Пока нет друзей</li>';
  ul.querySelectorAll('.chat-item').forEach((li) =>
    li.onclick = () => openChat(Number(li.dataset.id)));
}

async function openChat(fid) {
  activeChat = activeGroup = null; activeGroup = undefined;
  activeChat = fid;
  $('group-active').style.display = 'none';
  showView('chat');
  $('chat-empty').style.display = 'none';
  $('chat-active').style.display = '';
  const c = chats.find((x) => x.id === fid);
  $('chat-title').textContent = c ? c.nick : 'Чат';
  $('group-empty').style.display = '';
  await loadMessages(fid, true);
  renderChatList();
}

async function loadMessages(fid, scroll) {
  const d = await api('/messages/' + fid);
  chatCache[fid] = d.messages;
  renderMessages($('chat-messages'), d.messages, 'private', scroll);
}

/* ================= ГРУППЫ ================= */

function initGroupsView() {
  $('group-create-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const d = await api('/groups', { method: 'POST', body: JSON.stringify({ name: $('group-name-input').value.trim() }) });
      $('group-name-input').value = '';
      toast('Группа создана! Код: ' + d.invite_code);
      await loadGroups();
      openGroup(d.id);
    } catch (err) { toast(err.message, false); }
  };
  $('group-join-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const d = await api('/groups/join', { method: 'POST', body: JSON.stringify({ code: $('group-code-input').value.trim() }) });
      $('group-code-input').value = '';
      toast('Вы вошли в «' + d.name + '»');
      await loadGroups();
      openGroup(d.id);
    } catch (err) { toast(err.message, false); }
  };
  $('gmsg-form').onsubmit = async (e) => {
    e.preventDefault();
    const text = $('gmsg-input').value.trim();
    if (!text || activeGroup == null) return;
    try {
      await api('/groups/' + activeGroup + '/messages', { method: 'POST', body: JSON.stringify({ content: text }) });
      $('gmsg-input').value = '';
      await loadGroupMessages(activeGroup, true);
    } catch (err) { toast(err.message, false); }
  };
  $('gmsg-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('gmsg-form').requestSubmit(); }
  });
  $('btn-copy-code').onclick = () => {
    navigator.clipboard.writeText($('invite-code').textContent).then(() => toast('Код скопирован'));
  };
  $('btn-rename-group').onclick = async () => {
    const name = prompt('Новое название группы:');
    if (!name) return;
    try { await api('/groups/' + activeGroup, { method: 'PUT', body: JSON.stringify({ name }) }); toast('Группа переименована'); await loadGroups(); await loadGroupInfo(activeGroup); }
    catch (err) { toast(err.message, false); }
  };
  $('btn-add-member').onclick = async () => {
    const nick = prompt('Ник пользователя для добавления:');
    if (!nick) return;
    try {
      await api('/groups/' + activeGroup + '/members', { method: 'POST', body: JSON.stringify({ nick }) });
      toast(nick + ' добавлен в группу');
      await loadGroupInfo(activeGroup);
      await loadGroupMessages(activeGroup, false);
    } catch (err) { toast(err.message, false); }
  };
  $('btn-leave-group').onclick = async () => {
    if (!confirm('Покинуть группу? Если вы владелец, права перейдут другому участнику.')) return;
    try {
      await api('/groups/' + activeGroup + '/leave', { method: 'POST' });
      activeGroup = null;
      $('group-empty').style.display = '';
      $('group-active').style.display = 'none';
      await loadGroups();
      toast('Вы покинули группу');
    } catch (err) { toast(err.message, false); }
  };
  $('btn-delete-group').onclick = async () => {
    if (!confirm('Удалить группу навсегда? Все сообщения будут потеряны.')) return;
    try {
      await api('/groups/' + activeGroup, { method: 'DELETE' });
      activeGroup = null;
      $('group-empty').style.display = '';
      $('group-active').style.display = 'none';
      await loadGroups();
      toast('Группа удалена');
    } catch (err) { toast(err.message, false); }
  };
}

async function loadGroups() {
  const d = await api('/groups');
  groups = d.groups;
  renderGroupList();
}

function renderGroupList() {
  const sorted = [...groups].sort((a, b) => (b.last_at || '').localeCompare(a.last_at || ''));
  const ul = $('group-list');
  ul.innerHTML = sorted.map((g) =>
    '<li class="chat-item' + (activeGroup === g.id ? ' active' : '') + '" data-id="' + g.id + '">' +
    '<div class="avatar sm group-av">#</div>' +
    '<div class="ci-body"><div class="ci-top"><span class="ci-nick">' + esc(g.name) + '</span>' +
    (g.unread ? '<span class="unread-pill">' + g.unread + '</span>' : '') + '</div>' +
    '<div class="ci-preview">' + (g.last_nick ? esc(g.last_nick) + ': ' : '') + esc(g.last_content ? g.last_content.slice(0, 40) : 'нет сообщений') + '</div></div></li>'
  ).join('') || '<li class="event-empty">Создайте группу или войдите по коду</li>';
  ul.querySelectorAll('.chat-item').forEach((li) =>
    li.onclick = () => openGroup(Number(li.dataset.id)));
}

async function openGroup(gid) {
  activeChat = null;
  activeGroup = gid;
  showView('groups');
  $('chat-empty').style.display = '';
  $('chat-active').style.display = 'none';
  $('group-empty').style.display = 'none';
  $('group-active').style.display = '';
  await loadGroupInfo(gid);
  await loadGroupMessages(gid, true);
  renderGroupList();
}

async function loadGroupInfo(gid) {
  groupInfo = await api('/groups/' + gid);
  $('group-title').textContent = groupInfo.name;
  $('group-count').textContent = groupInfo.members.length + ' участн.';
  renderMembers();
}

function renderMembers() {
  const ul = $('members-list');
  const myRole = groupInfo.my_role;
  const isAdmin = myRole === 'owner' || myRole === 'admin';
  const hasCode = 'invite_code' in groupInfo;
  $('invite-code').textContent = hasCode ? groupInfo.invite_code : '—';
  $('btn-copy-code').style.display = hasCode ? '' : 'none';
  $('btn-rename-group').style.display = myRole === 'owner' ? '' : 'none';
  $('btn-add-member').style.display = isAdmin ? '' : 'none';
  $('btn-delete-group').style.display = myRole === 'owner' ? '' : 'none';
  $('btn-leave-group').style.display = myRole === 'owner' ? 'none' : '';

  ul.innerHTML = groupInfo.members.map((m) => {
    let actions = '';
    if (isAdmin && m.id !== me.id && myRole === 'owner') {
      actions += '<button class="mbtn" data-act="kick" data-uid="' + m.id + '" title="Исключить">✕</button>';
      if (m.role !== 'owner') {
        actions += '<button class="mbtn" data-act="role" data-uid="' + m.id + '" data-to="' + (m.role === 'admin' ? 'member' : 'admin') + '" title="' + (m.role === 'admin' ? 'Снять админа' : 'Сделать админом') + '">' + (m.role === 'admin' ? '⬇' : '⬆') + '</button>';
      }
    } else if (myRole === 'admin' && m.role === 'member') {
      actions += '<button class="mbtn" data-act="kick" data-uid="' + m.id + '" title="Исключить">✕</button>';
    }
    return '<li class="member-item">' +
      '<div class="avatar xs" style="background:' + avatarColor(m.nick) + '">' + esc(initials(m.nick)) + '</div>' +
      '<div class="mi-body"><span class="mi-nick">' + esc(m.nick) + (m.online ? '<i class="online-dot"></i>' : '') + '</span>' +
      '<span class="mi-role r-' + m.role + '">' + ROLE_LABEL[m.role] + '</span></div>' +
      '<div class="mi-actions">' + actions + '</div></li>';
  }).join('');

  ul.querySelectorAll('.mbtn').forEach((b) => {
    b.onclick = async () => {
      const uid = Number(b.dataset.uid);
      try {
        if (b.dataset.act === 'kick') {
          if (!confirm('Исключить участника из группы?')) return;
          await api('/groups/' + activeGroup + '/members/' + uid, { method: 'DELETE' });
          toast('Участник исключён');
        } else {
          await api('/groups/' + activeGroup + '/members/' + uid, { method: 'PUT', body: JSON.stringify({ role: b.dataset.to }) });
          toast(b.dataset.to === 'admin' ? 'Назначен админом' : 'Права админа сняты');
        }
        await loadGroupInfo(activeGroup);
        await loadGroupMessages(activeGroup, false);
      } catch (err) { toast(err.message, false); }
    };
  });
}

async function loadGroupMessages(gid, scroll) {
  const d = await api('/groups/' + gid + '/messages');
  groupCache[gid] = d.messages;
  renderMessages($('group-messages'), d.messages, 'group', scroll);
}

/* ================= ОБЩИЙ РЕНДЕР СООБЩЕНИЙ ================= */

function dayLabel(iso) {
  if (!iso) return '';
  const d = iso.slice(0, 10);
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const todayStr = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
  if (d === todayStr) return 'Сегодня';
  const y = new Date(today); y.setDate(today.getDate() - 1);
  const yStr = y.getFullYear() + '-' + pad(y.getMonth() + 1) + '-' + pad(y.getDate());
  if (d === yStr) return 'Вчера';
  return d.split('-').reverse().join('.');
}

function renderMessages(container, messages, kind, scroll) {
  const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 60;
  let lastDay = '';
  container.innerHTML = messages.map((m) => {
    let html = '';
    const day = dayLabel(m.sent_at);
    if (day && day !== lastDay) {
      html += '<div class="day-divider"><span>' + esc(day) + '</span></div>';
      lastDay = day;
    }
    if (m.sender_id == null) {
      html += '<div class="sys-line">' + esc(m.content) + '</div>';
      return html;
    }
    html += msgBubble(m, kind);
    return html;
  }).join('');
  bindBubbleEvents(container, kind, messages);
  if (scroll || atBottom) container.scrollTop = container.scrollHeight;
}

function msgBubble(m, kind) {
  const cls = 'msg-row ' + (m.mine ? 'mine' : 'theirs');
  const sender = kind === 'group' && !m.mine
    ? '<div class="msg-sender">' + esc(m.sender_nick) + '</div>' : '';
  const meta = m.mine
    ? '<span class="msg-meta">' + (m.edited ? 'изм. · ' : '') + esc((m.sent_at || '').slice(11, 16)) +
      (m.deleted ? '' : ' <span class="ticks">✓</span>') + '</span>'
    : '<span class="msg-meta">' + (m.edited ? 'изм. · ' : '') + esc((m.sent_at || '').slice(11, 16)) + '</span>';
  const body = m.deleted
    ? '<div class="msg-text deleted">Сообщение удалено</div>'
    : '<div class="msg-text" id="mtext-' + m.id + '">' + esc(m.content) + '</div>';
  const chips = (m.reactions || []).map((r) =>
    '<button class="chip' + (r.mine ? ' mine' : '') + '" data-rid="' + m.id + '" data-emoji="' + r.emoji + '">' +
    r.emoji + ' ' + r.count + '</button>').join('');
  const toolbar = m.deleted ? '' :
    '<div class="msg-toolbar" id="tb-' + m.id + '">' +
    '<button class="tbtn react" data-tid="' + m.id + '" title="Реакция">🙂</button>' +
    (m.mine ? '<button class="tbtn edit" data-tid="' + m.id + '" title="Изменить">✏️</button>' : '') +
    '<button class="tbtn hide" data-tid="' + m.id + '" title="Удалить у себя">🗑️</button>' +
    (m.mine ? '<button class="tbtn delall" data-tid="' + m.id + '" title="Удалить у всех">💥</button>' : '') +
    '</div>';
  const pickerAnchor = '<span class="picker-anchor" data-pa="' + m.id + '"></span>';
  return '<div class="' + cls + '" data-mid="' + m.id + '">' + sender +
    '<div class="msg-bubble">' + toolbar + body + meta + (chips ? '<div class="chips">' + chips + '</div>' : '') + '</div>' + pickerAnchor + '</div>';
}

function bindBubbleEvents(container, kind, messages) {
  const byId = Object.fromEntries(messages.map((m) => [m.id, m]));
  container.querySelectorAll('.msg-bubble').forEach((b) => {
    b.onclick = (e) => {
      if (e.target.closest('.tbtn, .chip')) return;
      container.querySelectorAll('.msg-bubble.selected').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
    };
  });
  container.querySelectorAll('.tbtn.react').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); openPicker(b, Number(b.dataset.tid)); };
  });
  container.querySelectorAll('.tbtn.edit').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); startEdit(Number(b.dataset.tid), byId, container, kind); };
  });
  container.querySelectorAll('.tbtn.hide').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      try {
        await api('/messages/' + b.dataset.tid + '/hide', { method: 'POST' });
        if (kind === 'private') await loadMessages(activeChat, false);
        else await loadGroupMessages(activeGroup, false);
        toast('Сообщение скрыто у вас');
      } catch (err) { toast(err.message, false); }
    };
  });
  container.querySelectorAll('.tbtn.delall').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('Удалить сообщение у всех участников?')) return;
      try {
        await api('/messages/' + b.dataset.tid + '/delete_all', { method: 'POST' });
        if (kind === 'private') await loadMessages(activeChat, false);
        else await loadGroupMessages(activeGroup, false);
      } catch (err) { toast(err.message, false); }
    };
  });
  container.querySelectorAll('.chip').forEach((c) => {
    c.onclick = async (e) => {
      e.stopPropagation();
      try {
        await api('/messages/' + c.dataset.rid + '/reaction', { method: 'POST', body: JSON.stringify({ emoji: c.dataset.emoji }) });
        await reloadActive(false);
      } catch (err) { toast(err.message, false); }
    };
  });
}

async function reloadActive(scroll) {
  if (activeChat != null) await loadMessages(activeChat, scroll);
  if (activeGroup != null) await loadGroupMessages(activeGroup, scroll);
}

function startEdit(mid, byId, container, kind) {
  const m = byId[mid];
  if (!m || m.mine !== true || editingMsgId) return;
  editingMsgId = mid;
  const textEl = $('mtext-' + mid);
  const wrap = document.createElement('div');
  wrap.className = 'edit-box';
  wrap.innerHTML = '<textarea class="edit-area">' + esc(m.content) + '</textarea>' +
    '<div class="edit-hint">Enter — сохранить, Escape — отменить</div>';
  textEl.replaceWith(wrap);
  const ta = wrap.querySelector('.edit-area');
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  const save = async () => {
    const val = ta.value.trim();
    editingMsgId = null;
    if (!val || val === m.content) { await reloadActive(false); return; }
    try {
      await api('/messages/' + mid + '/edit', { method: 'POST', body: JSON.stringify({ content: val }) });
      await reloadActive(false);
      toast('Сообщение изменено');
    } catch (err) { toast(err.message, false); await reloadActive(false); }
  };
  const cancel = async () => { editingMsgId = null; await reloadActive(false); };
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); }
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
  });
  ta.addEventListener('blur', () => { if (editingMsgId === mid) cancel(); });
}

/* ---------- Пикер эмодзи ---------- */

function openPicker(btn, msgId) {
  const picker = $('emoji-picker');
  picker.innerHTML = EMOJIS.map((e) => '<button class="ep-btn" data-e="' + e + '">' + e + '</button>').join('');
  const r = btn.getBoundingClientRect();
  picker.style.left = Math.max(8, r.left - 40) + 'px';
  picker.style.top = (r.bottom + 6) + 'px';
  picker.style.display = '';
  picker.querySelectorAll('.ep-btn').forEach((b) => {
    b.onclick = async () => {
      picker.style.display = 'none';
      try {
        await api('/messages/' + msgId + '/reaction', { method: 'POST', body: JSON.stringify({ emoji: b.dataset.e }) });
        await reloadActive(false);
      } catch (err) { toast(err.message, false); }
    };
  });
}

document.addEventListener('click', (e) => {
  const p = $('emoji-picker');
  if (p && !p.contains(e.target) && !e.target.closest('.tbtn.react')) p.style.display = 'none';
});

/* ================= ДРУЗЬЯ ================= */

function initFriendsView() {
  let searchTimer = null;
  $('friend-search').oninput = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(doSearch, 300);
  };
}

async function doSearch() {
  const q = $('friend-search').value.trim();
  const ul = $('search-results');
  if (q.length < 2) { ul.innerHTML = ''; return; }
  const d = await api('/users/search?q=' + encodeURIComponent(q));
  ul.innerHTML = d.users.map((u) =>
    '<li class="friend-item"><span class="fi-nick">' + esc(u.nick) + '</span>' +
    '<button class="btn-tiny" data-add="' + u.id + '">+ Добавить</button></li>').join('');
  ul.querySelectorAll('[data-add]').forEach((b) => {
    b.onclick = async () => {
      try { await api('/friends/request', { method: 'POST', body: JSON.stringify({ user_id: Number(b.dataset.add) }) }); toast('Заявка отправлена'); b.textContent = 'Отправлено'; b.disabled = true; }
      catch (err) { toast(err.message, false); }
    };
  });
}

async function fillFriendsView() {
  const fr = await api('/friends/requests');
  const f = await api('/friends');
  const myIds = new Set(f.friends.map((x) => x.id));
  const reqUl = $('friend-requests');
  reqUl.innerHTML = fr.requests.map((r) =>
    '<li class="friend-item"><span class="fi-nick">' + esc(r.nick) + '</span>' +
    '<span><button class="btn-tiny" data-acc="' + r.id + '">✓ Принять</button> ' +
    '<button class="btn-tiny warn" data-dec="' + r.id + '">✕</button></span></li>').join('') ||
    '<li class="event-empty">Заявок нет</li>';
  reqUl.querySelectorAll('[data-acc]').forEach((b) => {
    b.onclick = async () => {
      try { await api('/friends/accept', { method: 'POST', body: JSON.stringify({ request_id: Number(b.dataset.acc) }) }); await refreshEverything(); fillFriendsView(); toast('Заявка принята'); }
      catch (err) { toast(err.message, false); }
    };
  });
  reqUl.querySelectorAll('[data-dec]').forEach((b) => {
    b.onclick = async () => {
      try { await api('/friends/decline', { method: 'POST', body: JSON.stringify({ request_id: Number(b.dataset.dec) }) }); await refreshEverything(); fillFriendsView(); }
      catch (err) { toast(err.message, false); }
    };
  });
  const fl = $('friends-list');
  fl.innerHTML = f.friends.map((u) =>
    '<li class="friend-item"><span class="fi-nick">' + esc(u.nick) + '</span>' +
    '<span><button class="btn-tiny" data-msg="' + u.id + '">Написать</button> ' +
    '<button class="btn-tiny warn" data-unfr="' + u.id + '">✕</button></span></li>').join('') ||
    '<li class="event-empty">Добавьте кого-нибудь через поиск</li>';
  fl.querySelectorAll('[data-msg]').forEach((b) => { b.onclick = () => openChat(Number(b.dataset.msg)); });
  fl.querySelectorAll('[data-unfr]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Удалить из друзей?')) return;
      try { await api('/friends/remove', { method: 'POST', body: JSON.stringify({ user_id: Number(b.dataset.unfr) }) }); await refreshEverything(); fillFriendsView(); }
      catch (err) { toast(err.message, false); }
    };
  });
}

/* ================= ПРОФИЛЬ ================= */

function initProfileView() {
  $('btn-save-nick').onclick = async () => {
    try { await api('/profile', { method: 'PUT', body: JSON.stringify({ nick: $('prof-nick').value.trim() }) }); me.nick = $('prof-nick').value.trim(); updateProfileCard(); toast('Ник изменён'); }
    catch (err) { toast(err.message, false); }
  };
  $('btn-save-status').onclick = async () => {
    try { await api('/profile', { method: 'PUT', body: JSON.stringify({ status: $('prof-status').value.trim() }) }); me.status = $('prof-status').value.trim(); updateProfileCard(); toast('Статус сохранён'); }
    catch (err) { toast(err.message, false); }
  };
  $('btn-save-pass').onclick = async () => {
    if ($('pass-new').value !== $('pass-new2').value) { toast('Пароли не совпадают', false); return; }
    try {
      await api('/profile/password', { method: 'POST', body: JSON.stringify({ old: $('pass-old').value, new: $('pass-new').value }) });
      $('pass-old').value = $('pass-new').value = $('pass-new2').value = '';
      toast('Пароль изменён');
    } catch (err) { toast(err.message, false); }
  };
  $('btn-save-rec').onclick = async () => {
    try {
      await api('/profile/recovery', { method: 'POST', body: JSON.stringify({ code: $('rec-code').value, password: $('rec-pass').value }) });
      $('rec-code').value = $('rec-pass').value = '';
      me.has_recovery = 1;
      $('recovery-state').textContent = 'Код задан ✓ (заменить можно здесь же)';
      toast('Секретный код сохранён');
    } catch (err) { toast(err.message, false); }
  };
  const grid = $('theme-grid');
  const names = { terminal: 'Неоновый зелёный', cyan: 'Тёмно-циановый', pink: 'Яркий розовый', blue: 'Глубокий синий', red: 'Яростный красный', beet: 'Свекольно-фиолетовый' };
  grid.innerHTML = Object.entries(THEMES).map(([k, v]) =>
    '<button class="theme-card" data-theme="' + k + '"><span class="tc-swatch" style="background:' + v + '"></span>' + names[k] + '</button>').join('');
  grid.querySelectorAll('.theme-card').forEach((c) => {
    c.onclick = () => {
      applyTheme(c.dataset.theme);
      api('/profile', { method: 'PUT', body: JSON.stringify({ accent_color: c.dataset.theme }) }).catch(() => {});
    };
  });
  document.querySelectorAll('.toggle').forEach((t) => {
    t.onclick = async () => {
      const on = !t.classList.contains('on');
      t.classList.toggle('on', on);
      try {
        await api('/profile', { method: 'PUT', body: JSON.stringify({ [t.dataset.key]: on }) });
        me[t.dataset.key] = on ? 1 : 0;
      } catch (err) { t.classList.toggle('on', !on); toast(err.message, false); }
    };
  });
}

async function fillProfileView() {
  $('prof-nick').value = me.nick;
  $('prof-status').value = me.status || '';
  $('tg-dm').classList.toggle('on', !!me.only_friends_can_dm);
  $('tg-hs').classList.toggle('on', !!me.hide_status);
  $('tg-hr').classList.toggle('on', !!me.hide_reads);
  $('recovery-state').textContent = me.has_recovery ? 'Код задан ✓ (заменить можно здесь же)' : 'Код пока не задан';
  document.querySelectorAll('.theme-card').forEach((c) => c.classList.toggle('active', c.dataset.theme === me.accent_color));
  await fillFriendsView();
}

/* ================= ОБНОВЛЕНИЕ И СТАРТ ================= */

let lastView = 'work';

document.querySelectorAll('.menu-item').forEach((m) => {
  m.addEventListener('click', () => { lastView = m.dataset.view; });
});

async function refreshCurrent() {
  if (!me) return;
  try {
    const openView = document.querySelector('.view.active');
    if (openView && openView.id === 'view-chat' && activeChat != null) await loadMessages(activeChat, false);
    if (openView && openView.id === 'view-groups' && activeGroup != null) {
      await loadGroupMessages(activeGroup, false);
      await loadGroupInfo(activeGroup);
    }
    await loadChats();
    await loadGroups();
    await loadBadges();
    if (lastView === 'work') await loadEvents();
  } catch (e) { /* тихо: сеть моргнула */ }
}

document.addEventListener('DOMContentLoaded', () => {
  const isPanel = !!document.getElementById('sidebar');
  if (isPanel) initPanel();
  else initAuthPage();
});
