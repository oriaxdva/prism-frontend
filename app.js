/* Prism frontend: единый движок для входа и панели */
"use strict";
const API = "http://127.0.0.1:5000";
const THEMES = ["neon", "matrix", "synthwave", "ember", "ice", "aqua"];
const EMOJIS = ["👍", "❤️", "🔥", "😂", "😮", "😢"];

let token = localStorage.getItem("prism_token") || "";
let me = null;
let chats = [], groups = [], friends = [];
let current = null;      // {type:'dm'|'group', id, title}
let selected = new Set();
let pollTimer = null;
let groupCtx = null;     // {role,title,perms,members}

function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
async function api(path, opts = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = "Bearer " + token;
  const res = await fetch(API + path, { ...opts, headers });
  let data = {};
  try { data = await res.json(); } catch (e) {}
  if (!res.ok || data.ok === false) throw new Error(data.error || "Ошибка сервера");
  return data;
}
function toast(msg, type = "info") {
  const w = $("toast-wrap");
  if (!w) { alert(msg); return; }
  const t = document.createElement("div");
  t.className = "toast " + type;
  t.textContent = msg;
  w.appendChild(t);
  setTimeout(() => t.classList.add("show"), 10);
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 3200);
}
function applyTheme(t) {
  if (!THEMES.includes(t)) t = "neon";
  document.body.dataset.theme = t;
  localStorage.setItem("prism_theme", t);
  const b = $("btn-theme-cycle");
  if (b) b.textContent = "ТЕМА: " + t.toUpperCase();
  const p = $("theme-picker");
  if (p) [...p.children].forEach(c => c.classList.toggle("active", c.dataset.theme === t));
}
function nextTheme() {
  const cur = localStorage.getItem("prism_theme") || "neon";
  applyTheme(THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length]);
}
function show(el, on = true) { if (el) el.classList.toggle("hidden", !on); }
function timeOf(s) { return (s || "").slice(11, 16) || ""; }

/* ================= AUTH PAGE ================= */
function bindAuth() {
  if (!$("tab-login")) return;
  const tabs = { login: ["view-login", "tab-login"], register: ["view-register", "tab-register"] };
  function switchTo(name) {
    for (const k in tabs) {
      show($(tabs[k][0]), k === name);
      $(tabs[k][1]).classList.toggle("active", k === name);
    }
    show($("view-recover"), false);
    show($("auth-error"), false);
  }
  $("tab-login").onclick = () => switchTo("login");
  $("tab-register").onclick = () => switchTo("register");
  $("btn-go-register").onclick = () => switchTo("register");
  $("btn-go-login").onclick = () => switchTo("login");
  $("btn-go-login2").onclick = () => switchTo("login");
  $("btn-go-recover").onclick = () => {
    show($("view-login"), false); show($("view-register"), false);
    show($("view-recover"), true);
    show($("auth-error"), false);
  };
  function showErr(m) { const e = $("auth-error"); e.textContent = m; show(e, true); }
  async function finish(tok, user) {
    token = tok; localStorage.setItem("prism_token", tok);
    location.href = "main.html";
  }
  $("view-login").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api("/login", { method: "POST", body: JSON.stringify({ nick: $("login-nick").value.trim(), password: $("login-pass").value }) });
      finish(r.token);
    } catch (ex) {
      showErr(ex.message);
      if (ex.message.includes("Неверный")) show($("btn-go-recover"), true);
    }
  };
  $("view-register").onsubmit = async (e) => {
    e.preventDefault();
    if ($("reg-pass").value !== $("reg-pass2").value) return showErr("Пароли не совпадают");
    try {
      await api("/register", { method: "POST", body: JSON.stringify({ nick: $("reg-nick").value.trim(), password: $("reg-pass").value }) });
      const r = await api("/login", { method: "POST", body: JSON.stringify({ nick: $("reg-nick").value.trim(), password: $("reg-pass").value }) });
      finish(r.token);
    } catch (ex) { showErr(ex.message); }
  };
  $("view-recover").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api("/recover", { method: "POST", body: JSON.stringify({ nick: $("rec-nick").value.trim(), code: $("rec-code").value }) });
      finish(r.token);
    } catch (ex) { showErr(ex.message); }
  };
}

