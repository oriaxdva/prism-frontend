/* Prism — логика фронтенда. Вход, мессенджер, друзья, группы, профиль. */

const API = "http://127.0.0.1:5000";
const THEMES = ["midnight", "ocean", "forest", "sunset", "grape", "mono"];
const EMOJIS = ["👍", "❤️", "🔥", "😂", "😮", "😢"];

const $ = (id) => document.getElementById(id);

let state = {
  me: null,
  view: "dashboard",
  chats: [], chatsFiltered: [],
  activeChat: null, chatMessages: [],
  groups: [], activeGroup: null, groupInfo: null, groupMessages: [],
  friends: [], requests: [],
  selected: [],           // выделенные сообщения для пересылки
  forwardSource: null,    // "chat" | "group"
  replyTarget: null,
};

/* ---------- Сеть ---------- */

async function api(path, opts = {}) {
  opts.credentials = "include";
  if (opts.body && typeof opts.body === "object") {
    opts.body = JSON.stringify(opts.body);
    opts.headers = { "Content-Type": "application/json" };
  }
  const r = await fetch(API + path, opts);
  let data = {};
  try { data = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error(data.message || data.error || "Ошибка сервера");
  return data;
}

function toast(text, ms = 3000) {
  const t = $("toast");
  t.textContent = text;
  t.classList.remove("hidden");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.add("hidden"), ms);
}

/* ---------- Страница входа ---------- */

function onIndex() { return !!$("login-username"); }

function switchAuth(which) {
  const login = which === "login";
  $("login-view").classList.toggle("hidden", !login);
  $("register-view").classList.toggle("hidden", login);
}

if (onIndex()) {
  $("login-btn").onclick = doLogin;
  $("register-btn").onclick = doRegister;
  $("recover-btn").onclick = doRecover;
  $("login-password").addEventListener("keydown", (e) => { if (e.key === "Enter") doLogin(); });
  $("recover-code").addEventListener("keydown", (e) => { if (e.key === "Enter") doRecover(); });
  api("/me").then(() => { location.href = "main.html"; }).catch(() => {});
}

async function doLogin() {
  const err = $("login-error");
  err.textContent = "";
  try {
    const d = await api("/login", { method: "POST", body: {
      username: $("login-username").value, password: $("login-password").value }});
    location.href = "main.html";
  } catch (e) {
    err.textContent = e.message;
    if (e.message.includes("секретный код")) {
      $("recover-block").classList.remove("hidden");
      $("recover-code").focus();
    }
  }
}

async function doRecover() {
  const err = $("recover-error");
  err.textContent = "";
  try {
    await api("/recover", { method: "POST", body: {
      username: $("login-username").value, code: $("recover-code").value }});
    location.href = "main.html";
  } catch (e) { err.textContent = e.message; }
}

async function doRegister() {
  const err = $("register-error");
  err.textContent = "";
  if ($("reg-password").value !== $("reg-password2").value) {
    err.textContent = "Пароли не совпадают"; return;
  }
  try {
    await api("/register", { method: "POST", body: {
      username: $("reg-username").value, password: $("reg-password").value }});
    location.href = "main.html";
  } catch (e) { err.textContent = e.message; }
}

/* ---------- Панель ---------- */

function onPanel() { return !!document.querySelector(".sidebar"); }

function setTheme(name) {
  if (!THEMES.includes(name)) name = "midnight";
  document.body.dataset.theme = name;
  document.querySelectorAll(".theme-dot").forEach(d =>
    d.classList.toggle("active", d.dataset.theme === name));
  localStorage.setItem("prism-theme", name);
  if (state.me) api("/profile", { method: "PUT", body: { theme: name } }).catch(() => {});
}

function showView(name) {
  state.view = name;
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + name));
  document.querySelectorAll(".nav-btn[data-view]").forEach(b =>
    b.classList.toggle("active", b.dataset.view === name));
  refreshView();
}

function switchToPanel(d) {
  state.me = d;
  $("side-username").textContent = d.username;
  $("side-status").textContent = d.status || "";
  $("side-avatar").textContent = d.username.slice(0, 2).toUpperCase();
  setTheme(d.theme);
  showView("dashboard");
  pollLoop();
}

if (onPanel()) {
  api("/me").then(switchToPanel).catch(() => { location.href = "index.html"; });

  document.querySelectorAll(".nav-btn[data-view]").forEach(b =>
    b.onclick = () => showView(b.dataset.view));
  document.querySelectorAll(".theme-dot").forEach(d =>
    d.onclick = () => setTheme(d.dataset.theme));
  $("logout-btn").onclick = async () => {
    await api("/logout", { method: "POST" }).catch(() => {});
    location.href = "index.html";
  };
  $("help-btn").onclick = () => toast("Prism: чаты, друзья, группы. Профиль — ник, пароль, приватность, секретный код.");

  bindChats();
  bindFriends();
  bindGroups();
  bindProfile();
  bindForwardModal();
  bindEmojiPicker();
}

