import { api, token } from "./api.js";
import { loadMe, currentUser, isAdmin, logout } from "./auth.js";
import { route, match, navigate, currentPath, currentQuery } from "./router.js";
import { esc, alertBox, toast } from "./ui.js";

import login from "./pages/login.js";
import register from "./pages/register.js";
import dashboard from "./pages/Dashboard.js";
import barter from "./pages/barter.js";
import sessions from "./pages/sessions.js";
import sessionDetail from "./pages/session-detail.js";
import notifications from "./pages/notifications.js";
import profile from "./pages/profile.js";
import profilePublic from "./pages/profile-public.js";
import matching from "./pages/matching.js";
import catalog from "./pages/catalog.js";
import admin from "./pages/admin.js";
import groups from "./pages/groups.js";
import learningNeeds from "./pages/learning-needs.js";
import chat from "./pages/chat.js";
import { connectRealtime, disconnectRealtime, isConnected, on } from "./realtime.js";
import { ensureUserIdentity, KeyBackupRequired } from "./chat-crypto.js";
import { skeletonFor } from "./skeleton.js";
import { initGlassSidebar, setActive, sidebarCollapsed } from "./glass-sidebar.js";

// ---- Tabel rute. Halaman baru = satu berkas di js/pages/ + satu baris di sini. ----
route("/login", login, { auth: false, shell: false });
route("/register", register, { auth: false, shell: false });
route("/dashboard", dashboard);
route("/catalog", catalog, { auth: false });
route("/barter", barter);
route("/sessions", sessions);
route("/sessions/:id", sessionDetail);
route("/chat", chat);
route("/chat/:roomId", chat);
route("/notifications", notifications);
route("/profile", profile);
route("/profile/:id", profilePublic, { auth: false });
route("/matching", matching);
route("/groups", groups);
route("/learning-needs", learningNeeds);
route("/admin", admin, { admin: true });

// ---- Tema terang/gelap (disimpan di localStorage, dasar pilihan diset di <head> index.html) ----
function currentTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}
function toggleTheme() {
  const next = currentTheme() === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  document.documentElement.setAttribute("data-bs-theme", next);
  try { localStorage.setItem("gk-theme", next); } catch { /* mode privat: abaikan */ }
  const icon = document.querySelector("#gk-theme-toggle i");
  if (icon) icon.className = "bi " + (next === "dark" ? "bi-sun-fill" : "bi-moon-stars-fill");
}

const app = document.getElementById("app");
let badgeFallbackTimer = null;

const NAV = [
  ["/dashboard", "bi-house", "Beranda"],
  ["/catalog", "bi-grid", "Katalog skill"],
  ["/matching", "bi-search", "Cari partner"],
  ["/barter", "bi-arrow-left-right", "Barter keahlian"],
  ["/sessions", "bi-calendar-event", "Sesi belajar"],
  ["/chat", "bi-chat-dots", "Chat"],
  ["/notifications", "bi-bell", "Notifikasi"],
  ["/groups", "bi-people", "Kelompok belajar"],
  ["/learning-needs", "bi-lightbulb", "Kebutuhan belajar"],
  ["/profile", "bi-person", "Profil saya"],
];

const initials = (n = "") => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
const today = () => new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function allNavItems() {
  const items = [...NAV];
  if (isAdmin()) {
    items.push(["/admin", "bi-shield-check", "Admin Panel"]);
  }
  return items;
}