/* ================= MAIN PAGE ================= */
function bindMain() {
  if (!$("sb-user-nick")) return;
  document.querySelectorAll(".nav-btn").forEach(b => b.onclick = () => showView(b.dataset.view));
  $("btn-theme-cycle").onclick = nextTheme;
  $("btn-logout").onclick = async () => {
    try { await api("/logout", { method: "POST" }); } catch (e) {}
    localStorage.removeItem("prism_token");
    location.href = "index.html";
  };
  $("btn-home-chats").onclick = () => showView("chats");
  $("btn-home-groups").onclick = () => showView("groups");
  document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => closeModal(b.closest(".modal").id));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { document.querySelectorAll(".modal:not(.hidden)").forEach(m => m.classList.add("hidden")); show($("emoji-picker"), false); }
  });
  // чат
  $("btn-send").onclick = sendDm;
  $("chat-input").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendDm(); } });
  $("chat-back").onclick = () => { show($("chat-window"), false); show($("chat-empty"), true); current = null; loadChats(); };
  $("btn-forward-open").onclick = () => openForward("dm");
  $("btn-forward-clear").onclick = () => { selected.clear(); renderMessages(); updateForwardBar("dm"); };
  // группа
  $("btn-g-send").onclick = sendGroup;
  $("g-input").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendGroup(); } });
  $("group-back").onclick = () => { show($("group-window"), false); show($("group-empty"), true); current = null; loadGroups(); };
  $("btn-g-forward-open").onclick = () => openForward("group");
  $("btn-g-forward-clear").onclick = () => { selected.clear(); renderGroupMessages(); updateForwardBar("group"); };
  $("btn-create-group").onclick = () => { $("inp-group-name").value = ""; openModal("modal-create-group"); };
  $("btn-create-group-ok").onclick = createGroup;
  $("btn-join-group").onclick = joinGroup;
  $("btn-toggle-members").onclick = () => show($("members-panel"), $("members-panel").classList.contains("hidden"));
  $("btn-invite-copy").onclick = copyInvite;
  $("btn-rename").onclick = renameGroup;
  $("btn-show-perms").onclick = openPerms;
  $("btn-perms-ok").onclick = savePerms;
  $("btn-promote-ok").onclick = savePromote;
  $("btn-leave-group").onclick = leaveGroup;
  $("btn-delete-group").onclick = deleteGroup;
  $("member-search-inp").addEventListener("input", searchMembers);
  $("btn-confirm-ok").onclick = () => { closeModal("modal-confirm"); if (window._confirmCb) window._confirmCb(); };
  // профиль
  $("btn-change-pass").onclick = changePass;
  $("btn-save-rec").onclick = saveRec;
  document.querySelectorAll('input[name="privacy"]').forEach(r => r.onchange = savePrivacy);
  // безопасность
  $("btn-refresh-sec").onclick = loadSecurity;
  $("btn-revoke-all").onclick = revokeAll;
}

function showView(name) {
  document.querySelectorAll(".panel").forEach(p => p.classList.add("hidden"));
  show($("view-" + name), true);
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  if (name === "chats") loadChats();
  if (name === "groups") loadGroups();
  if (name === "requests") loadRequests();
  if (name === "security") loadSecurity();
  if (name === "profile") loadProfile();
  if (name === "home") loadHome();
}
function openModal(id) { $(id).classList.remove("hidden"); }
function closeModal(id) { $(id).classList.add("hidden"); }
function confirmBox(text, cb) { $("confirm-text").textContent = text; window._confirmCb = cb; openModal("modal-confirm"); }

/* ---------- данные ---------- */
async function enterMain() {
  $("sb-user-nick").textContent = me.nick;
  $("sb-avatar").textContent = me.nick[0].toUpperCase();
  applyTheme(localStorage.getItem("prism_theme") || "neon");
  buildThemePicker();
  buildEmojiPicker();
  loadHome();
  pollTimer = setInterval(async () => {
    try {
      await refreshBadges();
      if (current) current.type === "dm" ? refreshCurrent("dm") : refreshCurrent("group");
    } catch (e) {}
  }, 3000);
}
async function refreshBadges() {
  const [c, g, r] = await Promise.all([api("/chats"), api("/groups"), api("/friends/requests")]);
  chats = c.chats; groups = g.groups;
  const bu = chats.reduce((s, x) => s + x.unread, 0) + groups.reduce((s, x) => s + x.unread, 0);
  badge("badge-chats", bu);
  badge("badge-groups", groups.reduce((s, x) => s + x.unread, 0));
  badge("badge-requests", r.incoming.length);
  if ($("view-chats").classList.contains("hidden") === false) renderChatsList();
  if ($("view-groups").classList.contains("hidden") === false) renderGroupsList();
  if ($("view-home").classList.contains("hidden") === false) loadHome();
}
function badge(id, n) { const b = $(id); b.textContent = n; show(b, n > 0); }