async function pollLoop() {
  try {
    const [chats, friends, req, events] = await Promise.all([
      api("/chats"), api("/friends"), api("/friends/requests"), api("/events")]);
    state.chats = chats.chats;
    state.friends = friends.friends;
    state.requests = req.requests;
    renderBadges();
    if (state.view === "dashboard") renderDashboard(events.events);
    if (state.view === "chats") { renderChatList(); if (state.activeChat) refreshActiveChat(); }
    if (state.view === "friends") renderFriends();
    if (state.view === "groups") { renderGroupList(); if (state.activeGroup) refreshActiveGroup(); }
  } catch (e) { /* сеть моргнула — попробуем в следующий тик */ }
  setTimeout(pollLoop, 3000);
}

function renderBadges() {
  const unread = state.chats.reduce((s, c) => s + (c.unread || 0), 0);
  setBadge("badge-chats", unread);
  setBadge("badge-friends", state.requests.length);
  const groupUnread = state.chats.filter(c => c.is_group).reduce((s, c) => s + (c.unread || 0), 0);
  setBadge("badge-groups", groupUnread);
}

function setBadge(id, n) {
  const b = $(id);
  if (!b) return;
  b.textContent = n > 0 ? n : "";
  b.classList.toggle("hidden", !(n > 0));
}

async function refreshView() {
  if (state.view === "dashboard") {
    const [chats, friends, req] = await Promise.all([
      api("/chats"), api("/friends"), api("/friends/requests")]).catch(() => [null, null, null]) || [];
    if (chats) { state.chats = chats.chats; state.friends = friends.friends; state.requests = req.requests; renderBadges(); }
    const e = await api("/events").catch(() => ({ events: [] }));
    renderDashboard(e.events);
  }
  if (state.view === "chats") { const d = await api("/chats"); state.chats = d.chats; renderChatList(); if (state.activeChat) refreshActiveChat(); }
  if (state.view === "friends") { await loadFriendsData(); renderFriends(); }
  if (state.view === "groups") { renderGroupList(); if (state.activeGroup) refreshActiveGroup(); }
  if (state.view === "profile") loadProfile();
}

function renderDashboard(events) {
  $("m-unread").textContent = state.chats.reduce((s, c) => s + (c.unread || 0), 0);
  $("m-friends").textContent = state.friends.length;
  $("m-groups").textContent = state.chats.filter(c => c.is_group).length;
  $("m-requests").textContent = state.requests.length;
  const list = $("events-list");
  if (!events.length) { list.innerHTML = '<div class="empty">Пока тихо. Напиши кому-нибудь!</div>'; return; }
  list.innerHTML = events.map(ev =>
    `<div class="event-row"><div>${esc(ev.text)}</div><div class="event-meta">${esc(ev.chat)} · ${fmtTime(ev.created_at)}</div></div>`).join("");
}

/* ---------- Чаты ---------- */

function bindChats() {
  $("chat-search").oninput = renderChatList;
  $("chat-back").onclick = () => { state.activeChat = null; $("chat-window").classList.add("hidden"); renderChatList(); };
  $("chat-send").onclick = () => sendMessage("chat");
  $("chat-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage("chat"); }
  });
}

function renderChatList() {
  const q = ($("chat-search").value || "").toLowerCase();
  const list = $("chat-list");
  const items = state.chats.filter(c => (c.name || "").toLowerCase().includes(q));
  if (!items.length) { list.innerHTML = '<div class="empty">Чатов нет. Добавь друзей и напиши первым!</div>'; return; }
  list.innerHTML = items.map(c => `
    <div class="chat-item ${c.id === state.activeChat ? "active" : ""}" data-id="${c.id}">
      <div class="avatar small">${(c.name || "?").slice(0, 2).toUpperCase()}</div>
      <div class="chat-item-main">
        <div class="chat-item-name">${esc(c.name)} ${c.is_group ? "👥" : (c.peer_online ? '<span class="online-dot"></span>' : "")}</div>
        <div class="chat-item-preview">${c.last ? (c.last.mine ? "Ты: " : "") + esc(c.last.preview) : "Нет сообщений"}</div>
      </div>
      ${c.unread ? `<span class="unread-pill">${c.unread}</span>` : ""}
    </div>`).join("");
  list.querySelectorAll(".chat-item").forEach(el =>
    el.onclick = () => openChat(Number(el.dataset.id)));
}