// Shell dirender SEKALI; pindah halaman hanya mengganti isi #view (animasi sidebar tidak reset).
function shellHtml() {
  const collapsed = sidebarCollapsed();
  const navItems = allNavItems();
  const items = navItems.map(([href, icon, label]) => `
    <a href="#${href}" class="gs-item" data-href="${href}" data-tip="${label}">
      <i class="bi ${icon}" aria-hidden="true"></i><span class="gs-fade">${label}</span>
      ${href === "/notifications" ? '<em id="gk-notif-badge" class="gs-badge" hidden>0</em>' : ""}
      ${href === "/chat" ? '<em id="gk-chat-badge" class="gs-badge" hidden>0</em>' : ""}
    </a>`).join("");
  const bottom = navItems.map(([href, icon, label]) =>
    `<a href="#${href}" data-href="${href}"><i class="bi ${icon}" aria-hidden="true"></i>${label.split(" ")[0]}</a>`).join("");
  const u = currentUser();
  return `
  <div class="gs-shell${collapsed ? " is-collapsed" : ""}">
    <aside class="gs-side" aria-label="Navigasi utama">
      <button class="gs-toggle" type="button" aria-expanded="${!collapsed}" aria-label="${collapsed ? "Perluas" : "Ciutkan"} sidebar"><i class="bi bi-chevron-left"></i></button>
      <a class="gs-brand" href="#/dashboard" aria-label="GAKBISA - beranda">
        <span class="gs-mark" aria-hidden="true">G</span>
        <span class="gs-fade"><b>GAKBISA.</b><small>Gantian Ajari, Kita Bisa!</small></span>
      </a>
      <div class="gs-label gs-fade">RUANG BELAJAR</div>
      <nav class="gs-nav"><div class="gs-hl"></div>${items}</nav>
      <div class="gs-me">
        <span class="gs-avatar">${esc(initials(u?.fullName))}</span>
        <span class="gs-fade"><b>${esc(u?.fullName ?? "")}${isAdmin() ? " (admin)" : ""}</b><small>Mahasiswa</small></span>
        <button id="gk-logout" class="gs-logout" type="button" aria-label="Keluar" title="Keluar"><i class="bi bi-box-arrow-right"></i></button>
      </div>
    </aside>
    <div class="gs-body">
      <header class="gs-top">
        <span id="gs-crumb" class="gs-crumb"></span>
        <form id="gk-nav-search" class="gs-search" role="search"><i class="bi bi-search" aria-hidden="true"></i>
          <input name="keyword" type="search" placeholder="Cari partner keahlian..." aria-label="Cari partner keahlian" autocomplete="off"></form>
        <span class="gs-date">${esc(today())}</span>
        <button id="gk-theme-toggle" type="button" class="gs-icon-btn" aria-label="Ganti tema terang/gelap" title="Ganti tema">
          <i class="bi ${currentTheme() === "dark" ? "bi-sun-fill" : "bi-moon-stars-fill"}" aria-hidden="true"></i></button>
      </header>
      <main id="view" class="gs-main"></main>
    </div>
    <nav class="gs-bottom" aria-label="Navigasi bawah">${bottom}</nav>
  </div>`;
}

function guestShellHtml() {
  return `
    <div class="gk-guest-shell">
      <header class="gk-guest-header">
        <a class="gk-guest-brand" href="#/catalog" aria-label="GAKBISA - Katalog skill">GAKBISA.</a>
        <nav class="gk-guest-nav" aria-label="Navigasi tamu">
          <a href="#/catalog">Katalog skill</a>
          <button id="gk-theme-toggle" type="button" class="gk-guest-theme" aria-label="Ganti tema terang/gelap" title="Ganti tema">
            <i class="bi ${currentTheme() === "dark" ? "bi-sun-fill" : "bi-moon-stars-fill"}" aria-hidden="true"></i>
          </button>
          <a class="gk-guest-login" href="#/login">Masuk</a>
          <a class="gk-guest-register" href="#/register">Daftar</a>
        </nav>
      </header>
      <main id="view" class="gk-guest-main"></main>
    </div>`;
}

// Kunci E2EE dibuat & didaftarkan sejak login (di latar belakang), bukan saat ruang chat pertama dibuka.
// Dengan begitu lawan bicara bisa langsung membuat kunci ruang dan mengirim pesan tanpa menunggu kita.
let chatKeyUserId = null;
function activateChatKey() {
  const user = currentUser();
  if (!user || chatKeyUserId === user.id) return;
  chatKeyUserId = user.id;
  ensureUserIdentity(user.id).catch((error) => {
    // Perlu pulihkan kunci: ditangani saat ruang chat dibuka. Galat lain (mis. jaringan): coba lagi nanti.
    if (!(error instanceof KeyBackupRequired)) chatKeyUserId = null;
  });
}

function mountShell(path) {
  if (!currentUser()) {
    stopBadgeFallback();
    disconnectRealtime();
    if (!app.querySelector(".gk-guest-shell")) {
      app.innerHTML = guestShellHtml();
      document.getElementById("gk-theme-toggle").onclick = toggleTheme;
    }
    return document.getElementById("view");
  }
  let shell = app.querySelector(".gs-shell");
  if (!shell) {
    app.innerHTML = shellHtml();
    shell = app.querySelector(".gs-shell");
    initGlassSidebar(shell);
    document.getElementById("gk-theme-toggle").onclick = toggleTheme;
    document.getElementById("gk-nav-search").onsubmit = (ev) => {
      ev.preventDefault();
      const v = new FormData(ev.target).get("keyword").toString().trim();
      navigate("/matching" + (v ? "?keyword=" + encodeURIComponent(v) : ""));
    };
    document.getElementById("gk-logout").onclick = () => { disconnectRealtime(); logout(); navigate("/login"); };
    refreshBadge();
    window.addEventListener("gk:chat-unread", refreshBadge);
  }
  connectRealtime();
  activateChatKey();
  if (!isConnected()) startBadgeFallback();
  setActive(shell, path);
  const cur = allNavItems().find(([h]) => path === h || path.startsWith(h + "/"));
  document.getElementById("gs-crumb").textContent = "Ruang belajar" + (cur ? " / " + cur[2] : "");
  document.querySelector("#gk-nav-search input").value = path === "/matching" ? (currentQuery().get("keyword") || "") : "";
  return document.getElementById("view");
}

