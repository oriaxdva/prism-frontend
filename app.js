/* PRISM client — hardened edition */
"use strict";

const API = "http://127.0.0.1:5000";
let TOKEN = localStorage.getItem("prism_token") || "";
let me = null;
let chats = [], groups = [], friends = [], requests = [];
let currentChat = null;
let selected = new Set();
let pendingAttachment = null;
let forwardMsgId = null;
let composeMode = null;
let pinList = [], pinIdx = 0;
let pollTimer = null, pingTimer = null, clockTimer = null;
let lastMsgId = 0;

const THEMES = ["theme-neon", "theme-matrix", "theme-synthwave", "theme-ember", "theme-ice", "theme-aqua"];

/* ---------- утилиты ---------- */
function $(id) { return document.getElementById(id); }
function show(el) { if (el) el.classList.remove("hidden"); }
function hide(el) { if (el) el.classList.add("hidden"); }

function toast(text, kind) {
  const box = $("toast-box");
  if (!box) return;
  const t = document.createElement("div");
  t.className = "toast " + (kind || "info") + " mono";
  t.textContent = text;
  box.appendChild(t);
  setTimeout(() => t.classList.add("gone"), 3200);
  setTimeout(() => t.remove(), 3800);
}

function fmtTime(s) {
  if (!s) return "";
  const p = s.split(" ");
  return p[1] ? p[1].slice(0, 5) : s;
}

function escColor(c) {
  return /^#[0-9a-fA-F]{6}$/.test(c || "") ? c : "#7cf7ff";
}

/* ---------- API-обёртка: перехват изоляции и Idle ---------- */
async function api(path, opts = {}) {
  const o = Object.assign({ method: "GET" }, opts);
  o.headers = Object.assign({ "Authorization": "Bearer " + TOKEN }, opts.headers || {});
  if (o.json) {
    o.headers["Content-Type"] = "application/json";
    o.body = JSON.stringify(o.json);
    delete o.json;
  }
  if (o.form) { o.body = o.form; delete o.form; }
  let r;
  try {
    r = await fetch(API + path, o);
  } catch (e) {
    toast("Сервер недоступен", "err");
    throw e;
  }
  let data = {};
  try { data = await r.json(); } catch (e) { /* пусто */ }
  if (r.status === 503 && data.lockdown) { showLockdown(data); throw new Error("lockdown"); }
  if (r.status === 401 && data.idle) { doLogout(true); throw new Error("idle"); }
  const openPaths = ["/login", "/register", "/recover", "/lockdown", "/ping"];
  if (r.status === 401 && !openPaths.some(p => path.startsWith(p))) {
    doLogout(true);
    throw new Error("auth");
  }
  return data;
}

/* ---------- режим изоляции: оверлей ---------- */
function showLockdown(data) {
  const ov = $("lockdown-overlay");
  if (!ov) return;
  if ($("lock-reason")) $("lock-reason").textContent = data.reason || "аномальная активность";
  if ($("lock-nick") && me && me.nick) $("lock-nick").value = me.nick;
  if ($("status-lock")) show($("status-lock"));
  show(ov);
  hide($("toast-box"));
}

async function tryUnlock() {
  const nick = ($("lock-nick").value || "").trim();
  const pw = $("lock-pass").value || "";
  const sec = $("lock-secret").value || "";
  const err = $("lock-err");
  err.textContent = "";
  if (!nick || !pw) { err.textContent = "нужны ник и пароль"; return; }
  const r = await api("/lockdown/unlock", { method: "POST", json: { nick, password: pw, secret: sec } });
  if (r.ok) {
    TOKEN = r.token;
    localStorage.setItem("prism_token", TOKEN);
    hide($("lockdown-overlay"));
    if (!document.getElementById("view-home")) {
      location.href = "main.html";
    } else {
      location.reload();
    }
  } else {
    err.textContent = r.error || "изоляция продолжается";
  }
}

/* ---------- выход ---------- */
function doLogout(silent) {
  TOKEN = "";
  localStorage.removeItem("prism_token");
  if (!silent) { try { api("/sessions/revoke_all", { method: "POST" }); } catch (e) { /* ок */ } }
  location.href = "index.html";
}

/* ---------- темы ---------- */
function setTheme(name) {
  document.body.classList.remove(...THEMES);
  document.body.classList.add(name);
  localStorage.setItem("prism_theme", name);
}

function initTheme() {
  const saved = localStorage.getItem("prism_theme");
  setTheme(THEMES.includes(saved) ? saved : "theme-neon");
  const dots = $("theme-dots");
  if (dots) {
    THEMES.forEach(t => {
      const b = document.createElement("button");
      b.className = "theme-dot " + t;
      b.dataset.theme = t;
      b.addEventListener("click", () => setTheme(t));
      dots.appendChild(b);
    });
  }
  const cyc = $("theme-cycle-btn");
  if (cyc) {
    cyc.addEventListener("click", () => {
      const cur = document.body.classList[0] || "theme-neon";
      setTheme(THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length]);
    });
  }
}