async function openChat(id) {
  state.activeChat = id;
  state.selected = [];
  $("chat-window").classList.remove("hidden");
  await refreshActiveChat();
}

async function refreshActiveChat() {
  if (!state.activeChat) return;
  const chat = state.chats.find(c => c.id === state.activeChat);
  if (chat) {
    $("chat-title").textContent = chat.name;
    $("chat-subtitle").textContent = chat.is_group ? `группа · ${chat.members_cnt} участников` : (chat.peer_online ? "в сети" : "не в сети");
  }
  const d = await api(`/chats/${state.activeChat}/messages`);
  state.chatMessages = d.messages;
  state.canDeleteOthers = d.can_delete_others;
  renderMessages($("chat-messages"), state.chatMessages, "chat");
  api(`/chats/${state.activeChat}/read`, { method: "POST" }).catch(() => {});
}

async function sendMessage(where) {
  const input = where === "chat" ? $("chat-input") : $("group-input");
  const text = input.value.trim();
  if (!text || !state.activeChat) return;
  try {
    await api(`/chats/${state.activeChat}/messages`, { method: "POST", body: { text }});
    input.value = "";
    await refreshActiveChat();
  } catch (e) { toast(e.message); }
}

/* ---------- Рендер сообщений (общий для чатов и групп) ---------- */

function esc(s) {
  const d = document.createElement("div");
  d.textContent = s == null ? "" : String(s);
  return d.innerHTML;
}

function fmtTime(ts) {
  if (!ts) return "";
  const t = ts.split(" ")[1] || ts;
  return t.slice(0, 5);
}

function dateLabel(ts) {
  const d = (ts || "").split(" ")[0];
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, "-");
  const yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  if (d === new Date().toLocaleDateString("sv-SE")) return "Сегодня";
  if (d === new Date(Date.now() - 864e5).toLocaleDateString("sv-SE")) return "Вчера";
  return d.split("-").reverse().join(".");
}

function renderMessages(container, messages, source) {
  let lastDate = "";
  container.innerHTML = messages.map(m => {
    let html = "";
    const dl = dateLabel(m.created_at);
    if (dl !== lastDate) { lastDate = dl; html += `<div class="date-divider"><span>${esc(dl)}</span></div>`; }
    if (m.type === "system") {
      html += `<div class="msg-system">${esc(m.text)} · ${fmtTime(m.created_at)}</div>`;
      return html;
    }
    const selected = state.selected.includes(m.id) ? "selected" : "";
    const side = m.mine ? "mine" : "theirs";
    const ticks = m.mine ? (m.read ? '<span class="ticks">✓✓</span>' : '<span class="ticks">✓</span>') : "";
    const fwd = m.forwarded ? `<div class="fwd-label">📤 Переслано из ${esc(m.forwarded.from)}</div>` : "";
    const edited = m.edited ? '<span class="edited-label">(изменено)</span>' : "";
    const body = m.deleted ? '<span class="deleted-label">Сообщение удалено</span>' : esc(m.text);
    const reactions = (m.reactions || []).map(r =>
      `<button class="reaction-chip ${r.nick === state.me.username ? "mine" : ""}" data-mid="${m.id}" data-emoji="${r.emoji}" title="${esc(r.nick)}">${r.emoji}</button>`).join("");
    const roleBadge = (source === "group" && !m.mine && m.sender_role === "admin") ? "" : "";
    html += `
      <div class="msg-row ${side}">
        <div class="bubble ${selected}" data-mid="${m.id}">
          ${fwd}
          <div class="msg-meta-top">${source === "group" && !m.mine ? `<b>${esc(m.sender)}</b> · ` : ""}${fmtTime(m.created_at)} ${edited} ${ticks}</div>
          <div class="msg-text">${body}</div>
          <div class="msg-reactions">${reactions}</div>
          <div class="msg-toolbar" data-mid="${m.id}">
            <button class="tb" data-act="react" data-mid="${m.id}" title="Реакция">🙂</button>
            ${m.mine ? `<button class="tb" data-act="edit" data-mid="${m.id}" title="Изменить">✏️</button>` : ""}
            <button class="tb" data-act="forward" data-mid="${m.id}" title="Переслать">📤</button>
            <button class="tb" data-act="del-self" data-mid="${m.id}" title="Удалить у себя">🗑️</button>
            ${m.mine || state.canDeleteOthers ? `<button class="tb" data-act="del-all" data-mid="${m.id}" title="Удалить у всех">💥</button>` : ""}
          </div>
        </div>
      </div>`;
    return html;
  }).join("");
  container.querySelectorAll(".msg-text").forEach(el => { if (!el.textContent && !el.querySelector(".deleted-label")) el.textContent = ""; });
  bindMessageActions(container, source);
  if (container._atBottom !== false) container.scrollTop = container.scrollHeight;
  container.onscroll = () => {
    container._atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 60;
  };
}