/* ---------- HOME ---------- */
async function loadHome() {
  $("home-greet") && ($("home-greet").textContent = "// NODE: " + me.nick.toUpperCase());
  try {
    const [c, g, f] = await Promise.all([api("/chats"), api("/groups"), api("/friends")]);
    const st = [["ЧАТЫ", c.chats.length], ["ГРУППЫ", g.groups.length], ["ДРУЗЬЯ", f.friends.length],
                ["НЕПРОЧИТАНО", c.chats.reduce((s, x) => s + x.unread, 0) + g.groups.reduce((s, x) => s + x.unread, 0)]];
    $("home-stats").innerHTML = st.map(s => `<div class="stat glass"><b>${s[1]}</b><span>${s[0]}</span></div>`).join("");
    const act = [...c.chats, ...g.groups.map(x => ({ ...x, nick: x.name, friend_id: x.id, isGroup: true, last_who: x.last_who, last: x.last, last_time: x.last_time, unread: x.unread }))]
      .filter(x => x.last_time).sort((a, b) => (b.last_time || "").localeCompare(a.last_time || "")).slice(0, 8);
    $("home-recent").innerHTML = act.length ? act.map(x => `
      <div class="row-item" data-open="${x.isGroup ? "g" : "c"}" data-id="${x.friend_id}">
        <div class="avatar small">${x.isGroup ? "◈" : esc((x.nick || "?")[0].toUpperCase())}</div>
        <div class="row-info"><b>${esc(x.isGroup ? x.name : x.nick)}</b>
        <span>${x.unread ? `<i class="unread-tag">+${x.unread}</i> ` : ""}${esc((x.last || "").slice(0, 60))}</span></div>
        <span class="row-time">${timeOf(x.last_time)}</span>
      </div>`).join("") : `<div class="empty-state small">[ пусто. начни переписку в разделе «Чаты» ]</div>`;
    document.querySelectorAll("#home-recent [data-open]").forEach(r => r.onclick = () => {
      showView(r.dataset.open === "g" ? "groups" : "chats");
      setTimeout(() => (r.dataset.open === "g" ? openGroup : openChat)(+r.dataset.id), 50);
    });
  } catch (e) { toast(e.message, "err"); }
}

/* ---------- ЧАТЫ ---------- */
async function loadChats() { const r = await api("/chats"); chats = r.chats; renderChatsList(); }
function renderChatsList() {
  $("chats-list").innerHTML = chats.length ? chats.map(c => `
    <div class="row-item ${current && current.type === "dm" && current.id === c.id ? "active" : ""}" data-chat="${c.id}">
      <div class="avatar small">${esc(c.nick[0].toUpperCase())}</div>
      <div class="row-info"><b>${esc(c.nick)}</b><span>${c.last_mine ? "ты: " : ""}${esc((c.last || "…").slice(0, 40))}</span></div>
      <div class="row-right"><span class="row-time">${timeOf(c.last_time)}</span>${c.unread ? `<i class="unread">${c.unread}</i>` : ""}</div>
    </div>`).join("") : `<div class="empty-state small">[ нет чатов. добавь друга в разделе «Заявки» ]</div>`;
  document.querySelectorAll("#chats-list [data-chat]").forEach(r => r.onclick = () => openChat(+r.dataset.chat));
}
async function openChat(id) {
  current = { type: "dm", id };
  show($("chat-empty"), false); show($("chat-window"), true);
  const c = chats.find(x => x.id === id);
  $("chat-title").textContent = c ? c.nick : "…";
  $("chat-subtitle").textContent = "личный канал · fernet";
  await refreshCurrent("dm");
}
async function refreshCurrent(type) {
  if (!current || current.type !== type) return;
  const msgs = (await api(`/${type === "dm" ? "chats/" + current.id : "groups/" + current.id}/messages`)).messages;
  if (type === "dm") renderMessages(msgs); else { renderGroupMessages(msgs); }
}
function renderMessages(msgs) {
  if (!msgs) return;
  $("chat-messages").innerHTML = msgs.map(m => bubble(m, false)).join("");
  $("chat-messages").scrollTop = 999999;
  bindBubbles("chat-messages");
  updateForwardBar("dm");
}
async function sendDm() {
  const t = $("chat-input").value.trim();
  if (!t || !current || current.type !== "dm") return;
  $("chat-input").value = "";
  await api("/messages", { method: "POST", body: JSON.stringify({ chat_type: "dm", chat_id: current.id, content: t }) });
  await refreshCurrent("dm"); loadChats();
}