/* ---------- страница входа ---------- */
function initAuthPage() {
  const tabs = ["login", "register", "recover"];
  tabs.forEach(t => {
    const tab = $("tab-" + t);
    if (tab) tab.addEventListener("click", () => {
      tabs.forEach(x => { hide($("form-" + x)); $("tab-" + x).classList.remove("active"); });
      show($("form-" + t));
      tab.classList.add("active");
    });
  });
  const rl = $("recover-link");
  if (rl) rl.addEventListener("click", e => { e.preventDefault(); $("tab-recover").click(); });

  const fl = $("form-login");
  if (fl) fl.addEventListener("submit", async e => {
    e.preventDefault();
    $("auth-msg").textContent = "";
    const r = await api("/login", { method: "POST", json: {
      nick: $("login-nick").value.trim(),
      password: $("login-pass").value,
      device: navigator.userAgent.slice(0, 60)
    }});
    if (r.ok) {
      TOKEN = r.token;
      localStorage.setItem("prism_token", TOKEN);
      if (r.has_recovery) localStorage.setItem("prism_has_recovery", "1");
      else localStorage.removeItem("prism_has_recovery");
      location.href = "main.html";
    } else {
      $("auth-msg").textContent = r.error || "ошибка";
    }
  });

  const fr = $("form-register");
  if (fr) fr.addEventListener("submit", async e => {
    e.preventDefault();
    const r = await api("/register", { method: "POST", json: {
      nick: $("reg-nick").value.trim(),
      password: $("reg-pass").value,
      secret: $("reg-secret").value
    }});
    $("auth-msg").textContent = r.ok ? "учётка создана, войдите" : (r.error || "ошибка");
  });

  const fc = $("form-recover");
  if (fc) fc.addEventListener("submit", async e => {
    e.preventDefault();
    const r = await api("/recover", { method: "POST", json: {
      nick: $("rec-nick").value.trim(),
      secret: $("rec-secret").value,
      new_password: $("rec-newpass").value
    }});
    $("auth-msg").textContent = r.ok ? r.msg : (r.error || "ошибка");
  });

  const lu = $("lock-unlock-btn");
  if (lu) lu.addEventListener("click", tryUnlock);
  const lf = document.querySelector("#lockdown-overlay .lockdown-box");
  if (lf) lf.addEventListener("keydown", e => { if (e.key === "Enter") tryUnlock(); });

  // если сессия жива — сразу на панель
  if (TOKEN) {
    api("/me").then(r => { if (r.ok) location.href = "main.html"; }).catch(() => {});
  }
}

/* ---------- главная страница: инициализация ---------- */
function initMainPage() {
  if (!TOKEN) { location.href = "index.html"; return; }
  initTheme();

  const navMap = { "nav-home": "view-home", "nav-chats": "view-chats", "nav-groups": "view-groups",
                   "nav-requests": "view-requests", "nav-profile": "view-profile", "nav-security": "view-security" };
  Object.keys(navMap).forEach(id => {
    const btn = $(id);
    if (btn) btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".view").forEach(v => hide(v));
      show($(navMap[id]));
      if (id === "nav-home") loadHome();
      if (id === "nav-chats") { loadFriends(); loadChats(); }
      if (id === "nav-groups") loadGroups();
      if (id === "nav-requests") loadRequests();
      if (id === "nav-profile") loadProfile();
      if (id === "nav-security") loadSecurity();
    });
  });

  $("nav-logout").addEventListener("click", () => doLogout(false));
  $("chat-back").addEventListener("click", closeChat);
  $("send-btn").addEventListener("click", sendMessage);
  $("msg-input").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  $("attach-btn").addEventListener("click", () => $("attach-input").click());
  $("attach-input").addEventListener("change", uploadAttachment);
  $("poll-btn").addEventListener("click", () => openCompose("poll"));
  $("checklist-btn").addEventListener("click", () => openCompose("checklist"));
  $("new-group-btn").addEventListener("click", () => openCompose("group"));
  $("new-temp-btn").addEventListener("click", () => openCompose("temp"));
  $("compose-create").addEventListener("click", submitCompose);
  $("compose-cancel").addEventListener("click", () => hide($("compose-modal")));
  $("pin-prev").addEventListener("click", () => cyclePin(-1));
  $("pin-next").addEventListener("click", () => cyclePin(1));
  $("pin-close").addEventListener("click", () => hide($("pin-bar")));
  $("selection-clear").addEventListener("click", clearSelection);
  $("selection-forward").addEventListener("click", openForwardForSelection);
  $("forward-cancel").addEventListener("click", () => hide($("forward-modal")));
  $("panic-btn").addEventListener("click", engagePanic);
  $("revoke-all-btn").addEventListener("click", revokeAllSessions);
  $("profile-save-btn").addEventListener("click", saveProfile);
  $("pass-save-btn").addEventListener("click", changePassword);
  $("secret-save-btn").addEventListener("click", saveSecret);
  $("user-search").addEventListener("input", onSearch);

  const lu = $("lock-unlock-btn");
  if (lu) lu.addEventListener("click", tryUnlock);
  const lf = document.querySelector("#lockdown-overlay .lockdown-box");
  if (lf) lf.addEventListener("keydown", e => { if (e.key === "Enter") tryUnlock(); });

  document.addEventListener("keydown", e => {
    if (e.ctrlKey && !e.shiftKey && !e.altKey) {
      const k = { "1": "nav-home", "2": "nav-chats", "3": "nav-groups",
                  "4": "nav-requests", "5": "nav-profile" }[e.key];
      if (k) { e.preventDefault(); $(k).click(); }
      if (e.key.toLowerCase() === "k") { e.preventDefault(); $("user-search").focus(); }
    }
    if (e.key === "Escape") {
      hide($("forward-modal")); hide($("compose-modal")); hide($("react-pop"));
    }
  });

  startStatusLine();
  loadMe();
  loadHome();
}