function bindMessageActions(container, source) {
  container.querySelectorAll(".bubble").forEach(b => {
    b.onclick = (e) => {
      if (e.target.closest(".msg-toolbar") || e.target.closest(".reaction-chip") || e.target.closest(".emoji-picker")) return;
      const mid = Number(b.dataset.mid);
      if (e.ctrlKey || e.metaKey || state.selected.length) {
        if (state.selected.includes(mid)) state.selected = state.selected.filter(x => x !== mid);
        else if (state.selected.length < 10) state.selected.push(mid);
        if (!state.selected.length) toast("Выделение сброшено", 1500);
        else toast(`Выбрано: ${state.selected.length} — жми 📤 чтобы переслать`, 2500);
        if (source === "chat") refreshActiveChat(); else refreshActiveGroup();
        return;
      }
      container.querySelectorAll(".bubble.selected").forEach(x => x.classList.remove("selected"));
      b.classList.add("selected");
    };
  });
  container.querySelectorAll(".msg-toolbar .tb").forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const mid = Number(btn.dataset.mid), act = btn.dataset.act;
      if (act === "react") openEmojiPicker(btn, mid);
      if (act === "edit") startEdit(container, mid, source);
      if (act === "del-self") doDelete(mid, "self", source);
      if (act === "del-all") { if (confirm("Удалить сообщение у всех?")) doDelete(mid, "all", source); }
      if (act === "forward") {
        state.selected = [mid];
        openForwardModal(source);
      }
    };
  });
  container.querySelectorAll(".reaction-chip").forEach(ch => {
    ch.onclick = (e) => { e.stopPropagation(); toggleReaction(Number(ch.dataset.mid), ch.dataset.emoji, source); };
  });
}

function openEmojiPicker(btn, mid) {
  const p = $("emoji-picker");
  const rect = btn.getBoundingClientRect();
  p.style.top = (rect.top + window.scrollY - 44) + "px";
  p.style.left = (rect.left + window.scrollX) + "px";
  p.classList.remove("hidden");
  p.dataset.mid = mid;
  p.dataset.source = state.activeGroup && state.view === "groups" && !state.activeChat ? "group" : "chat";
}

function bindEmojiPicker() {
  const p = $("emoji-picker");
  p.querySelectorAll(".emoji").forEach(b => {
    b.onclick = async () => {
      const mid = Number(p.dataset.mid);
      p.classList.add("hidden");
      await toggleReaction(mid, b.dataset.emoji, p.dataset.source);
    };
  });
  document.addEventListener("click", (e) => {
    if (!p.classList.contains("hidden") && !e.target.closest(".emoji-picker") && !e.target.closest(".tb")) p.classList.add("hidden");
  });
}

async function toggleReaction(mid, emoji, source) {
  try {
    await api(`/messages/${mid}/react`, { method: "POST", body: { emoji }});
    source === "chat" ? refreshActiveChat() : refreshActiveGroup();
  } catch (e) { toast(e.message); }
}

function startEdit(container, mid, source) {
  const msg = (source === "chat" ? state.chatMessages : state.groupMessages).find(m => m.id === mid);
  if (!msg) return;
  const bubble = container.querySelector(`.bubble[data-mid="${mid}"]`);
  const textEl = bubble.querySelector(".msg-text");
  textEl.innerHTML = `<textarea class="edit-area">${esc(msg.text)}</textarea>`;
  const ta = textEl.querySelector(".edit-area");
  ta.focus(); ta.value = msg.text;
  ta.selectionStart = ta.value.length;
  ta.addEventListener("keydown", async (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      try {
        await api(`/messages/${mid}`, { method: "PUT", body: { text: ta.value.trim() }});
        source === "chat" ? refreshActiveChat() : refreshActiveGroup();
      } catch (err) { toast(err.message); }
    }
    if (e.key === "Escape") { source === "chat" ? refreshActiveChat() : refreshActiveGroup(); }
  });
}

async function doDelete(mid, scope, source) {
  try {
    await api(`/messages/${mid}?scope=${scope}`, { method: "DELETE" });
    source === "chat" ? refreshActiveChat() : refreshActiveGroup();
  } catch (e) { toast(e.message); }
}

/* ---------- Пересылка ---------- */

function bindForwardModal() {
  $("forward-close").onclick = closeForwardModal;
}