function setBadge(id, count) {
  const badge = document.getElementById(id);
  if (!badge || count == null) return;
  badge.textContent = id === "gk-chat-badge" && count > 99 ? "99+" : String(count);
  badge.hidden = count === 0;
}

function startBadgeFallback() {
  if (badgeFallbackTimer || !token.get()) return;
  badgeFallbackTimer = setInterval(refreshBadge, 60_000);
}

function stopBadgeFallback() {
  clearInterval(badgeFallbackTimer);
  badgeFallbackTimer = null;
}

async function refreshBadge() {
  const badge = document.getElementById("gk-notif-badge");
  const chatBadge = document.getElementById("gk-chat-badge");
  if (!currentUser() || !token.get()) return;
  const [notificationCount, chatCount] = await Promise.allSettled([
    badge ? api("/api/notifications/unread-count", { cache: false }) : Promise.resolve(null),
    chatBadge ? api("/api/chat/rooms/unread-count", { cache: false }) : Promise.resolve(null),
  ]);
  if (badge && notificationCount.status === "fulfilled" && notificationCount.value) {
    badge.textContent = notificationCount.value.count;
    badge.hidden = notificationCount.value.count === 0;
  }
  if (chatBadge && chatCount.status === "fulfilled" && chatCount.value) {
    chatBadge.textContent = chatCount.value.count > 99 ? "99+" : chatCount.value.count;
    chatBadge.hidden = chatCount.value.count === 0;
  }
}

async function render() {
  const path = currentPath();
  const r = match(path);
  if (!r) { app.innerHTML = `<div class="container py-5">${alertBox("Halaman tidak ditemukan: " + path)}</div>`; return; }

  if (r.auth && !currentUser()) { navigate("/login"); return; }
  if (!r.auth && currentUser() && (path === "/login" || path === "/register")) { navigate("/dashboard"); return; }

  let view;
  if (r.shell) {
    view = mountShell(path);
  } else {
    stopBadgeFallback();
    app.innerHTML = '<div id="view"></div>';
    view = document.getElementById("view");
  }

  if (r.admin && !isAdmin()) { view.innerHTML = alertBox("Halaman ini khusus admin."); return; }

  view.innerHTML = skeletonFor(path);
  try {
    await r.handler(view, r.params);
  } catch (e) {
    view.innerHTML = alertBox(e.message || "Terjadi kesalahan");
  }
}

window.addEventListener("hashchange", render);
on("NOTIFICATION_NEW", (event) => {
  if (event.unreadCount != null) setBadge("gk-notif-badge", event.unreadCount);
  const title = event.title || "Notifikasi baru";
  const body = event.body ? `: ${event.body}` : "";
  toast(`${title}${body}`, "info");
  if (event.notificationType === "CHAT") {
    refreshBadge();
    window.dispatchEvent(new Event("gk:rooms-sync"));
  }
});
on("NOTIFICATION_READ", (event) => setBadge("gk-notif-badge", event.unreadCount));
on("NOTIFICATION_UNREAD_COUNT", (event) => setBadge("gk-notif-badge", event.count));
const syncChatBadges = () => {
  refreshBadge();
  window.dispatchEvent(new Event("gk:rooms-sync"));
};
on("CHAT_MESSAGE_CREATED", syncChatBadges);
on("CHAT_MESSAGE_EDITED", syncChatBadges);
on("CHAT_MESSAGE_DELETED", syncChatBadges);
on("ROOM_READ", refreshBadge);
on("CONNECTION", ({ connected }) => {
  if (connected) {
    stopBadgeFallback();
    refreshBadge();
    window.dispatchEvent(new Event("gk:rooms-sync"));
  } else startBadgeFallback();
});
on("SYNC_REQUIRED", () => {
  refreshBadge();
  window.dispatchEvent(new Event("gk:rooms-sync"));
});
window.addEventListener("gk:unauthorized", () => { disconnectRealtime(); navigate("/login"); });

await loadMe();
render();