/* ---------- профиль и сессия ---------- */
async function loadMe() {
  const r = await api("/me");
  if (!r.ok) return doLogout(true);
  me = r.user;
  localStorage.setItem("prism_nick", me.nick);
  $("status-nick").textContent = "NODE: " + me.nick.toUpperCase();
  $("sidebar-nick").textContent = me.nick;
  if (me.idle_timeout) armIdleTimer();
}

async function loadProfile() {
  $("profile-nick").textContent = me.nick;
  $("profile-created").textContent = me.created_at || "";
  $("avatar-color-input").value = me.avatar_color || "#7cf7ff";
  $("idle-select").value = String(me.idle_timeout || 0);
}

async function saveProfile() {
  const r = await api("/me/update", { method: "POST", json: {
    avatar_color: $("avatar-color-input").value.trim(),
    idle_timeout: parseInt($("idle-select").value, 10)
  }});
  if (r.ok) { toast("профиль сохранён"); loadMe(); }
  else toast(r.error || "ошибка", "err");
}

async function changePassword() {
  const r = await api("/password/change", { method: "POST", json: {
    old: $("pass-old").value, new: $("pass-new").value }});
  if (r.ok) { toast("пароль изменён"); $("pass-old").value = ""; $("pass-new").value = ""; }
  else toast(r.error || "ошибка", "err");
}

async function saveSecret() {
  const r = await api("/secret/set", { method: "POST", json: {
    password: prompt("текущий пароль:") || "", code: $("secret-code").value }});
  if (r.ok) { toast("код сохранён"); $("secret-code").value = ""; }
  else toast(r.error || "ошибка", "err");
}

/* ---------- idle-таймер ---------- */
let idleDeadline = 0;
function armIdleTimer() {
  if (!me || !me.idle_timeout) return;
  idleDeadline = Date.now() + me.idle_timeout * 60000;
  document.onmousemove = document.onkeydown = document.onclick = resetIdle;
}
function resetIdle() {
  if (me && me.idle_timeout) idleDeadline = Date.now() + me.idle_timeout * 60000;
}
setInterval(() => {
  if (idleDeadline && Date.now() > idleDeadline) doLogout(true);
}, 5000);

/* ---------- статус-строка ---------- */
function startStatusLine() {
  clockTimer = setInterval(() => {
    $("status-clock").textContent = new Date().toLocaleTimeString("ru-RU");
    tickChatTimer();
  }, 1000);
  $("status-clock").textContent = new Date().toLocaleTimeString("ru-RU");
  pingTimer = setInterval(measurePing, 5000);
  measurePing();
}

async function measurePing() {
  const t0 = performance.now();
  try {
    const r = await fetch(API + "/ping", { headers: { "Authorization": "Bearer " + TOKEN } });
    const ms = Math.max(1, Math.round(performance.now() - t0));
    const d = await r.json();
    $("status-link").textContent = "LINK: " + ms + "ms";
    $("status-link").className = ms < 80 ? "ok" : (ms < 250 ? "warn" : "err");
    if (d.lockdown) showLockdown(d);
  } catch (e) {
    $("status-link").textContent = "LINK: ---";
  }
}

function tickChatTimer() {
  const el = $("status-timer");
  if (!currentChat || !currentChat.expires_at) { hide(el); return; }
  const end = new Date(currentChat.expires_at.replace(" ", "T"));
  const left = end - Date.now();
  if (left <= 0) { el.textContent = "T-0 чат истёк"; return; }
  const h = Math.floor(left / 3600000), m = Math.floor(left % 3600000 / 60000), s = Math.floor(left % 60000 / 1000);
  el.textContent = "T-" + h + "ч " + String(m).padStart(2, "0") + "м " + String(s).padStart(2, "0") + "с";
  show(el);
}

/* ---------- главная: дашборд ---------- */
async function loadHome() {
  const r = await api("/me");
  if (r.ok) me = r.user;
  $("hello-line").textContent = "// NODE: " + (me ? me.nick.toUpperCase() : "---");
  const [c, g, f] = await Promise.all([api("/chats"), api("/groups"), api("/friends")]);
  chats = c.chats || []; groups = g.groups || []; friends = f.friends || [];
  const unread = chats.reduce((s, ch) => s + (ch.unread || 0), 0);
  $("stat-chats").textContent = chats.length;
  $("stat-groups").textContent = groups.length;
  $("stat-friends").textContent = friends.length;
  $("stat-unread").textContent = unread;
  setBadge("badge-chats", unread);
  setBadge("badge-groups", groups.reduce((s, gr) => s + (gr.unread || 0), 0));
  const act = $("activity-list");
  act.innerHTML = "";
  const items = [];
  chats.forEach(ch => {
    if (ch.last) items.push({
      chat_id: ch.id, title: chatTitle(ch),
      text: ch.last.deleted ? "(удалено)" : preview(ch.last), when: ch.last.created_at
    });
  });
  items.sort((a, b) => (b.when > a.when ? 1 : -1)).slice(0, 8).forEach(it => {
    const row = document.createElement("div");
    row.className = "activity-row";
    const t = document.createElement("span");
    t.className = "mono act-title";
    t.textContent = it.title;
    const x = document.createElement("span");
    x.className = "act-text";
    x.textContent = it.text;
    const w = document.createElement("span");
    w.className = "muted mono";
    w.textContent = fmtTime(it.when);
    row.append(t, x, w);
    row.addEventListener("click", () => openChat(it.chat_id));
    act.appendChild(row);
  });
}