function openForwardModal(source) {
  state.forwardSource = source;
  $("forward-count").textContent = `Выбрано сообщений: ${state.selected.length}`;
  const items = state.chats;
  $("forward-list").innerHTML = items.length ? items.map(c => `
    <div class="chat-item" data-id="${c.id}">
      <div class="avatar small">${(c.name || "?").slice(0, 2).toUpperCase()}</div>
      <div class="chat-item-main"><div class="chat-item-name">${c.is_group ? "👥 " : "👤 "}${esc(c.name)}</div></div>
    </div>`).join("") : '<div class="empty">Нет чатов для пересылки</div>';
  $("forward-list").querySelectorAll(".chat-item").forEach(el =>
    el.onclick = () => doForward(Number(el.dataset.id)));
  $("forward-modal").classList.remove("hidden");
}

function closeForwardModal() {
  $("forward-modal").classList.add("hidden");
  state.selected = [];
  if (state.forwardSource === "chat") refreshActiveChat(); else refreshActiveGroup();
}

async function doForward(chatId) {
  try {
    await api("/messages/forward", { method: "POST", body: { message_ids: state.selected, chat_id: chatId }});
    toast("Переслано ✓");
    closeForwardModal();
  } catch (e) { $("forward-error").textContent = e.message; }
}

/* ---------- Друзья ---------- */

function bindFriends() {
  $("friend-search").oninput = debounce(searchUsers, 300);
}

function debounce(fn, ms) {
  let h;
  return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); };
}

async function loadFriendsData() {
  const [f, r] = await Promise.all([api("/friends"), api("/friends/requests")]);
  state.friends = f.friends; state.requests = r.requests;
}

async function searchUsers() {
  const q = $("friend-search").value.trim();
  const box = $("friend-search-results");
  if (!q) { box.innerHTML = ""; return; }
  const d = await api(`/users/search?q=${encodeURIComponent(q)}`);
  box.innerHTML = d.users.length ? d.users.map(usr => `
    <div class="list-row">
      <div class="avatar small">${esc(usr.username.slice(0, 2).toUpperCase())}</div>
      <div class="list-main"><div class="list-name">${esc(usr.username)}</div><div class="list-sub">${esc(usr.status || "")}</div></div>
      <button class="btn small primary" data-add="${usr.id}" data-nick="${esc(usr.username)}">+ Добавить</button>
    </div>`).join("") : '<div class="empty">Никого не нашлось</div>';
  box.querySelectorAll("[data-add]").forEach(b => {
    b.onclick = async () => {
      try {
        await api("/friends/request", { method: "POST", body: { username: b.dataset.nick }});
        toast(`Заявка отправлена ${b.dataset.nick}`);
        b.textContent = "✓ Отправлено"; b.disabled = true;
      } catch (e) { toast(e.message); }
    };
  });
}

function renderFriends() {
  const rl = $("requests-list");
  setBadge("req-count", state.requests.length);
  rl.innerHTML = state.requests.length ? state.requests.map(r => `
    <div class="list-row">
      <div class="avatar small">${esc(r.username.slice(0, 2).toUpperCase())}</div>
      <div class="list-main"><div class="list-name">${esc(r.username)}</div></div>
      <button class="btn small primary" data-acc="${r.id}">✓ Принять</button>
      <button class="btn small ghost" data-dec="${r.id}">✕</button>
    </div>`).join("") : '<div class="empty">Заявок нет</div>';
  rl.querySelectorAll("[data-acc]").forEach(b => b.onclick = () => respondFriend(Number(b.dataset.acc), true));
  rl.querySelectorAll("[data-dec]").forEach(b => b.onclick = () => respondFriend(Number(b.dataset.dec), false));

  const fl = $("friends-list");
  fl.innerHTML = state.friends.length ? state.friends.map(f => `
    <div class="list-row">
      <div class="avatar small ${f.online ? "online" : ""}">${esc(f.username.slice(0, 2).toUpperCase())}</div>
      <div class="list-main"><div class="list-name">${esc(f.username)} ${f.online ? '<span class="online-dot"></span>' : ""}</div><div class="list-sub">${esc(f.status || "")}</div></div>
      <button class="btn small primary" data-write="${f.id}">Написать</button>
      <button class="btn small ghost" data-unfriend="${f.id}" title="Удалить из друзей">✕</button>
    </div>`).join("") : '<div class="empty">Друзей пока нет — найди кого-нибудь поиском!</div>';
  fl.querySelectorAll("[data-write]").forEach(b => b.onclick = async () => {
    try {
      const d = await api(`/dm/${b.dataset.write}`, { method: "POST" });
      state.activeChat = d.chat_id;
      showView("chats");
      openChat(d.chat_id);
    } catch (e) { toast(e.message); }
  });
  fl.querySelectorAll("[data-unfriend]").forEach(b => b.onclick = async () => {
    if (!confirm("Удалить из друзей?")) return;
    try { await api(`/friends/${b.dataset.unfriend}`, { method: "DELETE" }); loadFriendsData(); }
    catch (e) { toast(e.message); }
  });
}