/* ---------- пузыри ---------- */
function bubble(m, isGroup) {
  const sel = selected.has(m.id);
  const rx = Object.entries(m.reactions || {}).map(([e, v]) =>
    `<button class="chip ${v.mine ? "mine" : ""}" data-react="${e}" data-mid="${m.id}">${e} ${v.count}</button>`).join("");
  const who = isGroup ? `<div class="msg-who">${esc(m.sender_nick || "")}</div>` : "";
  const body = m.deleted ? `<i class="msg-deleted">сообщение удалено</i>`
    : `<div class="msg-text">${esc(m.content)}${m.edited ? '<i class="msg-edited">(изменено)</i>' : ""}</div>`;
  const fwd = m.forwarded_from ? `<div class="msg-fwd">переслано из ${esc(m.forwarded_from)}</div>` : "";
  const system = m.type === "system";
  return `
  <div class="msg-row ${system ? "system" : m.mine ? "mine" : ""} ${sel ? "selected" : ""}" data-mid="${m.id}" data-system="${system}">
    ${system ? `<div class="sys-line">${esc(m.content)}</div>` : `
    <div class="msg ${m.mine ? "my" : "their"}">
      ${who}${fwd}${body}
      <div class="msg-meta">${timeOf(m.created_at)}${m.deleted ? "" : `
        <span class="msg-tools">
          <button class="tool" data-act="react" data-mid="${m.id}">🙂</button>
          ${m.mine && !m.deleted ? `<button class="tool" data-act="edit" data-mid="${m.id}">✏️</button>` : ""}
          <button class="tool" data-act="delme" data-mid="${m.id}">🗑️</button>
          ${m.mine && !m.deleted ? `<button class="tool" data-act="delall" data-mid="${m.id}">💥</button>` : ""}
          ${!m.deleted && m.type !== "system" ? `<button class="tool" data-act="fwd" data-mid="${m.id}">📤</button>` : ""}
        </span>`}
      </div>
      <div class="chips">${rx}</div>
    </div>`}
  </div>`;
}
function bindBubbles(containerId) {
  const root = $(containerId);
  root.querySelectorAll(".tool").forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    const act = b.dataset.act, mid = +b.dataset.mid;
    if (act === "react") openEmojiPicker(b, mid);
    if (act === "edit") startEdit(root, mid);
    if (act === "delme") doDelete(mid, "me");
    if (act === "delall") confirmBox("Удалить сообщение у всех участников?", () => doDelete(mid, "all"));
    if (act === "fwd") { selected = new Set([mid]); openForward(current.type); }
  });
  root.querySelectorAll(".chip").forEach(c => c.onclick = (e) => { e.stopPropagation(); toggleReact(+c.dataset.mid, c.dataset.react); });
  root.querySelectorAll(".msg-row:not(.system)").forEach(r => r.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || e.detail === 2) {
      const mid = +r.dataset.mid;
      if (selected.has(mid)) selected.delete(mid); else selected.add(mid);
      r.classList.toggle("selected");
      updateForwardBar(current.type);
    }
  });
}
async function openEmojiPicker(btn, mid) {
  const p = $("emoji-picker");
  p.innerHTML = EMOJIS.map(e => `<button data-e="${e}">${e}</button>`).join("");
  const r = btn.getBoundingClientRect();
  p.style.left = Math.min(r.left, window.innerWidth - 260) + "px";
  p.style.top = (r.bottom + 6) + "px";
  show(p, true);
  p.querySelectorAll("button").forEach(b => b.onclick = async () => {
    show(p, false);
    await doReact(mid, b.dataset.e);
  });
}
async function doReact(mid, emoji) {
  try {
    await api(`/messages/${mid}/react`, { method: "POST", body: JSON.stringify({ emoji }) });
    await refreshCurrent(current.type);
  } catch (e) { toast(e.message, "err"); }
}
async function toggleReact(mid, emoji) { await doReact(mid, emoji); }
async function doDelete(mid, mode) {
  try {
    await api(`/messages/${mid}/delete`, { method: "POST", body: JSON.stringify({ mode }) });
    await refreshCurrent(current.type);
  } catch (e) { toast(e.message, "err"); }
}
function startEdit(root, mid) {
  const row = root.querySelector(`.msg-row[data-mid="${mid}"]`);
  const text = row.querySelector(".msg-text");
  if (!text || row.querySelector("textarea")) return;
  const old = text.textContent.replace("(изменено)", "").trim();
  const ta = document.createElement("textarea");
  ta.value = old; ta.className = "edit-area";
  text.replaceWith(ta); ta.focus();
  let done = false;
  const save = async () => {
    if (done) return; done = true;
    try {
      await api(`/messages/${mid}/edit`, { method: "POST", body: JSON.stringify({ content: ta.value.trim() }) });
      await refreshCurrent(current.type);
    } catch (e) { toast(e.message, "err"); await refreshCurrent(current.type); }
  };
  ta.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); }
    if (e.key === "Escape") { done = true; refreshCurrent(current.type); }
  });
  ta.addEventListener("blur", () => setTimeout(save, 100));
}
function updateForwardBar(type) {
  const bar = $(type === "dm" ? "forward-bar" : "g-forward-bar");
  const cnt = $(type === "dm" ? "forward-count" : "g-forward-count");
  if (!bar) return;
  show(bar, selected.size > 0);
  cnt.textContent = `выбрано: ${selected.size}`;
}
async function openForward(type) {
  if (!selected.size) return toast("Сначала выбери сообщения (Ctrl+клик)", "err");
  const list = $("fwd-target-list");
  list.innerHTML = [...chats.map(c => `<div class="row-item" data-t="dm" data-id="${c.id}"><div class="avatar small">${esc(c.nick[0].toUpperCase())}</div><div class="row-info"><b>${esc(c.nick)}</b><span>личный чат</span></div></div>`),
    ...groups.map(g => `<div class="row-item" data-t="group" data-id="${g.id}"><div class="avatar small">◈</div><div class="row-info"><b>${esc(g.name)}</b><span>группа</span></div></div>`)].join("");
  list.querySelectorAll("[data-t]").forEach(r => r.onclick = async () => {
    try {
      await api("/messages/forward", { method: "POST", body: JSON.stringify({ message_ids: [...selected], target_chat_id: +r.dataset.id, target_type: r.dataset.t }) });
      selected.clear(); closeModal("modal-forward");
      toast("Переслано ✓", "ok");
      if (r.dataset.t === "dm") { showView("chats"); openChat(+r.dataset.id); }
      else { showView("groups"); openGroup(+r.dataset.id); }
    } catch (e) { toast(e.message, "err"); }
  });
  openModal("modal-forward");
}