function chatTitle(ch) {
  if (ch.type === "group") return ch.name || "группа";
  return ch.peer ? ch.peer.nick : "чат";
}

function preview(m) {
  if (m.content_type === "poll") return "📊 опрос";
  if (m.content_type === "checklist") return "☑ чек-лист";
  if (m.content_type === "image") return "🖼 изображение";
  return (m.content || "").slice(0, 60);
}

function setBadge(id, n) {
  const b = $(id);
  if (n > 0) { b.textContent = n > 99 ? "99+" : n; show(b); }
  else hide(b);
}

/* ---------- чаты и друзья ---------- */
async function loadFriends() {
  const r = await api("/friends");
  friends = r.friends || [];
  const box = $("friend-list");
  box.innerHTML = "";
  friends.forEach(f => {
    const row = document.createElement("div");
    row.className = "list-row";
    const av = document.createElement("span");
    av.className = "avatar";
    av.style.background = escColor(f.avatar_color);
    const n = document.createElement("span");
    n.textContent = f.nick;
    row.append(av, n);
    row.addEventListener("click", () => openPrivate(f.id));
    box.appendChild(row);
  });
}

async function loadChats() {
  const r = await api("/chats");
  chats = r.chats || [];
  const box = $("chat-list");
  box.innerHTML = "";
  chats.forEach(ch => {
    const row = document.createElement("div");
    row.className = "list-row";
    const t = document.createElement("span");
    t.className = "chat-name";
    t.textContent = chatTitle(ch);
    const p = document.createElement("span");
    p.className = "muted small";
    p.textContent = ch.last ? preview(ch.last) : "";
    const b = document.createElement("span");
    if (ch.unread) { b.className = "badge"; b.textContent = ch.unread; }
    if (ch.expires_at) {
      const tm = document.createElement("span");
      tm.className = "badge ttl";
      tm.textContent = "⏳";
      row.append(t, p, tm, b);
    } else row.append(t, p, b);
    row.addEventListener("click", () => openChat(ch.id));
    box.appendChild(row);
  });
  setBadge("badge-chats", chats.reduce((s, ch) => s + (ch.unread || 0), 0));
}

async function loadGroups() {
  const r = await api("/groups");
  groups = r.groups || [];
  const box = $("group-list");
  box.innerHTML = "";
  groups.forEach(ch => {
    const row = document.createElement("div");
    row.className = "list-row";
    const t = document.createElement("span");
    t.className = "chat-name";
    t.textContent = ch.name || "группа";
    const p = document.createElement("span");
    p.className = "muted small";
    p.textContent = ch.last ? preview(ch.last) : "";
    const b = document.createElement("span");
    if (ch.unread) { b.className = "badge"; b.textContent = ch.unread; }
    row.append(t, p, b);
    row.addEventListener("click", () => openChat(ch.id));
    box.appendChild(row);
  });
  setBadge("badge-groups", groups.reduce((s, gr) => s + (gr.unread || 0), 0));
}

async function loadRequests() {
  const r = await api("/requests");
  requests = r.requests || [];
  const box = $("request-list");
  box.innerHTML = "";
  if (!requests.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "заявок нет";
    box.appendChild(p);
  }
  requests.forEach(rq => {
    const row = document.createElement("div");
    row.className = "list-row";
    const n = document.createElement("span");
    n.textContent = rq.nick;
    const ok = document.createElement("button");
    ok.className = "btn small"; ok.textContent = "✓ принять";
    const no = document.createElement("button");
    no.className = "btn small"; no.textContent = "✕ отклонить";
    ok.addEventListener("click", () => respondRequest(rq.id, true));
    no.addEventListener("click", () => respondRequest(rq.id, false));
    row.append(n, ok, no);
    box.appendChild(row);
  });
}

async function respondRequest(id, accept) {
  const r = await api("/friends/respond", { method: "POST", json: { request_id: id, accept } });
  if (r.ok) { toast(accept ? "теперь вы друзья" : "заявка отклонена"); loadRequests(); }
}