async function respondFriend(rid, accept) {
  try {
    await api("/friends/respond", { method: "POST", body: { request_id: rid, accept }});
    await loadFriendsData(); renderFriends(); renderBadges();
  } catch (e) { toast(e.message); }
}

/* ---------- Группы ---------- */

function bindGroups() {
  $("group-create-btn").onclick = async () => {
    const name = $("group-name").value.trim();
    if (!name) return toast("Введи название группы");
    try {
      const d = await api("/groups", { method: "POST", body: { name }});
      $("group-name").value = "";
      await loadGroupList();
      openGroup(d.chat_id);
    } catch (e) { toast(e.message); }
  };
  $("group-join-btn").onclick = async () => {
    const code = $("join-code").value.trim();
    if (!code) return toast("Введи код приглашения");
    try {
      const d = await api("/groups/join", { method: "POST", body: { code }});
      $("join-code").value = "";
      await loadGroupList();
      openGroup(d.chat_id);
    } catch (e) { toast(e.message); }
  };
  $("group-back").onclick = () => { state.activeGroup = null; $("group-window").classList.add("hidden"); $("group-list-wrap").classList.remove("hidden"); renderGroupList(); };
  $("group-send").onclick = () => sendMessage("group");
  $("group-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage("group"); }
  });
  $("copy-code-btn").onclick = () => {
    navigator.clipboard.writeText($("group-code").textContent).then(() => toast("Код скопирован ✓"));
  };
  $("group-leave").onclick = async () => {
    if (!confirm("Покинуть группу? Если ты владелец — права перейдут другому.")) return;
    try {
      const d = await api(`/groups/${state.activeGroup}/leave`, { method: "POST" });
      if (d.new_owner) toast(`Владение передано: ${d.new_owner}`);
      state.activeGroup = null;
      $("group-window").classList.add("hidden"); $("group-list-wrap").classList.remove("hidden");
      loadGroupList();
    } catch (e) { toast(e.message); }
  };
  $("group-delete").onclick = async () => {
    if (!confirm("Удалить группу навсегда? Все сообщения исчезнут.")) return;
    try {
      await api(`/groups/${state.activeGroup}`, { method: "DELETE" });
      state.activeGroup = null;
      $("group-window").classList.add("hidden"); $("group-list-wrap").classList.remove("hidden");
      loadGroupList();
    } catch (e) { toast(e.message); }
  };
  $("group-rename-btn").onclick = async () => {
    const name = $("group-rename-input").value.trim();
    if (!name) return;
    try {
      await api(`/groups/${state.activeGroup}`, { method: "PUT", body: { name }});
      $("group-rename-input").value = "";
      refreshActiveGroup();
    } catch (e) { toast(e.message); }
  };
  $("perm-save").onclick = async () => {
    const permissions = {
      add_members: $("perm-add").checked, kick: $("perm-kick").checked,
      delete_msgs: $("perm-delete").checked, invite_code: $("perm-invite").checked,
      rename: $("perm-rename").checked };
    try {
      await api(`/groups/${state.activeGroup}/permissions`, { method: "PUT", body: { permissions }});
      toast("Права сохранены ✓");
      refreshActiveGroup();
    } catch (e) { toast(e.message); }
  };
  $("member-search").oninput = debounce(searchMembers, 300);
}

async function loadGroupList() {
  const d = await api("/chats");
  state.chats = d.chats;
}

function renderGroupList() {
  const list = $("group-list");
  const groups = state.chats.filter(c => c.is_group);
  if (state.activeGroup) { $("group-list-wrap").classList.add("hidden"); $("group-window").classList.remove("hidden"); }
  if (!groups.length) { list.innerHTML = '<div class="empty">Групп нет — создай или войди по коду!</div>'; return; }
  list.innerHTML = groups.map(c => `
    <div class="chat-item ${c.id === state.activeGroup ? "active" : ""}" data-id="${c.id}">
      <div class="avatar small">👥</div>
      <div class="chat-item-main">
        <div class="chat-item-name">${esc(c.name)}</div>
        <div class="chat-item-preview">${c.last ? esc(c.last.preview) : "Нет сообщений"}</div>
      </div>
      ${c.unread ? `<span class="unread-pill">${c.unread}</span>` : ""}
    </div>`).join("");
  list.querySelectorAll(".chat-item").forEach(el =>
    el.onclick = () => openGroup(Number(el.dataset.id)));
}

async function openGroup(id) {
  state.activeGroup = id;
  state.selected = [];
  $("group-list-wrap").classList.add("hidden");
  $("group-window").classList.remove("hidden");
  await refreshActiveGroup();
}

