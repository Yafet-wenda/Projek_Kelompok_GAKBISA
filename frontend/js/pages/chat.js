import { api } from "../api.js";
import { currentUser } from "../auth.js";
import { navigate } from "../router.js";
import { esc, fmtDate, alertBox, toast } from "../ui.js";
import { mountChatRoom } from "../chat-room-ui.js";

const FILTERS = [
  ["ALL", "Semua"], ["DIRECT", "Pribadi"], ["CONTEXT", "Barter & Sesi"], ["GROUP", "Grup"],
];

export default async function page(view, { roomId = null } = {}) {
  let rooms = [];
  let currentFilter = "ALL";
  let query = "";
  let candidates = [];
  let roomCleanup = null;
  try { rooms = await api("/api/chat/rooms", { cache: false }); }
  catch (error) { view.innerHTML = alertBox(error.message || "Inbox chat tidak dapat dimuat."); return; }

  let activeRoom = roomId ? rooms.find((room) => String(room.id) === String(roomId)) : null;
  if (roomId && !activeRoom) {
    try { activeRoom = await api(`/api/chat/rooms/${roomId}`, { cache: false }); }
    catch (error) { view.innerHTML = alertBox(error.message); return; }
  }

  view.innerHTML = `
    <section class="gk-card cr-inbox">
      <header class="cr-inbox-head"><div><h1 class="h4 fw-bold mb-1">Inbox Chat</h1><p class="small text-muted mb-0">Percakapan pribadi, barter, sesi, dan kelompok dalam satu tempat.</p></div>
        <div class="d-flex gap-2"><button class="btn btn-outline-primary" data-new-direct><i class="bi bi-chat-left-text me-1"></i>Chat baru</button><button class="gk-btn text-white" style="background:var(--gk-primary)" data-new-group><i class="bi bi-people me-1"></i>Buat grup chat</button></div></header>
      <div class="cr-inbox-grid">
        <aside class="cr-inbox-list">
          <label class="visually-hidden" for="cr-room-search">Cari ruang</label><input id="cr-room-search" class="form-control mb-2" type="search" placeholder="Cari ruang atau nama…">
          <div class="cr-filters">${FILTERS.map(([id, label]) => `<button type="button" class="btn btn-sm ${id === "ALL" ? "btn-primary" : "btn-outline-secondary"}" data-filter="${id}">${label}</button>`).join("")}</div>
          <div id="cr-room-list" class="cr-room-list"></div>
        </aside>
        <main class="cr-inbox-room" id="cr-inbox-room"></main>
      </div>
    </section>
    <dialog id="cr-new-chat-dialog" class="gk-dialog cr-dialog"></dialog>`;

  const roomList = view.querySelector("#cr-room-list");
  const roomHost = view.querySelector("#cr-inbox-room");
  const search = view.querySelector("#cr-room-search");
  const dialog = view.querySelector("#cr-new-chat-dialog");

  function preview(room) {
    if (!room.lastMessage) return "Belum ada pesan";
    if (room.lastMessage.deleted) return "Pesan dihapus";
    return room.lastMessage.encrypted ? "Pesan terenkripsi" : "Pesan lama sebelum E2EE";
  }

  function filteredRooms() {
    const term = query.trim().toLocaleLowerCase("id-ID");
    return rooms.filter((room) => {
      const matchesType = currentFilter === "ALL" || room.contextType === currentFilter
        || currentFilter === "CONTEXT" && ["BARTER", "SESSION"].includes(room.contextType);
      return matchesType && (!term || room.name.toLocaleLowerCase("id-ID").includes(term));
    });
  }

  function renderList() {
    const items = filteredRooms();
    roomList.innerHTML = items.length ? items.map((room) => `
      <a class="cr-room-item ${String(room.id) === String(roomId) ? "is-active" : ""}" href="#/chat/${esc(room.id)}">
        <span class="cr-room-avatar"><i class="bi ${room.type === "GROUP" ? "bi-people" : "bi-person"}"></i></span>
        <span class="cr-room-copy"><strong>${esc(room.name)}</strong><small>${esc(preview(room))}</small></span>
        <span class="cr-room-meta"><small>${esc(fmtDate(room.lastMessageAt))}</small>${room.unreadCount ? `<b class="cr-unread">${esc(room.unreadCount > 99 ? "99+" : room.unreadCount)}</b>` : ""}</span>
      </a>`).join("") : `<div class="cr-list-empty">${rooms.length ? "Tidak ada ruang yang cocok." : "Belum ada percakapan. Mulai chat baru atau buka chat dari barter, sesi, profil, dan kelompok."}</div>`;
  }

  async function refreshRooms() {
    try { rooms = await api("/api/chat/rooms", { cache: false }); renderList(); }
    catch { /* daftar saat ini tetap terlihat sampai server dapat dijangkau */ }
  }
  const cleanup = () => {
    window.removeEventListener("gk:rooms-sync", refreshRooms);
    roomCleanup?.();
  };
  window.addEventListener("gk:rooms-sync", refreshRooms);
  window.addEventListener("hashchange", cleanup, { once: true });

  renderList();
  search.addEventListener("input", () => { query = search.value; renderList(); });
  view.querySelectorAll("[data-filter]").forEach((button) => button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;
    view.querySelectorAll("[data-filter]").forEach((item) => item.className = `btn btn-sm ${item === button ? "btn-primary" : "btn-outline-secondary"}`);
    renderList();
  }));

  if (activeRoom) roomCleanup = mountChatRoom(roomHost, activeRoom);
  else roomHost.innerHTML = `<div class="cr-empty-room"><i class="bi bi-chat-square-text"></i><h2 class="h5">Pilih percakapan</h2><p>Pesan baru dienkripsi di perangkat sebelum dikirim. Isi pesan tidak dapat dicari di server.</p></div>`;

  view.addEventListener("gk:room-list-refresh", renderList);
  view.querySelector("[data-new-direct]").onclick = () => showCreateDialog("direct");
  view.querySelector("[data-new-group]").onclick = () => showCreateDialog("group");

  async function showCreateDialog(mode) {
    dialog.innerHTML = `<div class="gk-card p-4"><div class="d-flex justify-content-between align-items-start"><div><h2 class="h5 fw-bold">${mode === "direct" ? "Mulai chat pribadi" : "Buat grup chat"}</h2><p class="small text-muted">${mode === "direct" ? "Pilih partner untuk ruang pribadi E2EE." : "Anggota grup hanya dapat membaca pesan setelah menerima kunci ruang."}</p></div><button type="button" class="btn-close" data-close aria-label="Tutup"></button></div><div id="new-chat-error"></div><div class="text-muted small">Memuat rekomendasi…</div></div>`;
    dialog.showModal();
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    try {
      candidates = await api("/api/matching/candidates", { query: { limit: 10 }, cache: false });
      const people = candidates.filter((candidate) => candidate.userId !== currentUser().id);
      const form = mode === "direct" ? `
        <label class="form-label">Cari partner<input class="form-control mb-2" name="search" type="search" placeholder="Nama atau kampus"></label>
        <div class="cr-candidate-list">${people.map((candidate) => `<button type="button" class="cr-candidate" data-user="${esc(candidate.userId)}"><strong>${esc(candidate.fullName)}</strong><small>${esc([candidate.campus, candidate.studyProgram].filter(Boolean).join(" · ") || "Mahasiswa GAKBISA")}</small></button>`).join("") || "<p class='text-muted'>Belum ada rekomendasi partner.</p>"}</div>` : `
        <form id="create-chat-group"><label class="form-label">Nama grup<input class="form-control" name="name" maxlength="120" required></label><label class="form-label">Pilih anggota<select class="form-select" name="memberIds" multiple size="6">${people.map((candidate) => `<option value="${esc(candidate.userId)}">${esc(candidate.fullName)}${candidate.campus ? ` · ${esc(candidate.campus)}` : ""}</option>`).join("")}</select></label><button class="btn btn-primary" type="submit">Buat grup chat</button></form>`;
      dialog.querySelector(".gk-card").innerHTML = `<div class="d-flex justify-content-between align-items-start"><div><h2 class="h5 fw-bold">${mode === "direct" ? "Mulai chat pribadi" : "Buat grup chat"}</h2><p class="small text-muted">${mode === "direct" ? "Pilih partner untuk ruang pribadi E2EE." : "Anggota grup hanya dapat membaca pesan setelah menerima kunci ruang."}</p></div><button type="button" class="btn-close" data-close aria-label="Tutup"></button></div><div id="new-chat-error"></div>${form}<div class="text-end mt-3"><button type="button" class="btn btn-outline-secondary" data-close>Batal</button></div>`;
      dialog.querySelectorAll("[data-close]").forEach((button) => button.onclick = () => dialog.close());
      if (mode === "direct") {
        const list = dialog.querySelector(".cr-candidate-list");
        dialog.querySelector("[name=search]").oninput = (event) => {
          const term = event.target.value.toLocaleLowerCase("id-ID");
          list.querySelectorAll("[data-user]").forEach((button) => { button.hidden = !button.textContent.toLocaleLowerCase("id-ID").includes(term); });
        };
        list.onclick = async (event) => {
          const button = event.target.closest("[data-user]"); if (!button) return;
          try {
            const room = await api("/api/chat/rooms/direct", { method: "POST", body: { targetUserId: button.dataset.user } });
            dialog.close(); navigate(`/chat/${room.id}`);
          } catch (error) { dialog.querySelector("#new-chat-error").innerHTML = alertBox(error.message); }
        };
      } else {
        dialog.querySelector("#create-chat-group").onsubmit = async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const memberIds = [...event.currentTarget.elements.memberIds.selectedOptions].map((option) => option.value);
          try {
            const room = await api("/api/chat/rooms/group", { method: "POST", body: { name: data.get("name"), memberIds } });
            dialog.close(); navigate(`/chat/${room.id}`);
          } catch (error) { dialog.querySelector("#new-chat-error").innerHTML = alertBox(error.message); }
        };
      }
    } catch (error) { dialog.querySelector("#new-chat-error").innerHTML = alertBox(error.message); }
  }
}