/* ---------- поиск ---------- */
let searchTimer = null;
function onSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = $("user-search").value.trim();
    const box = $("user-results");
    if (q.length < 2) { hide(box); return; }
    const [u, s] = await Promise.all([api("/users/search?q=" + encodeURIComponent(q)), api("/search?q=" + encodeURIComponent(q))]);
    box.innerHTML = "";
    (u.users || []).forEach(us => {
      const row = document.createElement("div");
      row.className = "list-row";
      row.innerHTML = "";
      const n = document.createElement("span");
      n.textContent = "👤 " + us.nick;
      const b = document.createElement("button");
      b.className = "btn tiny"; b.textContent = "+ в друзья";
      b.addEventListener("click", async () => {
        const r = await api("/friends/request", { method: "POST", json: { nick: us.nick } });
        toast(r.ok ? "заявка отправлена" : (r.error || "ошибка"), r.ok ? "ok" : "err");
      });
      row.append(n, b);
      box.appendChild(row);
    });
    (s.results || []).forEach(res => {
      const row = document.createElement("div");
      row.className = "list-row";
      const t = document.createElement("span");
      t.textContent = (res.kind === "chat" ? "▣ " : "💬 ") + (res.title || res.snippet || "");
      row.append(t);
      row.addEventListener("click", () => { openChat(res.chat_id); hide(box); });
      box.appendChild(row);
    });
    show(box);
  }, 250);
}

/* ---------- панель чата ---------- */
async function openPrivate(friendId) {
  const r = await api("/chats", { method: "POST", json: { friend_id: friendId } });
  if (r.ok) openChat(r.chat_id);
  else toast(r.error || "ошибка", "err");
}

async function openChat(cid) {
  const r = await api("/chats/" + cid);
  if (!r.ok) { toast(r.error || "ошибка", "err"); return; }
  currentChat = r.chat;
  document.querySelectorAll(".view").forEach(v => hide(v));
  show($("view-chat-panel"));
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
  $("chat-title").textContent = chatTitle(currentChat) + (currentChat.type === "group" ? " [" + currentChat.members.length + "]" : "");
  pinList = currentChat.pinned || [];
  renderPinBar();
  tickChatTimer();
  await loadMessages();
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(pollNew, 3000);
}

function closeChat() {
  if (pollTimer) clearInterval(pollTimer);
  currentChat = null;
  hide($("view-chat-panel"));
  $("nav-chats").click();
}

async function loadMessages() {
  const r = await api("/chats/" + currentChat.id + "/messages");
  const box = $("messages-box");
  box.innerHTML = "";
  (r.messages || []).forEach(m => box.appendChild(renderMsg(m)));
  lastMsgId = (r.messages || []).length ? r.messages[r.messages.length - 1].id : 0;
  box.scrollTop = box.scrollHeight;
}

async function pollNew() {
  if (!currentChat) return;
  const r = await api("/chats/" + currentChat.id + "/messages?after=" + lastMsgId);
  (r.messages || []).forEach(m => {
    $("messages-box").appendChild(renderMsg(m));
    lastMsgId = m.id;
  });
  const box = $("messages-box");
  box.scrollTop = box.scrollHeight;
}

async function sendMessage() {
  const inp = $("msg-input");
  const content = inp.value.trim();
  if (!content && !pendingAttachment) return;
  const payload = { content, content_type: pendingAttachment ? "image" : "text",
                    attachment: pendingAttachment || undefined };
  const r = await api("/chats/" + currentChat.id + "/messages", { method: "POST", json: payload });
  if (r.ok) {
    inp.value = "";
    pendingAttachment = null;
    hide($("attach-name"));
    $("messages-box").appendChild(renderMsg(r.message));
    lastMsgId = r.message.id;
    const box = $("messages-box");
    box.scrollTop = box.scrollHeight;
  } else toast(r.error || "ошибка", "err");
}

async function uploadAttachment() {
  const f = $("attach-input").files[0];
  if (!f) return;
  const fd = new FormData();
  fd.append("file", f);
  const r = await api("/upload", { method: "POST", form: fd });
  if (r.ok) {
    pendingAttachment = { path: r.path, name: r.name, size: r.size };
    const an = $("attach-name");
    an.textContent = "📎 " + r.name + " (" + Math.round(r.size / 1024) + " КБ) — отправится вместе с сообщением";
    show(an);
  } else toast(r.error || "ошибка загрузки", "err");
  $("attach-input").value = "";
}

/* ---------- рендер сообщения ---------- */
function renderMsg(m) {
  const div = document.createElement("div");
  div.className = "msg " + (m.sender_id === me.id ? "mine" : "theirs") + (m.deleted ? " deleted" : "");
  div.dataset.mid = m.id;
  const head = document.createElement("div");
  head.className = "msg-head mono";
  head.textContent = (m.sender_id === me.id ? me.nick : m.sender) + " · " + fmtTime(m.created_at) +
    (m.edited ? " · изм." : "") + (m.forwarded_from_id ? " · ⟳ переслано" : "") + (m.pinned ? " · 📌" : "");
  div.appendChild(head);
  if (m.deleted) {
    const p = document.createElement("div");
    p.className = "msg-text msg-deleted";
    p.textContent = "⟨ сообщение удалено ⟩";
    div.appendChild(p);
    return div;
  }
  if (m.content_type === "image" && m.attachment) {
    const img = document.createElement("img");
    img.src = API + "/uploads/" + encodeURIComponent(m.attachment.path);
    img.className = "msg-img";
    img.alt = m.attachment.name || "изображение";
    img.addEventListener("click", () => window.open(img.src, "_blank"));
    div.appendChild(img);
  }
  if (m.content_type === "poll" && m.poll) div.appendChild(renderPoll(m));
  else if (m.content_type === "checklist" && m.checklist) div.appendChild(renderChecklist(m));
  else if (m.content) {
    const t = document.createElement("div");
    t.className = "msg-text";
    t.textContent = m.content;
    div.appendChild(t);
  }
  if (m.reactions && m.reactions.length) {
    const rr = document.createElement("div");
    rr.className = "react-row";
    m.reactions.forEach(rx => {
      const b = document.createElement("button");
      b.className = "react-chip" + (rx.mine ? " mine" : "");
      b.textContent = rx.emoji + " " + rx.count;
      b.addEventListener("click", () => toggleReaction(m.id));
      rr.appendChild(b);
    });
    div.appendChild(rr);
  }
  div.appendChild(buildToolbar(m));
  div.addEventListener("click", e => {
    if (e.ctrlKey) toggleSelect(m.id, div);
    else toggleToolbar(div);
  });
  return div;
}

