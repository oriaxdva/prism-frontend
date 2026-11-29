// ================= PRISM APP.JS =================
const API = "http://127.0.0.1:5000";

const THEMES = [
  { id: "terminal", name: "Терминальный зелёный", color: "#00ff66" },
  { id: "cyan",     name: "Тёмно-циановый",       color: "#00a8cc" },
  { id: "pink",     name: "Яркий розовый",        color: "#ff2fa0" },
  { id: "blue",     name: "Глубокий синий",       color: "#2f5bff" },
  { id: "red",      name: "Яростный красный",     color: "#ff3344" },
  { id: "beet",     name: "Свекольно-фиолетовый", color: "#a0155f" },
];

// ---------- Темы ----------
function applyTheme(id) {
  if (!THEMES.some(t => t.id === id)) id = "cyan";
  document.body.dataset.theme = id;
  localStorage.setItem("prism-theme", id);
}

function currentTheme() {
  return localStorage.getItem("prism-theme") || "cyan";
}

function hexToTheme(hex) {
  const t = THEMES.find(t => t.color.toLowerCase() === (hex || "").toLowerCase());
  return t ? t.id : "cyan";
}

function renderThemeDots(container, onPick) {
  if (!container) return;
  container.innerHTML = "";
  for (const t of THEMES) {
    const dot = document.createElement("button");
    dot.className = "theme-dot" + (t.id === currentTheme() ? " active" : "");
    dot.style.background = t.color;
    dot.title = t.name;
    dot.onclick = () => {
      applyTheme(t.id);
      container.querySelectorAll(".theme-dot").forEach(d => d.classList.remove("active"));
      dot.classList.add("active");
      if (onPick) onPick(t.id);
    };
    container.appendChild(dot);
  }
}

// ---------- Утилиты ----------
function el(id) { return document.getElementById(id); }