/* ---------- ГРУППЫ ---------- */
async function loadGroups() { const r = await api("/groups"); groups = r.groups; renderGroupsList(); }
function renderGroupsList() {
  $("groups-list").innerHTML = groups.length ? groups.map(g => `
    <div class="row-item ${current && current.type === "group" && current.id === g.id ? "active" : ""}" data-group="${g.id}">
      <div class="avatar small">◈</div>
      <div class="row-info"><b>${esc(g.name)}</b><span>${g.last_who ? esc(g.last_who) + ": " : ""}${esc((g.last || "…").slice(0, 40))}</span></div>
      <div class="row-right">${g.unread ? `<i class="unread">${g.unread}</i>` : ""}<i class="role-tag ${g.role}">${esc(g.title || (g.role === "owner" ? "владелец" : g.role === "admin" ? "админ" : ""))}</i></div>
    </div>`).join("") : `<div class="empty-state small">[ групп нет. создай свою или войди по коду ]</div>`;
  document.querySelectorAll("#groups-list [data-group]").forEach(r => r.onclick = () => openGroup(+r.dataset.group));
}
async function createGroup() {
  const name = $("inp-group-name").value.trim();
  try {
    const r = await api("/groups", { method: "POST", body: JSON.stringify({ name }) });
    closeModal("modal-create-group");
    toast(`Группа создана. Код: ${r.invite_code}`, "ok");
    await loadGroups(); openGroup(r.group_id);
  } catch (e) { toast(e.message, "err"); }
}
async function joinGroup() {
  const code = $("inp-join-code").value.trim().toUpperCase();
  try {
    const r = await api("/groups/join", { method: "POST", body: JSON.stringify({ code }) });
    toast(`Вошёл в «${r.name}»`, "ok");
    $("inp-join-code").value = "";
    await loadGroups(); openGroup(r.group_id);
  } catch (e) { toast(e.message, "err"); }
}
async function openGroup(id) {
  current = { type: "group", id };
  show($("group-empty"), false); show($("group-window"), true);
  await loadGroupCtx();
  await refreshCurrent("group");
}
async function loadGroupCtx() {
  const r = await api(`/groups/${current.id}/members`);
  groupCtx = r;
  const g = groups.find(x => x.id === current.id);
  $("group-title").textContent = g ? g.name : "…";
  const my = r.members.find(m => m.user_id === me.id);
  $("group-subtitle").textContent = `${r.members.length} участников · ты: ${esc(my ? (my.title || (my.role === "owner" ? "владелец" : my.role === "admin" ? "админ" : "участник")) : "?")}`;
  renderMembers();
  const isOwner = r.my_role === "owner";
  show($("owner-tools"), isOwner);
  show($("adder-box"), isOwner || (r.my_role === "admin" && r.perms.can_add_members));
  show($("btn-delete-group"), isOwner);
  $("btn-invite-copy").style.display = (isOwner || (r.my_role === "admin" && r.perms.can_see_invite)) ? "" : "none";
  $("btn-rename").style.display = (isOwner || (r.my_role === "admin" && r.perms.can_rename)) ? "" : "none";
}
function renderMembers() {
  const r = groupCtx;
  $("members-list").innerHTML = r.members.map(m => {
    const label = m.role === "owner" ? "👑 владелец" : m.role === "admin" ? `🛡 ${esc(m.title || "админ")}` : "участник";
    const me_ = m.user_id === me.id;
    const actions = [];
    if (r.my_role === "owner" && m.role !== "owner") {
      actions.push(`<button class="btn ghost tiny" data-demote="${m.user_id}">⬇</button><button class="btn ghost tiny" data-title="${m.user_id}">✎</button>`);
      if (m.role === "member") actions.push(`<button class="btn primary tiny" data-promote="${m.user_id}">⬆ админ</button>`);
    }
    if (m.role !== "owner" && !me_ && ((r.my_role === "owner") || (r.my_role === "admin" && r.perms.can_kick && m.role === "member")))
      actions.push(`<button class="btn danger tiny" data-kick="${m.user_id}">кик</button>`);
    return `<div class="row-item slim">
      <div class="avatar tiny">${esc(m.nick[0].toUpperCase())}</div>
      <div class="row-info"><b>${esc(m.nick)}${me_ ? " (ты)" : ""}</b><span class="role-tag ${m.role}">${label}</span></div>
      <div class="row-actions">${actions.join("")}</div>
    </div>`;
  }).join("");
  $("members-list").querySelectorAll("[data-kick]").forEach(b => b.onclick = () => {
    const uid = +b.dataset.kick;
    confirmBox("Исключить участника?", async () => {
      try { await api(`/groups/${current.id}/members/${uid}`, { method: "DELETE" }); await loadGroupCtx(); await refreshCurrent("group"); }
      catch (e) { toast(e.message, "err"); }
    });
  });
  $("members-list").querySelectorAll("[data-promote]").forEach(b => b.onclick = () => {
    window._promoteTarget = +b.dataset.promote; $("promote-title").value = ""; openModal("modal-promote");
  });
  $("members-list").querySelectorAll("[data-demote]").forEach(b => b.onclick = async () => {
    try { await api(`/groups/${current.id}/demote`, { method: "POST", body: JSON.stringify({ user_id: +b.dataset.demote }) }); await loadGroupCtx(); await refreshCurrent("group"); }
    catch (e) { toast(e.message, "err"); }
  });
  $("members-list").querySelectorAll("[data-title]").forEach(b => b.onclick = () => {
    const m = groupCtx.members.find(x => x.user_id === +b.dataset.title);
    window._promoteTarget = +b.dataset.title;
    $("promote-title").value = (m && m.title) || "";
    openModal("modal-promote");
  });
}
async function savePromote() {
  const title = $("promote-title").value.trim();
  const m = groupCtx.members.find(x => x.user_id === window._promoteTarget);
  try {
    if (m && m.role === "admin") {
      await api(`/groups/${current.id}/title`, { method: "POST", body: JSON.stringify({ user_id: window._promoteTarget, title }) });
    } else {
      await api(`/groups/${current.id}/promote`, { method: "POST", body: JSON.stringify({ user_id: window._promoteTarget, title }) });
    }
    closeModal("modal-promote");
    await loadGroupCtx(); await refreshCurrent("group");
  } catch (e) { toast(e.message, "err"); }
}
async function openPerms() {
  const r = await api(`/groups/${current.id}/members`);
  $("perm-add").checked = r.perms.can_add_members;
  $("perm-kick").checked = r.perms.can_kick;
  $("perm-del").checked = r.perms.can_delete_others;
  $("perm-invite").checked = r.perms.can_see_invite;
  $("perm-rename").checked = r.perms.can_rename;
  openModal("modal-perms");
}
async function savePerms() {
  try {
    await api(`/groups/${current.id}/permissions`, { method: "POST", body: JSON.stringify({
      can_add_members: $("perm-add").checked, can_kick: $("perm-kick").checked,
      can_delete_others: $("perm-del").checked, can_see_invite: $("perm-invite").checked,
      can_rename: $("perm-rename").checked }) });
    closeModal("modal-perms");
    toast("Права обновлены — действуют мгновенно", "ok");
    await loadGroupCtx();
  } catch (e) { toast(e.message, "err"); }
}
async function renameGroup() {
  const name = prompt("Новое название группы:");
  if (!name) return;
  try {
    await api(`/groups/${current.id}/rename`, { method: "POST", body: JSON.stringify({ name }) });
    await loadGroups(); $("group-title").textContent = name;
  } catch (e) { toast(e.message, "err"); }
}
async function copyInvite() {
  try {
    const r = await api(`/groups/${current.id}/invite`);
    await navigator.clipboard.writeText(r.invite_code).catch(() => prompt("Код приглашения:", r.invite_code));
    toast("Код скопирован: " + r.invite_code, "ok");
  } catch (e) { toast(e.message, "err"); }
}
async function leaveGroup() {
  const isOwner = groupCtx && groupCtx.my_role === "owner";
  confirmBox(isOwner ? "Покинуть группу? Владение перейдёт первому админу." : "Покинуть группу?", async () => {
    try {
      const r = await api(`/groups/${current.id}/leave`, { method: "POST" });
      current = null;
      show($("group-window"), false); show($("group-empty"), true);
      await loadGroups();
      if (r.new_owner) toast("Владение передано", "ok");
    } catch (e) { toast(e.message, "err"); }
  });
}
async function deleteGroup() {
  confirmBox("Удалить группу навсегда со всеми сообщениями?", async () => {
    try {
      await api(`/groups/${current.id}`, { method: "DELETE" });
      current = null;
      show($("group-window"), false); show($("group-empty"), true);
      await loadGroups();
    } catch (e) { toast(e.message, "err"); }
  });
}
async function renderGroupMessages(msgs) {
  if (!msgs) return;
  $("group-messages").innerHTML = msgs.map(m => bubble(m, true)).join("");
  $("group-messages").scrollTop = 999999;
  bindBubbles("group-messages");
  updateForwardBar("group");
}
async function sendGroup() {
  const t = $("g-input").value.trim();
  if (!t || !current || current.type !== "group") return;
  $("g-input").value = "";
  await api("/messages", { method: "POST", body: JSON.stringify({ chat_type: "group", chat_id: current.id, content: t }) });
  await refreshCurrent("group"); loadGroups();
}
async function searchMembers() {
  const q = $("member-search-inp").value.trim();
  if (q.length < 1) { $("member-search-results").innerHTML = ""; return; }
  const r = await api(`/users/search?q=${encodeURIComponent(q)}`);
  $("member-search-results").innerHTML = r.users.map(u => `
    <div class="row-item slim"><div class="avatar tiny">${esc(u.nick[0].toUpperCase())}</div>
    <div class="row-info"><b>${esc(u.nick)}</b></div>
    <button class="btn primary tiny" data-add="${u.id}">+ в группу</button></div>`).join("") || `<div class="empty-state small">[ не найдено ]</div>`;
  $("member-search-results").querySelectorAll("[data-add]").forEach(b => b.onclick = async () => {
    const nick = b.closest(".row-item").querySelector("b").textContent;
    try {
      await api(`/groups/${current.id}/members`, { method: "POST", body: JSON.stringify({ nick }) });
      toast("Добавлен ✓", "ok");
      await loadGroupCtx(); await refreshCurrent("group");
    } catch (e) { toast(e.message, "err"); }
  });
}