function renderPoll(m) {
  const p = m.poll;
  const box = document.createElement("div");
  box.className = "poll-box";
  const q = document.createElement("div");
  q.className = "poll-q mono";
  q.textContent = "📊 " + p.question;
  box.appendChild(q);
  p.options.forEach((opt, i) => {
    const row = document.createElement("div");
    row.className = "poll-row";
    const pct = p.total ? Math.round(p.votes[i] * 100 / p.total) : 0;
    const bar = document.createElement("div");
    bar.className = "poll-bar" + (p.mine === i ? " mine" : "");
    bar.style.width = pct + "%";
    const lbl = document.createElement("span");
    lbl.className = "poll-lbl";
    lbl.textContent = opt + " — " + pct + "% (" + p.votes[i] + ")";
    row.append(bar, lbl);
    row.addEventListener("click", () => votePoll(m.id, i));
    box.appendChild(row);
  });
  const meta = document.createElement("div");
  meta.className = "muted small mono";
  meta.textContent = "голосов: " + p.total + (p.mine !== null ? " · ваш голос учтён" : " · кликните, чтобы голосовать");
  box.appendChild(meta);
  return box;
}

function renderChecklist(m) {
  const cl = m.checklist;
  const box = document.createElement("div");
  box.className = "cl-box";
  const done = cl.items.filter(i => i.done).length;
  const q = document.createElement("div");
  q.className = "poll-q mono";
  q.textContent = "☑ " + cl.title + " (" + done + "/" + cl.items.length + ")";
  box.appendChild(q);
  cl.items.forEach(it => {
    const row = document.createElement("label");
    row.className = "cl-row" + (it.done ? " done" : "");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = it.done;
    cb.addEventListener("change", () => toggleCheckItem(m.id, it.idx));
    const sp = document.createElement("span");
    sp.textContent = it.text;
    row.append(cb, sp);
    box.appendChild(row);
  });
  return box;
}

function buildToolbar(m) {
  const bar = document.createElement("div");
  bar.className = "msg-toolbar hidden";
  const myRole = currentChat && currentChat.my_role;
  const isGroup = currentChat && currentChat.type === "group";
  const canPin = !isGroup || myRole === "owner" || myRole === "admin";
  const mk = (label, fn, cls) => {
    const b = document.createElement("button");
    b.className = "tool-btn " + (cls || "");
    b.textContent = label;
    b.addEventListener("click", e => { e.stopPropagation(); fn(); });
    bar.appendChild(b);
  };
  mk("↩ реакция", () => openReactPop(m.id));
  if (canPin) mk(m.pinned ? "📥 открепить" : "📌 закрепить", () => togglePin(m.id, m.pinned));
  mk("➦ переслать", () => openForward([m.id]));
  if (m.sender_id === me.id && (m.content_type === "text")) mk("✎ правка", () => editMsgInline(m));
  const canDelAll = m.sender_id === me.id || (isGroup && (myRole === "owner" || myRole === "admin"));
  mk("🗑 удалить", () => deleteMsg(m.id, canDelAll), "danger");
  return bar;
}

function toggleToolbar(div) {
  document.querySelectorAll(".msg-toolbar").forEach(t => { if (t !== div.querySelector(".msg-toolbar")) hide(t); });
  const t = div.querySelector(".msg-toolbar");
  t.classList.toggle("hidden");
}

function toggleSelect(mid, div) {
  if (selected.has(mid)) { selected.delete(mid); div.classList.remove("selected"); }
  else { selected.add(mid); div.classList.add("selected"); }
  const bar = $("selection-bar");
  if (selected.size) { $("selection-count").textContent = "выбрано: " + selected.size; show(bar); }
  else hide(bar);
}

function clearSelection() {
  selected.clear();
  document.querySelectorAll(".msg.selected").forEach(d => d.classList.remove("selected"));
  hide($("selection-bar"));
}

function openForwardForSelection() {
  if (!selected.size) return;
  openForward([...selected]);
}

/* ---------- действия с сообщениями ---------- */
async function toggleReaction(mid) {
  const r = await api("/messages/react/" + mid, { method: "POST", json: { emoji: currentEmoji } });
  if (r.ok) refreshView();
  else toast(r.error || "ошибка", "err");
}

