import { api } from "../api.js";
import { currentUser } from "../auth.js";
import { currentQuery } from "../router.js";
import {
  createIdentity,
  decryptAttachment,
  decryptText,
  encryptAttachment,
  encryptText,
  fingerprintPublicKey,
  randomRoomKey,
  restoreIdentity,
  unwrapRoomKey,
  wrapRoomKey,
} from "../chat-crypto.js";
import { alertBox, esc, fmtDate, toast } from "../ui.js";

const IDENTITY_DB = "gakbisa-chat-e2ee";
const IDENTITY_STORE = "identities";
const MAX_INLINE_ATTACHMENT_BYTES = 1_000_000;
let stopActiveChat = null;

function openIdentityDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDENTITY_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IDENTITY_STORE)) {
        request.result.createObjectStore(IDENTITY_STORE, { keyPath: "userId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Penyimpanan kunci chat sedang diblokir tab lain."));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionComplete(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Penyimpanan kunci chat dibatalkan."));
  });
}

async function loadLocalIdentity(userId) {
  const db = await openIdentityDb();
  try {
    const tx = db.transaction(IDENTITY_STORE, "readonly");
    const result = await requestResult(tx.objectStore(IDENTITY_STORE).get(userId));
    await transactionComplete(tx);
    return result || null;
  } finally {
    db.close();
  }
}

async function saveLocalIdentity(identity) {
  const db = await openIdentityDb();
  try {
    const tx = db.transaction(IDENTITY_STORE, "readwrite");
    tx.objectStore(IDENTITY_STORE).put(identity);
    await transactionComplete(tx);
  } finally {
    db.close();
  }
}