async function refreshActiveGroup() {
  if (!state.activeGroup) return;
  try {
    const info = await api(`/groups/${state.activeGroup}`);
    state.groupInfo = info;
    $("group-title").textContent = info.name;
    $("group-subtitle").textContent = `группа · ${info.members.length} участников`;
    const codeRow = $("group-code-row");
    if (info.invite_code) { codeRow.classList.remove("hidden"); $("group-code").textContent = info.invite_code; }
    else codeRow.classList.add("hidden");
    const st = $("group-settings");
    if (info.is_owner) {
      st.classList.remove("hidden");
      const p = info.admin_permissions || {};
      $("perm-add").checked = !!p.add_members; $("perm-kick").checked = !!p.kick;
      $("perm-delete").checked = !!p.delete_msgs; $("perm-invite").checked = !!p.invite_code;
      $("perm-rename").checked = !!p.rename;
    } else st.classList.add("hidden");
    $("group-delete").classList.toggle("hidden", !info.is_owner);
    $("member-add-row").classList.toggle("hidden", !info.can.add_members);
    renderGroupMembers();
    const d = await api(`/chats/${state.activeGroup}/messages`);
    state.groupMessages = d.messages;
    state.canDeleteOthers = d.can_delete_others;
    renderMessages($("group-messages"), state.groupMessages, "group");
    api(`/chats/${state.activeGroup}/read`, { method: "POST" }).catch(() => {});
  } catch (e) {
    toast(e.message);
    state.activeGroup = null;
    $("group-window").classList.add("hidden"); $("group-list-wrap").classList.remove("hidden");
  }
}

function renderGroupMembers() {
  const info = state.groupInfo;
  const box = $("group-members");
  const roleLabel = (m) => {
    if (m.role === "owner") return '<span class="role-badge owner">👑 Владелец</span>';
    if (m.role === "admin") return `<span class="role-badge admin">🛡 ${esc(m.custom_title || info.admin_title || "Админ")}</span>`;
    return "";
  };
  box.innerHTML = info.members.map(m => {
    let actions = "";
    if (m.id !== state.me.id) {
      if (info.is_owner) {
        actions = m.role === "member"
          ? `<button class="btn small primary" data-promote="${m.id}" data-nick="${esc(m.username)}">⬆ Админ</button>`
          : `<button class="btn small ghost" data-demote="${m.id}" title="Разжаловать">⬇</button>`;
        if (m.role === "admin") actions += `<button class="btn small ghost" data-retitle="${m.id}" title="Переименовать роль">✏️</button>`;
        if (m.role !== "owner") actions += `<button class="btn small ghost" data-kick="${m.id}" title="Исключить">✕</button>`;
      } else if (info.my_role === "admin" && m.role === "member" && info.can.kick) {
        actions = `<button class="btn small ghost" data-kick="${m.id}" title="Исключить">✕</button>`;
      }
    }
    return `<div class="list-row">
      <div class="avatar small ${m.online ? "online" : ""}">${esc(m.username.slice(0, 2).toUpperCase())}</div>
      <div class="list-main"><div class="list-name">${esc(m.username)} ${m.online ? '<span class="online-dot"></span>' : ""}</div>
      <div class="list-sub">${esc(m.status || "")}</div></div>
      ${roleLabel(m)} ${actions}
    </div>`;
  }).join("");
  box.querySelectorAll("[data-promote]").forEach(b => b.onclick = () => promoteMember(Number(b.dataset.promote), b.dataset.nick));
  box.querySelectorAll("[data-demote]").forEach(b => b.onclick = async () => {
    try {
      await api(`/groups/${state.activeGroup}/role`, { method: "POST", body: { user_id: Number(b.dataset.demote), action: "demote" }});
      refreshActiveGroup();
    } catch (e) { toast(e.message); }
  });
  box.querySelectorAll("[data-retitle]").forEach(b => b.onclick = async () => {
    const t = prompt("Новое звание админа (до 20 символов, пусто — стандартное):");
    if (t === null) return;
    try {
      await api(`/groups/${state.activeGroup}/role`, { method: "POST", body: { user_id: Number(b.dataset.retitle), action: "promote", title: t }});
      refreshActiveGroup();
    } catch (e) { toast(e.message); }
  });
  box.querySelectorAll("[data-kick]").forEach(b => b.onclick = async () => {
    if (!confirm("Исключить из группы?")) return;
    try {
      await api(`/groups/${state.activeGroup}/members/${b.dataset.kick}`, { method: "DELETE" });
      refreshActiveGroup();
    } catch (e) { toast(e.message); }
  });
}