let currentEmoji = "👍";
function openReactPop(mid) {
  const pop = $("react-pop");
  pop.innerHTML = "";
  ["👍", "❤️", "😂", "😮", "😢", "🔥"].forEach(em => {
    const b = document.createElement("button");
    b.className = "react-opt";
    b.textContent = em;
    b.addEventListener("click", async () => {
      currentEmoji = em;
      hide(pop);
      const r = await api("/messages/react/" + mid, { method: "POST", json: { emoji: em } });
      if (r.ok) refreshView(); else toast(r.error || "ошибка", "err");
    });
    pop.appendChild(b);
  });
  const rect = document.activeElement ? document.activeElement.getBoundingClientRect() : { left: 100, bottom: 100 };
  pop.style.left = Math.max(10, rect.left) + "px";
  pop.style.top = (window.innerHeight - 60) + "px";
  show(pop);
  setTimeout(() => document.addEventListener("click", function once() { hide(pop); document.removeEventListener("click", once); }), 100);
}

async function refreshView() {
  if (currentChat) await loadMessages();
}

function editMsgInline(m) {
  const val = prompt("новый текст:", m.content);
  if (val === null) return;
  api("/messages/edit/" + m.id, { method: "POST", json: { content: val } })
    .then(r => { if (r.ok) refreshView(); else toast(r.error || "ошибка", "err"); });
}

async function deleteMsg(mid, canAll) {
  const forAll = canAll && confirm("Удалить для всех? (Отмена — только у себя)");
  const r = await api("/messages/delete/" + mid, { method: "POST", json: { for_all: forAll } });
  if (r.ok) { refreshView(); clearSelection(); }
  else toast(r.error || "ошибка", "err");
}

async function votePoll(mid, idx) {
  const r = await api("/poll/" + mid + "/vote", { method: "POST", json: { option_idx: idx } });
  if (r.ok) refreshView(); else toast(r.error || "ошибка", "err");
}

async function toggleCheckItem(mid, idx) {
  const r = await api("/checklist/" + mid + "/toggle", { method: "POST", json: { idx } });
  if (r.ok) refreshView(); else toast(r.error || "ошибка", "err");
}

async function togglePin(mid, pinned) {
  const r = pinned
    ? await api("/chats/" + currentChat.id + "/pin/" + mid, { method: "DELETE" })
    : await api("/chats/" + currentChat.id + "/pin/" + mid, { method: "POST" });
  if (r.ok) { await openChat(currentChat.id); }
  else toast(r.error || "ошибка", "err");
}

function renderPinBar() {
  const bar = $("pin-bar");
  if (!pinList.length) { hide(bar); return; }
  show(bar);
  pinIdx = Math.min(pinIdx, pinList.length - 1);
  const m = pinList[pinIdx];
  $("pin-text").textContent = "📌 [" + (pinIdx + 1) + "/" + pinList.length + "] " + m.sender + ": " + preview(m);
}

function cyclePin(d) {
  if (!pinList.length) return;
  pinIdx = (pinIdx + d + pinList.length) % pinList.length;
  renderPinBar();
}

/* ---------- пересылка ---------- */
function openForward(ids) {
  forwardMsgId = ids;
  const box = $("forward-list");
  box.innerHTML = "";
  const all = chats.concat(groups);
  all.forEach(ch => {
    const row = document.createElement("label");
    row.className = "list-row";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = ch.id;
    const t = document.createElement("span");
    t.textContent = chatTitle(ch);
    row.append(cb, t);
    box.appendChild(row);
  });
  show($("forward-modal"));
}

async function doForward() {
  const targets = [...document.querySelectorAll("#forward-list input:checked")].map(cb => cb.value);
  if (!targets.length) { toast("выберите чаты", "err"); return; }
  const results = [];
  for (const mid of forwardMsgId) {
    const r = await api("/messages/forward", { method: "POST", json: { message_id: mid, targets } });
    if (r.ok) results.push(...(r.messages || []));
    else toast(r.error || "ошибка", "err");
  }
  hide($("forward-modal"));
  clearSelection();
  if (results.length) toast("переслано: " + results.length);
}

/* ---------- композер: опрос, чек-лист, группа, временный чат ---------- */
function openCompose(mode) {
  composeMode = mode;
  const body = $("compose-body");
  body.innerHTML = "";
  $("compose-title").textContent = { poll: "// НОВЫЙ ОПРОС", checklist: "// НОВЫЙ ЧЕК-ЛИСТ",
    group: "// НОВАЯ ГРУППА", temp: "// ВРЕМЕННЫЙ ЧАТ" }[mode];
  if (mode === "poll") {
    body.innerHTML = '<input id="poll-question" class="inp" placeholder="вопрос">' +
      '<div id="poll-opts"></div>' +
      '<button id="poll-add" class="btn small">+ вариант</button>';
    addPollOpt();
    addPollOpt();
    $("poll-add").addEventListener("click", () => { if (document.querySelectorAll(".poll-opt-inp").length < 6) addPollOpt(); });
  } else if (mode === "checklist") {
    body.innerHTML = '<input id="cl-title-input" class="inp" placeholder="заголовок">' +
      '<textarea id="cl-items-input" class="inp" rows="5" placeholder="пункты, по одному на строку"></textarea>';
  } else if (mode === "group") {
    body.innerHTML = '<input id="group-name" class="inp" placeholder="название группы">' +
      '<div class="mono small muted">срок жизни:</div>' +
      '<select id="group-ttl" class="inp"><option value="none">бессрочно</option>' +
      '<option value="1h">1 час</option><option value="24h">24 часа</option><option value="7d">7 дней</option></select>' +
      '<div id="group-members" class="list small-list"></div>';
    friends.forEach(f => {
      const row = document.createElement("label");
      row.className = "list-row";
      const cb = document.createElement("input");
      cb.type = "checkbox"; cb.value = f.id;
      const sp = document.createElement("span");
      sp.textContent = f.nick;
      row.append(cb, sp);
      $("group-members").appendChild(row);
    });
  } else if (mode === "temp") {
    body.innerHTML = '<div class="mono small muted">друг:</div>' +
      '<select id="temp-friend" class="inp">' +
      friends.map(f => '<option value="' + f.id + '">' + f.nick + "</option>").join("") + "</select>" +
      '<div class="mono small muted">срок жизни:</div>' +
      '<select id="temp-ttl" class="inp"><option value="1h">1 час</option>' +
      '<option value="24h">24 часа</option><option value="7d">7 дней</option></select>';
  }
  show($("compose-modal"));
}