/* ---------- ЗАЯВКИ ---------- */
async function loadRequests() {
  const r = await api("/friends/requests");
  $("req-in-list").innerHTML = r.incoming.length ? r.incoming.map(x => `
    <div class="row-item"><div class="avatar small">${esc(x.nick[0].toUpperCase())}</div>
    <div class="row-info"><b>${esc(x.nick)}</b><span>хочет добавить тебя</span></div>
    <div class="row-actions"><button class="btn primary tiny" data-acc="${x.rid}">принять</button>
    <button class="btn danger tiny" data-dec="${x.rid}">отклонить</button></div></div>`).join("")
    : `<div class="empty-state small">[ входящих нет ]</div>`;
  $("req-out-list").innerHTML = r.outgoing.length ? r.outgoing.map(x => `
    <div class="row-item"><div class="avatar small">${esc(x.nick[0].toUpperCase())}</div>
    <div class="row-info"><b>${esc(x.nick)}</b><span>ожидает ответа</span></div></div>`).join("")
    : `<div class="empty-state small">[ исходящих нет ]</div>`;
  $("req-in-list").querySelectorAll("[data-acc]").forEach(b => b.onclick = async () => {
    try { await api(`/friends/requests/${b.dataset.acc}/accept`, { method: "POST" }); loadRequests(); toast("Друг добавлен ✓", "ok"); }
    catch (e) { toast(e.message, "err"); }
  });
  $("req-in-list").querySelectorAll("[data-dec]").forEach(b => b.onclick = async () => {
    try { await api(`/friends/requests/${b.dataset.dec}/decline`, { method: "POST" }); loadRequests(); }
    catch (e) { toast(e.message, "err"); }
  });
  await loadFriends();
}
async function loadFriends() {
  const r = await api("/friends");
  friends = r.friends;
}
async function addFriend() {
  const nick = $("inp-add-nick").value.trim();
  if (!nick) return;
  try {
    const r = await api("/friends/requests", { method: "POST", body: JSON.stringify({ nick }) });
    toast(r.accepted ? "Заявка встречная — теперь вы друзья ✓" : "Заявка отправлена ✓", "ok");
    $("inp-add-nick").value = "";
    loadRequests();
  } catch (e) { toast(e.message, "err"); }
}
if ($("btn-add-friend")) $("btn-add-friend").onclick = addFriend;