async function promoteMember(uid, nick) {
  const t = prompt(`Звание админа для ${nick} (до 20 символов, пусто — стандартное):`);
  if (t === null) return;
  try {
    await api(`/groups/${state.activeGroup}/role`, { method: "POST", body: { user_id: uid, action: "promote", title: t }});
    refreshActiveGroup();
  } catch (e) { toast(e.message); }
}

async function searchMembers() {
  const q = $("member-search").value.trim();
  const box = $("member-search-results");
  if (!q) { box.innerHTML = ""; return; }
  const d = await api(`/users/search?q=${encodeURIComponent(q)}`);
  const inGroup = new Set((state.groupInfo.members || []).map(m => m.id));
  const candidates = d.users.filter(usr => !inGroup.has(usr.id));
  box.innerHTML = candidates.length ? candidates.map(usr => `
    <div class="list-row">
      <div class="avatar small">${esc(usr.username.slice(0, 2).toUpperCase())}</div>
      <div class="list-main"><div class="list-name">${esc(usr.username)}</div><div class="list-sub">${esc(usr.status || "")}</div></div>
      <button class="btn small primary" data-gadd="${usr.id}" data-nick="${esc(usr.username)}">+ В группу</button>
    </div>`).join("") : '<div class="empty">Все найденные уже в группе</div>';
  box.querySelectorAll("[data-gadd]").forEach(b => b.onclick = async () => {
    try {
      await api(`/groups/${state.activeGroup}/members`, { method: "POST", body: { username: b.dataset.nick }});
      toast(`${b.dataset.nick} добавлен ✓`);
      $("member-search").value = ""; box.innerHTML = "";
      refreshActiveGroup();
    } catch (e) { toast(e.message); }
  });
}

/* ---------- Профиль ---------- */

function bindProfile() {
  $("profile-username-save").onclick = async () => {
    try {
      const d = await api("/profile", { method: "PUT", body: { username: $("profile-username").value.trim() }});
      state.me.username = d.username || state.me.username;
      $("side-username").textContent = state.me.username;
      toast("Ник изменён ✓");
    } catch (e) { toast(e.message); }
  };
  $("profile-status-save").onclick = async () => {
    try {
      await api("/profile", { method: "PUT", body: { status: $("profile-status").value.trim() }});
      state.me.status = $("profile-status").value.trim();
      $("side-status").textContent = state.me.status;
      toast("Статус сохранён ✓");
    } catch (e) { toast(e.message); }
  };
  $("priv-messages").onchange = async () => {
    try {
      await api("/profile", { method: "PUT", body: { privacy_messages_only_friends: $("priv-messages").checked }});
      toast("Приватность обновлена ✓");
    } catch (e) { toast(e.message); }
  };
  document.querySelectorAll('input[name="group-mode"]').forEach(r => {
    r.onchange = async () => {
      if (!r.checked) return;
      try {
        await api("/profile", { method: "PUT", body: { group_add_mode: r.value }});
        toast(r.value === "nobody" ? "Тебя больше не могут добавлять в группы — только сам по коду" : "Добавлять тебя в группы могут только друзья ✓");
      } catch (e) { toast(e.message); }
    };
  });
  $("password-save").onclick = async () => {
    const err = $("password-error");
    err.textContent = "";
    if ($("new-pass").value !== $("new-pass2").value) { err.textContent = "Новые пароли не совпадают"; return; }
    try {
      await api("/profile/password", { method: "POST", body: { old: $("old-pass").value, new: $("new-pass").value }});
      $("old-pass").value = $("new-pass").value = $("new-pass2").value = "";
      toast("Пароль изменён ✓");
    } catch (e) { err.textContent = e.message; }
  };
  $("recovery-save").onclick = async () => {
    const err = $("recovery-error");
    err.textContent = "";
    try {
      await api("/profile/recovery", { method: "POST", body: { code: $("recovery-input").value, password: $("recovery-pass").value }});
      $("recovery-input").value = $("recovery-pass").value = "";
      state.me.has_recovery = true;
      $("recovery-note").textContent = "Код задан ✓ (посмотреть его нельзя — только заменить)";
      toast("Секретный код сохранён ✓");
    } catch (e) { err.textContent = e.message; }
  };
}

async function loadProfile() {
  const d = await api("/me");
  state.me = d;
  $("profile-username").value = d.username;
  $("profile-status").value = d.status || "";
  $("priv-messages").checked = !!d.privacy_messages_only_friends;
  (d.group_add_mode === "nobody" ? $("mode-nobody") : $("mode-friends")).checked = true;
  $("recovery-note").textContent = d.has_recovery ? "Код задан ✓ (посмотреть его нельзя — только заменить)" : "Код пока не задан";
}