function addPollOpt() {
  const inp = document.createElement("input");
  inp.className = "inp poll-opt-inp";
  inp.placeholder = "вариант";
  $("poll-opts").appendChild(inp);
}

async function submitCompose() {
  if (composeMode === "poll") {
    const q = $("poll-question").value.trim();
    const opts = [...document.querySelectorAll(".poll-opt-inp")].map(i => i.value.trim()).filter(Boolean);
    if (!q || opts.length < 2) { toast("вопрос и минимум 2 варианта", "err"); return; }
    const r = await api("/chats/" + currentChat.id + "/poll", { method: "POST", json: { question: q, options: opts } });
    if (r.ok) { hide($("compose-modal")); refreshView(); }
    else toast(r.error || "ошибка", "err");
  } else if (composeMode === "checklist") {
    const title = $("cl-title-input").value.trim();
    const items = $("cl-items-input").value.split("\n").map(s => s.trim()).filter(Boolean);
    if (!title || !items.length) { toast("заголовок и хотя бы один пункт", "err"); return; }
    const r = await api("/chats/" + currentChat.id + "/checklist", { method: "POST", json: { title, items } });
    if (r.ok) { hide($("compose-modal")); refreshView(); }
    else toast(r.error || "ошибка", "err");
  } else if (composeMode === "group") {
    const name = $("group-name").value.trim();
    const memberIds = [...document.querySelectorAll("#group-members input:checked")].map(cb => Number(cb.value));
    if (!name) { toast("название обязательно", "err"); return; }
    const r = await api("/groups", { method: "POST", json: { name, member_ids: memberIds, ttl: $("group-ttl").value } });
    if (r.ok) { hide($("compose-modal")); loadGroups(); toast("группа создана"); }
    else toast(r.error || "ошибка", "err");
  } else if (composeMode === "temp") {
    const fid = Number($("temp-friend").value);
    const r = await api("/chats/temp", { method: "POST", json: { friend_id: fid, ttl: $("temp-ttl").value } });
    if (r.ok) { hide($("compose-modal")); loadChats(); openChat(r.chat_id); }
    else toast(r.error || "ошибка", "err");
  }
}

/* ---------- безопасность ---------- */
async function loadSecurity() {
  const r = await api("/security/summary");
  if (!r.ok) return;
  $("lockdown-state").textContent = r.lockdown.active ? "АКТИВЕН до " + r.lockdown.expires : "наготове";
  $("threat-count").textContent = r.threats_total;
  const sess = $("sec-sessions");
  sess.innerHTML = "";
  r.sessions.forEach(s => {
    const row = document.createElement("div");
    row.className = "list-row";
    const t = document.createElement("span");
    t.textContent = (s.current ? "● текущая " : "○ ") + (s.device || "?") + " · " + s.created_at;
    if (!s.current) {
      const x = document.createElement("button");
      x.className = "btn tiny";
      x.textContent = "отозвать";
      x.addEventListener("click", async () => {
        await api("/sessions/revoke", { method: "POST", json: { id: s.id } });
        loadSecurity();
      });
      row.append(t, x);
    } else row.append(t);
    sess.appendChild(row);
  });
  const log = $("sec-log");
  log.innerHTML = "";
  r.log.forEach(e => {
    const row = document.createElement("div");
    row.className = "log-row sev-" + e.severity;
    row.textContent = "[" + e.created_at + "] " + e.event + (e.ip ? " · ip " + e.ip : "") +
      (e.detail ? " · " + e.detail : "");
    log.appendChild(row);
  });
}

async function engagePanic() {
  if (!confirm("ЗАПУСТИТЬ АВАРИЙНЫЙ РЕЖИМ?\nВсе сессии будут капсулированы, сервер закроется на 5 минут.")) return;
  try {
    const r = await api("/lockdown/engage", { method: "POST" });
    if (r.ok) { toast("изоляция активирована"); showLockdown(r); }
  } catch (e) { /* оверлей уже показан */ }
}

async function revokeAllSessions() {
  if (!confirm("Выйти со всех устройств?")) return;
  await api("/sessions/revoke_all", { method: "POST" });
  doLogout(true);
}

/* ---------- точка входа ---------- */
document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("view-home")) initMainPage();
  else initAuthPage();
});