async function getServerKey() {
  try {
    return await api("/api/chat/keys/me");
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

function identityPanel(view, { title, description, serverKey, onSubmit }) {
  const restore = Boolean(serverKey);
  view.innerHTML = `
    <section class="gk-card p-4 mx-auto" style="max-width:560px">
      <h1 class="h4 fw-bold">${esc(title)}</h1>
      <p class="text-muted">${esc(description)}</p>
      ${restore
        ? `<form id="chat-key-form">
             <label class="form-label fw-bold" for="chat-passphrase">Kata sandi cadangan</label>
             <input id="chat-passphrase" name="passphrase" type="password" class="form-control mb-3"
                    autocomplete="current-password" required>
             <button class="gk-btn gk-btn--primary" type="submit">Pulihkan kunci</button>
           </form>`
        : `<form id="chat-key-form">
             <label class="form-label fw-bold" for="chat-passphrase">Buat frasa pemulihan</label>
             <input id="chat-passphrase" name="passphrase" type="password" class="form-control mb-2"
                    minlength="12" autocomplete="new-password" required>
             <label class="form-label fw-bold" for="chat-passphrase-confirm">Ulangi frasa pemulihan</label>
             <input id="chat-passphrase-confirm" name="confirmation" type="password" class="form-control mb-3"
                    minlength="12" autocomplete="new-password" required>
             <button class="gk-btn gk-btn--primary" type="submit">Buat kunci chat</button>
           </form>`}
      <div id="chat-key-error" class="mt-3" aria-live="polite"></div>
    </section>`;

  view.querySelector("#chat-key-form").onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector("button[type=submit]");
    const fields = new FormData(form);
    const passphrase = String(fields.get("passphrase") || "");
    const error = view.querySelector("#chat-key-error");
    error.replaceChildren();
    if (!restore && passphrase !== fields.get("confirmation")) {
      error.innerHTML = alertBox("Frasa pemulihan tidak sama.");
      return;
    }
    if (passphrase.length < 12) {
      error.innerHTML = alertBox("Gunakan frasa pemulihan minimal 12 karakter.");
      return;
    }
    submit.disabled = true;
    submit.textContent = restore ? "Memulihkan..." : "Membuat kunci...";
    try {
      await onSubmit(passphrase);
      form.reset();
    } catch (e) {
      error.innerHTML = alertBox(e.message || "Kunci chat gagal diproses.");
      submit.disabled = false;
      submit.textContent = restore ? "Pulihkan kunci" : "Buat kunci chat";
    }
  };
}

async function initializeIdentity(view, userId, serverKey) {
  const local = await loadLocalIdentity(userId);
  if (local) {
    if (serverKey && serverKey.publicKey !== local.publicKey) {
      throw new Error("Kunci aktif berbeda dari kunci di perangkat ini. Jangan membuat kunci baru sebelum kunci lama dipulihkan.");
    }
    const key = serverKey || await api("/api/chat/keys", {
      method: "POST",
      body: {
        publicKey: local.publicKey,
        algorithm: "ECDH-P256",
        encryptedPrivateKey: local.encryptedPrivateKey,
        backupSalt: local.backupSalt,
        backupIv: local.backupIv,
      },
    });
    return { ...local, keyId: key.id, key };
  }

  if (serverKey) {
    if (!serverKey.encryptedPrivateKey || !serverKey.backupSalt || !serverKey.backupIv) {
      view.innerHTML = `<section class="gk-card p-4 mx-auto" style="max-width:560px">
        <h1 class="h4 fw-bold">Kunci chat tidak tersedia di perangkat ini</h1>
        <p class="text-muted">Server tidak memiliki cadangan terenkripsi untuk kunci privat ini. Kunci baru tidak dibuat otomatis agar akses ke riwayat lama tidak hilang.</p>
      </section>`;
      return null;
    }
    identityPanel(view, {
      title: "Pulihkan kunci chat",
      description: "Masukkan frasa pemulihan yang dibuat saat kunci chat didaftarkan. Frasa ini tidak dikirim ke server.",
      serverKey,
      onSubmit: async (passphrase) => {
        const restored = await restoreIdentity(
          serverKey.publicKey,
          serverKey.encryptedPrivateKey,
          serverKey.backupSalt,
          serverKey.backupIv,
          passphrase,
        );
        const identity = {
          userId,
          publicKey: serverKey.publicKey,
          privateKey: restored.privateKey,
          encryptedPrivateKey: serverKey.encryptedPrivateKey,
          backupSalt: serverKey.backupSalt,
          backupIv: serverKey.backupIv,
        };
        await saveLocalIdentity(identity);
        await page(view);
      },
    });
    return null;
  }

  identityPanel(view, {
    title: "Siapkan chat terenkripsi",
    description: "Kunci privat disimpan di browser ini dan cadangannya dienkripsi dengan frasa pemulihan sebelum dikirim. Jika frasa hilang dan data browser terhapus, riwayat chat tidak dapat dipulihkan.",
    serverKey: null,
    onSubmit: async (passphrase) => {
      const identity = await createIdentity(passphrase);
      const key = await api("/api/chat/keys", {
        method: "POST",
        body: {
          publicKey: identity.publicKey,
          algorithm: "ECDH-P256",
          encryptedPrivateKey: identity.encryptedPrivateKey,
          backupSalt: identity.backupSalt,
          backupIv: identity.backupIv,
        },
      });
      await saveLocalIdentity({ userId, ...identity, keyId: key.id });
      await page(view);
    },
  });
  return null;
}

async function makeRoomKeyEnvelopes(userIds, roomKey) {
  const keys = await Promise.all(userIds.map(async (userId) => {
    try {
      return await api(`/api/chat/keys/users/${userId}`);
    } catch (e) {
      if (e.status === 404) {
        throw new Error("Salah satu partner belum mengaktifkan chat terenkripsi. Minta dia membuka menu Chat lebih dulu.");
      }
      throw e;
    }
  }));
  return Promise.all(keys.map((key) => wrapRoomKey(key.publicKey, key.userId, key.id, roomKey)));
}

async function roomDetails(summaries, fresh = false) {
  return Promise.all(summaries.map(async (summary) => ({
    summary,
    room: await api(`/api/chat/rooms/${summary.id}`, { cache: !fresh }),
  })));
}

function roomTitle({ summary, room }, userId) {
  if (room.type === "GROUP") return room.name || "Grup tanpa nama";
  return room.members.find((member) => member.userId !== userId)?.fullName || "Chat pribadi";
}

export default async function page(view) {
  stopActiveChat?.();
  let disposed = false;
  let pollTimer = null;
  let polling = false;
  let sending = false;
  const attachmentUrls = [];
  const cleanup = () => {
    disposed = true;
    clearInterval(pollTimer);
    attachmentUrls.forEach((url) => URL.revokeObjectURL(url));
    attachmentUrls.length = 0;
    window.removeEventListener("hashchange", onHashChange);
    if (stopActiveChat === cleanup) stopActiveChat = null;
  };
  const onHashChange = () => {
    if (location.hash.split("?")[0] !== "#/chat") cleanup();
  };
  stopActiveChat = cleanup;
  window.addEventListener("hashchange", onHashChange);
  view.innerHTML = '<div class="gk-card p-4">Menyiapkan chat terenkripsi...</div>';
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB) {
    view.innerHTML = alertBox("Chat terenkripsi memerlukan browser modern dengan Web Crypto dan IndexedDB, serta harus dibuka lewat HTTPS atau localhost.");
    return;
  }

  try {
    const userId = currentUser().id;
    const serverKey = await getServerKey();
    const identity = await initializeIdentity(view, userId, serverKey);
    if (!identity) return;

    view.innerHTML = `
      <div class="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-3">
        <div><h1 class="h4 fw-bold mb-1"><i class="bi bi-shield-lock me-2"></i>Chat terenkripsi</h1>
          <p class="small text-muted mb-0">Pesan dienkripsi di browser; server hanya menyimpan ciphertext.</p></div>
        <div class="d-flex gap-2">
          <button id="chat-new-group" class="gk-btn gk-btn--secondary gk-btn--sm">Buat grup</button>
          <button id="chat-refresh" class="gk-btn gk-btn--secondary gk-btn--sm">Muat ulang</button>
        </div>
      </div>
      <div id="chat-notice" aria-live="polite"></div>
      <div class="row g-3">
        <aside class="col-12 col-md-4">
          <div class="gk-card p-2">
            <h2 class="h6 fw-bold px-2 pt-2">Percakapan</h2>
            <div id="chat-rooms"><p class="small text-muted px-2">Memuat...</p></div>
          </div>
        </aside>
        <section class="col-12 col-md-8">
          <div id="chat-thread" class="gk-card p-3">
            <p class="text-muted mb-0">Pilih percakapan atau mulai chat dari halaman Cari partner.</p>
          </div>
        </section>
      </div>
      <dialog id="chat-group-dialog" class="gk-dialog"></dialog>`;

    const roomList = view.querySelector("#chat-rooms");
    const thread = view.querySelector("#chat-thread");
    const notice = view.querySelector("#chat-notice");
    let rooms = [];
    let selectedId = null;

    async function reloadRooms(fresh = false) {
      const summaries = await api("/api/chat/rooms", { cache: !fresh });
      rooms = await roomDetails(summaries, fresh);
      roomList.innerHTML = rooms.length ? rooms.map((item) => `
        <button type="button" class="w-100 text-start border-0 rounded p-2 mb-1 ${item.summary.id === selectedId ? "bg-primary-subtle" : "bg-transparent"}"
                data-room="${esc(item.summary.id)}">
          <span class="d-block fw-bold">${esc(roomTitle(item, userId))}</span>
          <span class="small text-muted">${item.summary.unreadCount ? `${item.summary.unreadCount} belum dibaca` : "Terenkripsi"}</span>
        </button>`).join("") : '<p class="small text-muted px-2">Belum ada percakapan. Mulai dari Cari partner.</p>';
    }

    async function openRoom(roomId, { fresh = false, markRead = true } = {}) {
      selectedId = roomId;
      const previousDraft = thread.querySelector("#chat-send-form textarea")?.value || "";
      const previousBox = thread.querySelector("#chat-messages");
      const previousTop = previousBox?.scrollTop ?? 0;
      const distanceFromBottom = previousBox
        ? previousBox.scrollHeight - previousBox.scrollTop - previousBox.clientHeight
        : 0;
      if (fresh) await reloadRooms(true);
      const room = await api(`/api/chat/rooms/${roomId}`, { cache: !fresh });
      const keys = new Map();
      for (const envelope of room.myKeys) {
        try {
          keys.set(envelope.keyVersion, await unwrapRoomKey(identity.privateKey, envelope));
        } catch {
          // A key from a different device or a prior identity cannot decrypt this version.
        }
      }
      const messages = await api(`/api/chat/rooms/${roomId}/messages`, { query: { limit: 50 }, cache: !fresh });
      attachmentUrls.forEach((url) => URL.revokeObjectURL(url));
      attachmentUrls.length = 0;
      const members = new Map(room.members.map((member) => [member.userId, member.fullName]));
      const fingerprints = await Promise.all(room.members.map(async (member) => ({
        name: member.fullName,
        fingerprint: member.activeKey?.publicKey
          ? await fingerprintPublicKey(member.activeKey.publicKey)
          : "belum tersedia",
      })));
      const rendered = await Promise.all([...messages].reverse().map(async (message) => {
        let text = "Kunci untuk membuka pesan ini tidak tersedia di perangkat ini.";
        let content = "";
        if (message.deletedAt) text = "Pesan dihapus.";
        else if (keys.has(message.keyVersion)) {
          try {
            if (message.messageType === "TEXT") {
              text = await decryptText(keys.get(message.keyVersion), message.ciphertext, message.iv);
              content = esc(text);
            } else {
              const attachment = await decryptAttachment(keys.get(message.keyVersion), message.ciphertext, message.iv);
              const isImage = message.messageType === "IMAGE"
                && ["image/jpeg", "image/png", "image/webp"].includes(attachment.type);
              const blob = new Blob([attachment.content], {
                type: isImage ? attachment.type : "application/octet-stream",
              });
              const url = URL.createObjectURL(blob);
              attachmentUrls.push(url);
              content = `${isImage ? `<img src="${url}" alt="${esc(attachment.name)}" class="img-fluid rounded mb-2" style="max-height:240px">` : ""}
                <a href="${url}" download="${esc(attachment.name)}">${esc(attachment.name)}</a>
                ${attachment.caption ? `<div class="mt-1">${esc(attachment.caption)}</div>` : ""}`;
            }
          } catch {
            text = "Lampiran atau pesan tidak dapat diverifikasi atau dibuka.";
          }
        }
        return `<article class="border-bottom py-2">
          <div class="d-flex justify-content-between gap-2 small text-muted">
            <span>${esc(members.get(message.senderId) || "Anggota")}${message.senderId === userId ? " (kamu)" : ""}</span>
            <span>${fmtDate(message.createdAt)}${message.editedAt ? " · diedit" : ""}</span>
          </div>
          <div class="mt-1" style="white-space:pre-wrap;overflow-wrap:anywhere">${content || esc(text)}</div>
        </article>`;
      }));
      const self = room.members.find((member) => member.userId === userId);
      const canManage = room.type === "GROUP" && ["OWNER", "ADMIN"].includes(self?.role);
      const memberRows = canManage ? room.members.map((member) => {
        const canRemove = member.userId !== userId && member.role !== "OWNER"
          && (self.role === "OWNER" || member.role !== "ADMIN");
        return `<div class="d-flex align-items-center justify-content-between py-1">
          <span>${esc(member.fullName)} <span class="text-muted">(${esc(member.role)})</span></span>
          ${canRemove ? `<button type="button" class="gk-btn gk-btn--danger gk-btn--sm ms-2"
                                data-chat-remove="${esc(member.userId)}">Keluarkan</button>` : ""}
        </div>`;
      }).join("") : "";
      thread.innerHTML = `
        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
          <div><h2 class="h5 fw-bold mb-1">${esc(roomTitle({ summary: rooms.find((item) => item.summary.id === roomId)?.summary || {}, room }, userId))}</h2>
            <div class="small text-muted">${room.members.map((member) => esc(member.fullName)).join(", ")}</div></div>
          <span class="gk-badge">E2EE</span>
        </div>
        <details class="small mb-3">
          <summary>Sidik jari kunci anggota</summary>
          <p class="text-muted mt-2 mb-1">Bandingkan lewat kanal lain sebelum mengirim informasi sensitif. Server dapat mengganti kunci publik.</p>
          ${fingerprints.map((item) => `<div><b>${esc(item.name)}:</b> <code>${esc(item.fingerprint)}</code></div>`).join("")}
        </details>
        ${room.type === "GROUP" ? `
          <div class="d-flex flex-wrap gap-2 mb-3">
            ${canManage ? '<button type="button" class="gk-btn gk-btn--secondary gk-btn--sm" data-chat-action="add">Tambah anggota</button>' : ""}
            <button type="button" class="gk-btn gk-btn--secondary gk-btn--sm" data-chat-action="rotate">Rotasi kunci</button>
            <button type="button" class="gk-btn gk-btn--danger gk-btn--sm" data-chat-action="leave">Keluar grup</button>
          </div>
          ${memberRows ? `<details class="small mb-3"><summary>Kelola anggota</summary><div class="mt-2">${memberRows}</div></details>` : ""}
        ` : `<div class="mb-3"><button type="button" class="gk-btn gk-btn--secondary gk-btn--sm"
              data-chat-action="rotate">Rotasi kunci</button></div>`}
        <div id="chat-messages" class="border rounded p-2 mb-3" style="max-height:52vh;overflow-y:auto">
          ${rendered.length ? rendered.join("") : '<p class="small text-muted mb-0">Belum ada pesan.</p>'}
        </div>
        <form id="chat-send-form" class="d-flex gap-2 align-items-end">
          <textarea name="message" class="form-control" rows="2" maxlength="10000"
                    placeholder="Tulis pesan terenkripsi...">${esc(previousDraft)}</textarea>
          <label class="gk-btn gk-btn--secondary mb-0" title="Pilih lampiran (maksimal 1 MB)">
            <i class="bi bi-paperclip" aria-hidden="true"></i>
            <input name="attachment" type="file" class="visually-hidden" aria-label="Pilih lampiran">
          </label>
          <button class="gk-btn gk-btn--primary" type="submit">Kirim</button>
        </form>`;
      const messageBox = thread.querySelector("#chat-messages");
      if (messageBox) {
        messageBox.scrollTop = distanceFromBottom < 40 ? messageBox.scrollHeight : previousTop;
      }
      if (markRead) {
        await api(`/api/chat/rooms/${roomId}/read`, { method: "POST" });
        await reloadRooms();
      }
    }

    async function startDirect(targetUserId) {
      if (targetUserId === userId) throw new Error("Kamu tidak dapat memulai chat dengan akun sendiri.");
      const existing = rooms.find(({ room }) => room.type === "PRIVATE"
        && room.members.some((member) => member.userId === targetUserId));
      if (existing) return openRoom(existing.summary.id);
      const roomKey = randomRoomKey();
      const envelopes = await makeRoomKeyEnvelopes([userId, targetUserId], roomKey);
      const room = await api("/api/chat/rooms/direct", {
        method: "POST",
        body: { userId: targetUserId, keys: envelopes },
      });
      await reloadRooms();
      await openRoom(room.id);
    }

    async function rotateRoomKey(roomId, memberIds) {
      const roomKey = randomRoomKey();
      const keys = await makeRoomKeyEnvelopes(memberIds, roomKey);
      await api(`/api/chat/rooms/${roomId}/keys`, { method: "PUT", body: { keys } });
      toast("Kunci ruang dirotasi");
      await openRoom(roomId);
    }

    async function addGroupMember(room) {
      const dialog = view.querySelector("#chat-group-dialog");
      const candidates = await api("/api/matching/candidates", { query: { limit: 50 } });
      const existing = new Set(room.members.map((member) => member.userId));
      const eligible = candidates.filter((candidate) => !existing.has(candidate.userId));
      if (!eligible.length) {
        notice.innerHTML = alertBox("Tidak ada kandidat baru yang dapat ditambahkan.");
        return;
      }
      dialog.innerHTML = `
        <form id="chat-add-member-form" class="gk-card p-4">
          <div class="d-flex justify-content-between align-items-center mb-3">
            <h2 class="h5 fw-bold m-0">Tambah anggota</h2>
            <button type="button" class="gk-icon-btn" data-close aria-label="Tutup">×</button>
          </div>
          <label class="form-label" for="chat-new-member">Anggota baru</label>
          <select id="chat-new-member" name="userId" class="form-select mb-3" required>
            <option value="">Pilih partner</option>
            ${eligible.map((candidate) => `<option value="${esc(candidate.userId)}">${esc(candidate.fullName)}</option>`).join("")}
          </select>
          <p class="small text-muted">Kunci grup akan dirotasi; anggota baru hanya dapat membuka pesan setelah masuk.</p>
          <div id="chat-group-error" aria-live="polite"></div>
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="gk-btn gk-btn--secondary" data-close>Batal</button>
            <button class="gk-btn gk-btn--primary" type="submit">Tambah dan rotasi</button>
          </div>
        </form>`;
      dialog.querySelectorAll("[data-close]").forEach((button) => { button.onclick = () => dialog.close(); });
      dialog.querySelector("#chat-add-member-form").onsubmit = async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const targetId = new FormData(form).get("userId").toString();
        const submit = form.querySelector("button[type=submit]");
        const error = dialog.querySelector("#chat-group-error");
        submit.disabled = true;
        try {
          const memberIds = [...room.members.map((member) => member.userId), targetId];
          const keys = await makeRoomKeyEnvelopes(memberIds, randomRoomKey());
          await api(`/api/chat/rooms/${room.id}/members`, {
            method: "POST",
            query: { userId: targetId },
            body: { keys },
          });
          dialog.close();
          toast("Anggota ditambahkan dan kunci dirotasi");
          await openRoom(room.id);
        } catch (e) {
          error.innerHTML = alertBox(e.message || "Anggota gagal ditambahkan.");
          submit.disabled = false;
        }
      };
      dialog.showModal();
    }

    async function removeGroupMember(room, targetId) {
      const target = room.members.find((member) => member.userId === targetId);
      if (!target || !window.confirm(`Keluarkan ${target.fullName} dan rotasi kunci grup?`)) return;
      const memberIds = room.members.filter((member) => member.userId !== targetId).map((member) => member.userId);
      const keys = await makeRoomKeyEnvelopes(memberIds, randomRoomKey());
      await api(`/api/chat/rooms/${room.id}/members/${targetId}/remove`, {
        method: "POST",
        body: { keys },
      });
      toast("Anggota dikeluarkan dan kunci dirotasi");
      await openRoom(room.id);
    }

    async function leaveGroup(room) {
      if (!window.confirm(`Keluar dari grup "${room.name}"? Kunci baru akan dibuat untuk anggota yang tersisa.`)) return;
      const remainingIds = room.members.filter((member) => member.userId !== userId).map((member) => member.userId);
      if (!remainingIds.length) throw new Error("Anggota terakhir tidak dapat meninggalkan grup.");
      const keys = await makeRoomKeyEnvelopes(remainingIds, randomRoomKey());
      await api(`/api/chat/rooms/${room.id}/leave`, { method: "POST", body: { keys } });
      selectedId = null;
      toast("Kamu keluar dari grup");
      await reloadRooms(true);
      thread.innerHTML = '<p class="text-muted mb-0">Pilih percakapan untuk mulai.</p>';
    }

    async function createGroup() {
      const candidates = await api("/api/matching/candidates", { query: { limit: 50 } });
      const dialog = view.querySelector("#chat-group-dialog");
      if (!candidates.length) {
        notice.innerHTML = alertBox("Belum ada kandidat partner yang bisa ditambahkan ke grup.");
        return;
      }
      dialog.innerHTML = `
        <form id="chat-group-form" class="gk-card p-4">
          <div class="d-flex justify-content-between align-items-center mb-3">
            <h2 class="h5 fw-bold m-0">Buat grup terenkripsi</h2>
            <button type="button" class="gk-icon-btn" data-close aria-label="Tutup">×</button>
          </div>
          <label class="form-label" for="chat-group-name">Nama grup</label>
          <input id="chat-group-name" name="name" class="form-control mb-3" maxlength="120" required>
          <div class="small fw-bold mb-2">Pilih anggota</div>
          <div class="border rounded p-2 mb-3" style="max-height:40vh;overflow:auto">
            ${candidates.map((candidate) => `
              <label class="d-flex align-items-center gap-2 py-1">
                <input type="checkbox" name="members" value="${esc(candidate.userId)}">
                <span>${esc(candidate.fullName)} <span class="text-muted small">${esc(candidate.campus || "")}</span></span>
              </label>`).join("")}
          </div>
          <div id="chat-group-error" aria-live="polite"></div>
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="gk-btn gk-btn--secondary" data-close>Batal</button>
            <button class="gk-btn gk-btn--primary" type="submit">Buat grup</button>
          </div>
        </form>`;
      dialog.querySelectorAll("[data-close]").forEach((button) => {
        button.onclick = () => dialog.close();
      });
      dialog.querySelector("#chat-group-form").onsubmit = async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const memberIds = data.getAll("members").map(String);
        const error = dialog.querySelector("#chat-group-error");
        if (!memberIds.length) {
          error.innerHTML = alertBox("Pilih setidaknya satu anggota.");
          return;
        }
        const submit = form.querySelector("button[type=submit]");
        submit.disabled = true;
        submit.textContent = "Membuat grup...";
        try {
          const roomKey = randomRoomKey();
          const keys = await makeRoomKeyEnvelopes([userId, ...memberIds], roomKey);
          const room = await api("/api/chat/rooms/group", {
            method: "POST",
            body: { name: data.get("name"), memberIds, keys },
          });
          dialog.close();
          await reloadRooms();
          await openRoom(room.id);
        } catch (e) {
          error.innerHTML = alertBox(e.message || "Grup gagal dibuat.");
          submit.disabled = false;
          submit.textContent = "Buat grup";
        }
      };
      dialog.showModal();
    }

    view.querySelector("#chat-refresh").onclick = async () => {
      try {
        await reloadRooms();
        if (selectedId) await openRoom(selectedId);
      } catch (e) {
        notice.innerHTML = alertBox(e.message);
      }
    };
    view.querySelector("#chat-new-group").onclick = () => createGroup().catch((e) => {
      notice.innerHTML = alertBox(e.message);
    });
    view.onclick = async (event) => {
      const button = event.target.closest("button[data-room]");
      const action = event.target.closest("button[data-chat-action]");
      const removeButton = event.target.closest("button[data-chat-remove]");
      try {
        if (button) await openRoom(button.dataset.room);
        else if (removeButton && selectedId) {
          const room = await api(`/api/chat/rooms/${selectedId}`, { cache: false });
          await removeGroupMember(room, removeButton.dataset.chatRemove);
        } else if (action && selectedId) {
          const room = await api(`/api/chat/rooms/${selectedId}`, { cache: false });
          if (action.dataset.chatAction === "rotate") {
            await rotateRoomKey(room.id, room.members.map((member) => member.userId));
          } else if (action.dataset.chatAction === "add") {
            await addGroupMember(room);
          } else if (action.dataset.chatAction === "leave") {
            await leaveGroup(room);
          }
        }
      } catch (e) {
        notice.innerHTML = alertBox(e.message || "Tindakan chat gagal.");
      }
    };
    view.onsubmit = async (event) => {
      if (event.target.id !== "chat-send-form") return;
      event.preventDefault();
      if (sending) return;
      const form = event.target;
      const input = form.elements.message;
      const attachmentInput = form.elements.attachment;
      const file = attachmentInput.files[0];
      const text = input.value.trim();
      if ((!text && !file) || !selectedId) return;
      if (file && file.size > MAX_INLINE_ATTACHMENT_BYTES) {
        notice.innerHTML = alertBox("Lampiran inline maksimal 1 MB. Gunakan berkas yang lebih kecil.");
        return;
      }
      const send = form.querySelector("button[type=submit]");
      send.disabled = true;
      sending = true;
      try {
        const room = await api(`/api/chat/rooms/${selectedId}`);
        const keyInfo = room.myKeys.find((item) => item.keyVersion === room.currentKeyVersion);
        if (!keyInfo) throw new Error("Kunci terbaru belum tersedia. Minta anggota mengirim rotasi kunci.");
        const roomKey = await unwrapRoomKey(identity.privateKey, keyInfo);
        const encrypted = file
          ? await encryptAttachment(roomKey, file, text)
          : await encryptText(roomKey, text);
        await api(`/api/chat/rooms/${selectedId}/messages`, {
          method: "POST",
          body: {
            keyVersion: room.currentKeyVersion,
            messageType: file ? (file.type.startsWith("image/") ? "IMAGE" : "FILE") : "TEXT",
            ciphertext: encrypted.ciphertext,
            iv: encrypted.iv,
            attachmentPath: null,
            replyToId: null,
          },
        });
        input.value = "";
        attachmentInput.value = "";
        toast(file ? "Lampiran terenkripsi terkirim" : "Pesan terenkripsi terkirim");
        await openRoom(selectedId);
      } catch (e) {
        notice.innerHTML = alertBox(e.message || "Pesan atau lampiran gagal dienkripsi atau dikirim.");
      } finally {
        sending = false;
        send.disabled = false;
      }
    };

    await reloadRooms(true);
    const targetUserId = currentQuery().get("userId");
    if (targetUserId) {
      await startDirect(targetUserId);
    } else if (rooms.length) {
      await openRoom(rooms[0].summary.id);
    }
    pollTimer = setInterval(async () => {
      if (disposed || polling || sending || location.hash.split("?")[0] !== "#/chat") return;
      if (thread.querySelector("#chat-send-form")?.contains(document.activeElement)
          || thread.querySelector("#chat-send-form input[type=file]")?.files.length) return;
      polling = true;
      try {
        await reloadRooms(true);
        if (selectedId) await openRoom(selectedId, { fresh: true, markRead: false });
      } catch {
        // Keep the current chat visible; the explicit refresh action reports errors.
      } finally {
        polling = false;
      }
    }, 5000);
  } catch (e) {
    if (!disposed) view.innerHTML = alertBox(e.message || "Chat gagal dimuat.");
  }
}