/* ---------- ПРОФИЛЬ ---------- */
async function loadProfile() {
  $("prof-nick").textContent = me.nick;
  $("prof-created").textContent = me.created_at || "—";
  $("rec-status").textContent = me.has_recovery ? "код задан ✓ (не показывается)" : "не задан";
  document.querySelector(`input[name="privacy"][value="${me.group_add_mode || "friends"}"]`).checked = true;
}
async function changePass() {
  const c = $("pass-current").value, n = $("pass-new").value, n2 = $("pass-new2").value;
  if (n !== n2) return toast("Новые пароли не совпадают", "err");
  try {
    await api("/profile/password", { method: "POST", body: JSON.stringify({ current_password: c, new_password: n }) });
    toast("Пароль изменён ✓", "ok");
    $("pass-current").value = $("pass-new").value = $("pass-new2").value = "";
  } catch (e) { toast(e.message, "err"); }
}
async function saveRec() {
  try {
    await api("/profile/recovery", { method: "POST", body: JSON.stringify({ recovery_code: $("rec-inp").value, current_password: $("rec-pass").value }) });
    toast("Секретный код сохранён ✓", "ok");
    me.has_recovery = true;
    $("rec-status").textContent = "код задан ✓ (не показывается)";
    $("rec-inp").value = $("rec-pass").value = "";
  } catch (e) { toast(e.message, "err"); }
}
async function savePrivacy() {
  const v = document.querySelector('input[name="privacy"]:checked').value;
  try {
    await api("/profile/privacy", { method: "POST", body: JSON.stringify({ group_add_mode: v }) });
    me.group_add_mode = v;
    toast(v === "nobody" ? "Теперь добавить тебя можно только твоё самостоятельное вступление по коду" : "Добавлять тебя могут только друзья", "ok");
  } catch (e) { toast(e.message, "err"); }
}
function buildThemePicker() {
  const p = $("theme-picker");
  if (!p || p.children.length) return;
  p.innerHTML = THEMES.map(t => `<button class="theme-dot" data-theme="${t}" title="${t}"></button>`).join("");
  p.querySelectorAll(".theme-dot").forEach(b => b.onclick = () => applyTheme(b.dataset.theme));
  applyTheme(localStorage.getItem("prism_theme") || "neon");
}
function buildEmojiPicker() {
  const p = $("emoji-picker");
  if (!p) return;
  p.innerHTML = EMOJIS.map(e => `<button data-e="${e}">${e}</button>`).join("");
}

