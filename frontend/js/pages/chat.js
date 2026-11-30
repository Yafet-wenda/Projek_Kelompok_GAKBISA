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

  function roomLabel(room) {
    return ({ DIRECT: "Pribadi", BARTER: "Barter", SESSION: "Sesi belajar", GROUP: "Grup" })[room.contextType] || "Chat";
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
        <span class="cr-room-copy"><strong>${esc(room.name)}</strong><small><span class="cr-room-context">${esc(roomLabel(room))}</span><span aria-hidden="true"> · </span>${esc(preview(room))}</small></span>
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

  // ---------- Helper avatar inisial (dipakai modal grup chat) ----------
  const AVATAR_COLORS = ["#F59E0B", "#10B981", "#6366F1", "#EC4899", "#14B8A6", "#F97316", "#8B5CF6", "#0EA5E9"];
  const initials = (name) => String(name || "?").trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
  const avatarColor = (seed) => { let h = 0; for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return AVATAR_COLORS[h % AVATAR_COLORS.length]; };
  const avatar = (person, size = "") => `<span class="cr-av ${size}" style="--av:${avatarColor(person.userId)}" aria-hidden="true">${esc(initials(person.fullName))}</span>`;
  const subtitle = (person) => [person.campus, person.studyProgram].filter(Boolean).join(" · ") || "Mahasiswa GAKBISA";
  const MAX_GROUP_MEMBERS = 50; // termasuk pembuat grup (batas yang sama dengan backend)

  // ---------- Buat grup chat: 2 langkah seperti WhatsApp ----------
  function renderGroupFlow(people) {
    const card = dialog.querySelector(".gk-card");
    card.className = "gk-card cr-gc";
    const selected = new Map(); // userId -> kandidat, urutan klik dipertahankan
    let groupName = "";

    const bindClose = () => card.querySelectorAll("[data-close]").forEach((button) => { button.onclick = () => dialog.close(); });
    const showError = (message) => { const box = card.querySelector("#new-chat-error"); if (box) box.innerHTML = message ? alertBox(message, "warning") : ""; };

    // Langkah 1: pilih anggota
    function renderPick() {
      card.innerHTML = `
        <header class="cr-gc__head">
          <button type="button" class="cr-gc__icon" data-close aria-label="Tutup"><i class="bi bi-x-lg"></i></button>
          <div class="cr-gc__titles"><h2>Tambah anggota grup</h2><small data-count></small></div>
        </header>
        <div id="new-chat-error" class="cr-gc__alert"></div>
        <div class="cr-gc__search"><i class="bi bi-search" aria-hidden="true"></i><input type="search" name="search" placeholder="Cari nama atau kampus…" aria-label="Cari anggota" autocomplete="off"></div>
        <div class="cr-gc__chips" data-chips hidden></div>
        <div class="cr-gc__section">Rekomendasi partner</div>
        <ul class="cr-gc__list" data-list>${people.map((person) => `
          <li data-row="${esc(person.userId)}"><label class="cr-gc__row">
            ${avatar(person)}
            <span class="cr-gc__who"><strong>${esc(person.fullName)}</strong><small>${esc(subtitle(person))}</small></span>
            <input type="checkbox" class="cr-gc__check" value="${esc(person.userId)}" ${selected.has(person.userId) ? "checked" : ""} aria-label="Pilih ${esc(person.fullName)}">
            <span class="cr-gc__box" aria-hidden="true"><i class="bi bi-check-lg"></i></span>
          </label></li>`).join("")}</ul>
        <p class="cr-gc__empty" data-empty ${people.length ? "hidden" : ""}>${people.length ? "Tidak ada anggota yang cocok." : "Belum ada rekomendasi partner."}</p>
        <button type="button" class="cr-gc__fab" data-next aria-label="Lanjut" title="Lanjut" disabled><i class="bi bi-arrow-right"></i></button>`;
      bindClose();

      const list = card.querySelector("[data-list]");
      const chips = card.querySelector("[data-chips]");
      const count = card.querySelector("[data-count]");
      const next = card.querySelector("[data-next]");
      const empty = card.querySelector("[data-empty]");
      const searchInput = card.querySelector("[name=search]");

      function sync() {
        chips.hidden = selected.size === 0;
        chips.innerHTML = [...selected.values()].map((person) => `
          <span class="cr-gc__chip">${avatar(person, "cr-av--xs")}<span>${esc(person.fullName)}</span>
            <button type="button" data-remove="${esc(person.userId)}" aria-label="Hapus ${esc(person.fullName)}"><i class="bi bi-x"></i></button></span>`).join("");
        count.textContent = selected.size ? `${selected.size} dari ${people.length} dipilih` : "Pilih anggota";
        next.disabled = selected.size === 0;
        list.querySelectorAll(".cr-gc__check").forEach((box) => { box.checked = selected.has(box.value); });
      }

      list.onchange = (event) => {
        const box = event.target.closest(".cr-gc__check"); if (!box) return;
        const person = people.find((item) => String(item.userId) === box.value);
        if (!person) return;
        if (box.checked) {
          if (selected.size + 1 >= MAX_GROUP_MEMBERS) { box.checked = false; showError(`Maksimal ${MAX_GROUP_MEMBERS} anggota dalam grup chat.`); return; }
          selected.set(person.userId, person);
        } else selected.delete(person.userId);
        showError(""); sync();
      };
      chips.onclick = (event) => {
        const remove = event.target.closest("[data-remove]"); if (!remove) return;
        const id = [...selected.keys()].find((key) => String(key) === remove.dataset.remove);
        selected.delete(id); sync();
      };
      searchInput.oninput = () => {
        const term = searchInput.value.trim().toLocaleLowerCase("id-ID");
        let visible = 0;
        list.querySelectorAll("[data-row]").forEach((row) => {
          const match = !term || row.textContent.toLocaleLowerCase("id-ID").includes(term);
          row.hidden = !match; if (match) visible += 1;
        });
        if (people.length) { empty.hidden = visible > 0; }
      };
      next.onclick = () => { if (selected.size) renderName(); };
      sync();
      searchInput.focus();
    }

    // Langkah 2: nama grup + ringkasan anggota
    function renderName() {
      const members = [...selected.values()];
      card.innerHTML = `
        <form id="create-chat-group" class="cr-gc__form" novalidate>
          <header class="cr-gc__head">
            <button type="button" class="cr-gc__icon" data-back aria-label="Kembali"><i class="bi bi-arrow-left"></i></button>
            <div class="cr-gc__titles"><h2>Grup baru</h2><small>Beri nama grup</small></div>
          </header>
          <div id="new-chat-error" class="cr-gc__alert"></div>
          <div class="cr-gc__name">
            <span class="cr-gc__groupav" aria-hidden="true"><i class="bi bi-people-fill"></i></span>
            <label class="cr-gc__namefield"><span class="visually-hidden">Nama grup</span>
              <input name="name" maxlength="120" required placeholder="Nama grup" autocomplete="off" value="${esc(groupName)}"><small data-len>${groupName.length}/120</small></label>
          </div>
          <p class="cr-gc__note"><i class="bi bi-lock-fill" aria-hidden="true"></i><span>Anggota grup hanya dapat membaca pesan setelah menerima kunci ruang.</span></p>
          <div class="cr-gc__section">Anggota: ${members.length}</div>
          <ul class="cr-gc__members">${members.map((person) => `<li>${avatar(person, "cr-av--lg")}<span>${esc(person.fullName)}</span></li>`).join("")}</ul>
          <button type="submit" class="cr-gc__fab" aria-label="Buat grup chat" title="Buat grup chat"><i class="bi bi-check-lg"></i></button>
        </form>`;
      const form = card.querySelector("#create-chat-group");
      const input = form.elements.name;
      const counter = form.querySelector("[data-len]");
      const fab = form.querySelector(".cr-gc__fab");
      card.querySelector("[data-back]").onclick = renderPick;
      input.oninput = () => { groupName = input.value; counter.textContent = `${input.value.length}/120`; };
      form.onsubmit = async (event) => {
        event.preventDefault();
        const name = input.value.trim();
        if (!name) { showError("Nama grup wajib diisi."); input.focus(); return; }
        fab.disabled = true;
        try {
          const room = await api("/api/chat/rooms/group", { method: "POST", body: { name, memberIds: [...selected.keys()] } });
          dialog.close(); navigate(`/chat/${room.id}`);
        } catch (error) {
          fab.disabled = false;
          card.querySelector("#new-chat-error").innerHTML = alertBox(error.message);
        }
      };
      input.focus();
    }

    renderPick();
  }

  async function showCreateDialog(mode) {
    dialog.classList.toggle("cr-dialog--group", mode === "group");
    dialog.addEventListener("close", () => dialog.classList.remove("cr-dialog--group"), { once: true });
    dialog.innerHTML = `<div class="gk-card p-4"><div class="d-flex justify-content-between align-items-start"><div><h2 class="h5 fw-bold">${mode === "direct" ? "Mulai chat pribadi" : "Buat grup chat"}</h2><p class="small text-muted">${mode === "direct" ? "Pilih partner untuk ruang pribadi E2EE." : "Anggota grup hanya dapat membaca pesan setelah menerima kunci ruang."}</p></div><button type="button" class="btn-close" data-close aria-label="Tutup"></button></div><div id="new-chat-error"></div><div class="text-muted small">Memuat rekomendasi…</div></div>`;
    dialog.showModal();
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    try {
      candidates = await api("/api/matching/candidates", { query: { limit: 10 }, cache: false });
      const people = candidates.filter((candidate) => candidate.userId !== currentUser().id);
      if (mode === "group") { renderGroupFlow(people); return; }
      const form = `
        <label class="form-label">Cari partner<input class="form-control mb-2" name="search" type="search" placeholder="Nama atau kampus"></label>
        <div class="cr-candidate-list">${people.map((candidate) => `<button type="button" class="cr-candidate" data-user="${esc(candidate.userId)}"><strong>${esc(candidate.fullName)}</strong><small>${esc([candidate.campus, candidate.studyProgram].filter(Boolean).join(" · ") || "Mahasiswa GAKBISA")}</small></button>`).join("") || "<p class='text-muted'>Belum ada rekomendasi partner.</p>"}</div>`;
      dialog.querySelector(".gk-card").innerHTML = `<div class="d-flex justify-content-between align-items-start"><div><h2 class="h5 fw-bold">Mulai chat pribadi</h2><p class="small text-muted">Pilih partner untuk ruang pribadi E2EE.</p></div><button type="button" class="btn-close" data-close aria-label="Tutup"></button></div><div id="new-chat-error"></div>${form}<div class="text-end mt-3"><button type="button" class="btn btn-outline-secondary" data-close>Batal</button></div>`;
      dialog.querySelectorAll("[data-close]").forEach((button) => button.onclick = () => dialog.close());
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
    } catch (error) { dialog.querySelector("#new-chat-error").innerHTML = alertBox(error.message); }
  }
}