function esc(s) {
  const d = document.createElement("div");
  d.textContent = s == null ? "" : s;
  return d.innerHTML;
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (res.status === 401) {
    window.location.href = "index.html";
    throw new Error("unauthorized");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Ошибка сервера");
  return data;
}

// ================= СТРАНИЦА ВХОДА =================
function initAuthPage() {
  applyTheme(currentTheme());
  renderThemeDots(el("theme-dots"));

  let mode = "login";
  const form = el("auth-form");
  const submitBtn = form.querySelector("button[type=submit]");
  const errEl = el("auth-error");

  document.querySelectorAll(".auth-tabs .tab").forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll(".auth-tabs .tab").forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      mode = tab.dataset.tab;
      submitBtn.textContent = mode === "login" ? "Войти" : "Создать аккаунт";
      errEl.textContent = "";
    };
  });

  form.onsubmit = async (e) => {
    e.preventDefault();
    const nick = el("nick").value.trim();
    const password = el("password").value;
    errEl.textContent = "";
    try {
      const res = await fetch(`${API}/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ nick, password }),
      });
      const data = await res.json();
      if (!res.ok) { errEl.textContent = data.error || "Ошибка"; return; }
      window.location.href = "main.html";
    } catch {
      errEl.textContent = "Сервер недоступен. Запусти бэкенд: python app.py";
    }
  };
}

// ================= ГЛАВНАЯ ПАНЕЛЬ =================
let me = null;
let currentPeer = null;

function switchView(view) {
  document.querySelectorAll(".menu-item[data-view]")
    .forEach(i => i.classList.toggle("active", i.dataset.view === view));
  document.querySelectorAll(".view")
    .forEach(v => v.classList.toggle("active", v.id === `view-${view}`));
  const titles = { work: "Что сейчас в работе", chats: "Чаты", friends: "Друзья" };
  el("view-title").textContent = titles[view] || "Prism";
}

async function loadStats() {
  try {
    const s = await api("/stats");
    el("metric-messages").textContent = s.total_messages;
    el("metric-unread").textContent = s.unread;
    el("metric-friends").textContent = s.total_friends;
  } catch {}
}

// ---------- Чаты ----------
async function loadChats(quiet) {
  try {
    const data = await api("/chats");
    const list = el("chat-list");
    if (!data.chats.length) {
      list.innerHTML = `<li class="empty">Пока нет чатов. Добавь друзей во вкладке «Друзья» и напиши первым!</li>`;
      return;
    }
    list.innerHTML = data.chats.map(c => `
      <li class="chat-item ${currentPeer === c.peer_id ? "active" : ""}" data-id="${c.peer_id}">
        <span class="chat-nick">${esc(c.nick)}${c.unread ? ` <span class="unread-badge">${c.unread}</span>` : ""}</span>
        <span class="chat-preview">${esc(c.last_message || "")}</span>
      </li>
    `).join("");
    list.querySelectorAll(".chat-item").forEach(item => {
      item.onclick = () => openChat(Number(item.dataset.id));
    });
  } catch (e) { if (!quiet) console.error(e); }
}

async function openChat(peerId) {
  currentPeer = peerId;
  document.querySelectorAll(".chat-item").forEach(i =>
    i.classList.toggle("active", Number(i.dataset.id) === peerId));
  await refreshChat();
  loadChats(true);
}

async function refreshChat() {
  if (!currentPeer) return;
  try {
    const data = await api(`/messages/${currentPeer}`);
    el("chat-header").innerHTML =
      `<b>${esc(data.peer.nick)}</b>` +
      (data.peer.status_text ? ` <span class="chat-status">${esc(data.peer.status_text)}</span>` : "");
    const box = el("chat-messages");
    box.innerHTML = data.messages.map(m => `
      <div class="msg ${m.sender_id === me.user_id ? "mine" : "theirs"}">
        <div class="msg-text">${esc(m.content)}</div>
        ${m.sender_id === me.user_id ? `<div class="msg-meta">${m.read ? "✓✓" : "✓"}</div>` : ""}
      </div>
    `).join("");
    box.scrollTop = box.scrollHeight;
  } catch (e) {
    el("chat-header").textContent = e.message;
  }
}

async function sendMessage(e) {
  e.preventDefault();
  const input = el("chat-input");
  const content = input.value.trim();
  if (!content || !currentPeer) return;
  try {
    await api("/messages/send", {
      method: "POST",
      body: JSON.stringify({ peer_id: currentPeer, content }),
    });
    input.value = "";
    await refreshChat();
    loadChats(true);
  } catch (err) {
    alert(err.message);
  }
}

// ---------- Друзья ----------
async function searchUsers() {
  const q = el("search-input").value.trim();
  try {
    const data = await api(`/users/search?q=${encodeURIComponent(q)}`);
    const list = el("search-results");
    if (!data.users.length) {
      list.innerHTML = `<li class="empty">Никого не нашлось</li>`;
      return;
    }
    list.innerHTML = data.users.map(u => {
      let action;
      if (u.relation === "friend") action = `<span class="pill ok">Друзья</span>`;
      else if (u.relation === "pending") action = `<span class="pill">Заявка отправлена</span>`;
      else if (u.relation === "incoming") action = `<span class="pill">Хочет добавить тебя</span>`;
      else action = `<button class="btn-small" data-add="${u.id}">+ Добавить</button>`;
      return `<li class="user-item">
        <span class="user-nick">${esc(u.nick)}</span>
        <span class="user-status">${esc(u.status_text || "")}</span>
        ${action}
      </li>`;
    }).join("");
    list.querySelectorAll("[data-add]").forEach(b => b.onclick = async () => {
      try {
        await api("/friends/request", { method: "POST", body: JSON.stringify({ user_id: Number(b.dataset.add) }) });
        searchUsers();
        loadFriendsData();
      } catch (e) { alert(e.message); }
    });
  } catch (e) { console.error(e); }
}

async function loadFriendsData() {
  try {
    const data = await api("/friends");

    el("requests-count").textContent = data.requests.length;
    el("requests-list").innerHTML = data.requests.length
      ? data.requests.map(r => `
        <li class="user-item">
          <span class="user-nick">${esc(r.from_nick)}</span>
          <span class="user-actions">
            <button class="btn-small" data-accept="${r.id}">✓ Принять</button>
            <button class="btn-small ghost" data-decline="${r.id}">✕</button>
          </span>
        </li>`).join("")
      : `<li class="empty">Заявок нет</li>`;

    el("friends-list").innerHTML = data.friends.length
      ? data.friends.map(f => `
        <li class="user-item">
          <span class="user-nick">${esc(f.nick)}</span>
          ${f.unread ? `<span class="unread-badge">${f.unread}</span>` : ""}
          <button class="btn-small" data-write="${f.id}">Написать</button>
        </li>`).join("")
      : `<li class="empty">Пока никого. Найди людей слева!</li>`;

    el("requests-list").querySelectorAll("[data-accept]").forEach(b => b.onclick = async () => {
      await api("/friends/respond", {
        method: "POST",
        body: JSON.stringify({ request_id: Number(b.dataset.accept), action: "accept" }),
      });
      loadFriendsData(); searchUsers(); loadChats(true); loadStats();
    });
    el("requests-list").querySelectorAll("[data-decline]").forEach(b => b.onclick = async () => {
      await api("/friends/respond", {
        method: "POST",
        body: JSON.stringify({ request_id: Number(b.dataset.decline), action: "decline" }),
      });
      loadFriendsData(); searchUsers();
    });
    el("friends-list").querySelectorAll("[data-write]").forEach(b => b.onclick = () => {
      switchView("chats");
      openChat(Number(b.dataset.write));
    });
  } catch (e) { console.error(e); }
}

function initMainPage() {
  applyTheme(currentTheme());
  renderThemeDots(el("theme-dots"));

  api("/me").then(u => {
    me = u;
    el("user-badge").textContent = `Онлайн: ${u.nick}`;
    loadStats();
    loadChats();
    loadFriendsData();
    searchUsers();
  }).catch(() => {});

  document.querySelectorAll(".menu-item[data-view]").forEach(item => {
    item.onclick = (e) => { e.preventDefault(); switchView(item.dataset.view); };
  });

  el("logout-btn").onclick = async (e) => {
    e.preventDefault();
    await fetch(`${API}/logout`, { method: "POST", credentials: "include" });
    window.location.href = "index.html";
  };

  el("chat-form").onsubmit = sendMessage;
  el("search-input").oninput = debounce(searchUsers, 300);

  // автообновление чата каждые 3 секунды
  setInterval(() => {
    if (currentPeer && el("view-chats").classList.contains("active")) {
      refreshChat();
      loadChats(true);
      loadStats();
    }
  }, 3000);
}

// ================= СТРАНИЦА ПРОФИЛЯ =================
function initProfilePage() {
  applyTheme(currentTheme());
  renderThemeDots(el("theme-dots"));

  const grid = el("theme-options");
  for (const t of THEMES) {
    const card = document.createElement("button");
    card.className = "theme-card" + (t.id === currentTheme() ? " active" : "");
    card.type = "button";
    card.innerHTML = `<span class="swatch" style="background:${t.color}"></span>${t.name}`;
    card.onclick = () => {
      applyTheme(t.id);
      grid.querySelectorAll(".theme-card").forEach(c => c.classList.remove("active"));
      card.classList.add("active");
    };
    grid.appendChild(card);
  }

  api("/profile").then(p => {
    el("profile-nick").textContent = p.nick;
    el("user-badge").textContent = `Онлайн: ${p.nick}`;
    el("hide_online_status").checked = p.hide_online_status;
    el("hide_read_receipts").checked = p.hide_read_receipts;
    el("only_friends_can_dm").checked = p.only_friends_can_dm;
    el("status_text").value = p.status_text || "";
    applyTheme(hexToTheme(p.accent_color));
  }).catch(() => {});

  el("save-profile").onclick = async () => {
    const body = {
      hide_online_status: el("hide_online_status").checked,
      hide_read_receipts: el("hide_read_receipts").checked,
      only_friends_can_dm: el("only_friends_can_dm").checked,
      accent_color: currentTheme(),
      status_text: el("status_text").value,
    };
    try {
      await api("/profile", { method: "PUT", body: JSON.stringify(body) });
      el("profile-msg").textContent = "Сохранено!";
      setTimeout(() => (el("profile-msg").textContent = ""), 2000);
    } catch (e) {
      el("profile-msg").textContent = "Ошибка: " + e.message;
    }
  };

  el("logout-btn").onclick = async (e) => {
    e.preventDefault();
    await fetch(`${API}/logout`, { method: "POST", credentials: "include" });
    window.location.href = "index.html";
  };
}

// ================= ЗАПУСК =================
document.addEventListener("DOMContentLoaded", () => {
  const body = document.body;
  if (body.classList.contains("auth-mode")) initAuthPage();
  else if (body.classList.contains("profile-mode")) initProfilePage();
  else if (body.classList.contains("dashboard-mode")) initMainPage();
});