/* ---------- БЕЗОПАСНОСТЬ ---------- */
async function loadSecurity() {
  const [s, l] = await Promise.all([api("/security/sessions"), api("/security/log")]);
  $("sessions-list").innerHTML = s.sessions.map(x => `
    <div class="row-item slim"><div class="avatar tiny">${x.current ? "●" : "○"}</div>
    <div class="row-info"><b>${esc(x.device || "устройство")}</b><span>${esc(x.created_at)} · активность ${esc(x.last_seen)}</span></div>
    ${x.current ? '<i class="role-tag admin">текущая</i>' : `<button class="btn danger tiny" data-rev="${x.id}">отозвать</button>`}</div>`).join("");
  $("sessions-list").querySelectorAll("[data-rev]").forEach(b => b.onclick = async () => {
    try { await api(`/security/sessions/${b.dataset.rev}/revoke`, { method: "POST" }); loadSecurity(); toast("Сессия отозвана", "ok"); }
    catch (e) { toast(e.message, "err"); }
  });
  $("sec-log-list").innerHTML = l.log.length ? l.log.map(x => `
    <div class="log-row"><span class="log-time">${esc(x.created_at)}</span><b>${esc(x.event)}</b><span class="log-ip">${esc(x.ip)}</span></div>`).join("")
    : `<div class="empty-state small">[ журнал пуст ]</div>`;
}
async function revokeAll() {
  confirmBox("Разорвать все сессии, кроме текущей?", async () => {
    try { await api("/security/revoke-all", { method: "POST" }); loadSecurity(); toast("Все прочие сессии закрыты", "ok"); }
    catch (e) { toast(e.message, "err"); }
  });
}

/* ---------- СТАРТ ---------- */
(async function init() {
  bindAuth();
  if ($("sb-user-nick")) {
    if (!token) { location.href = "index.html"; return; }
    try {
      me = (await api("/me")).user;
      bindMain();
      await enterMain();
    } catch (e) {
      localStorage.removeItem("prism_token");
      location.href = "index.html";
    }
  }
})();
