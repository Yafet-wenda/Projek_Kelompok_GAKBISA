import { api, setToken } from "./api.js";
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
} from "./chat-crypto.js";
import { alertBox, esc, fmtDate, toast } from "./ui.js";

const IDENTITY_DB = "gakbisa-chat-e2ee";
const IDENTITY_STORE = "identities";
const MAX_INLINE_ATTACHMENT_BYTES = 1_000_000;

const view = document.getElementById("chat-app");
const userId = view?.dataset.userId || "";
const startUserId = view?.dataset.startUser || "";
setToken(view?.dataset.token);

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

async function loadLocalIdentity(ownerId) {
  const db = await openIdentityDb();
  try {
    const tx = db.transaction(IDENTITY_STORE, "readonly");
    const result = await requestResult(tx.objectStore(IDENTITY_STORE).get(ownerId));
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

function identityPanel({ title, description, serverKey, onSubmit }) {
  const restore = Boolean(serverKey);
  view.innerHTML = `
    <section class="panel chat-auth">
      <div class="panel-body">
        <h2 class="chat-auth__title">${esc(title)}</h2>
        <p class="muted">${esc(description)}</p>
        ${restore
          ? `<form id="chat-key-form">
               <div class="field">
                 <label for="chat-passphrase">Kata sandi cadangan</label>
                 <input id="chat-passphrase" name="passphrase" type="password" autocomplete="current-password" required>
               </div>
               <button class="btn btn--dark" type="submit">Pulihkan kunci</button>
             </form>`
          : `<form id="chat-key-form">
               <div class="field">
                 <label for="chat-passphrase">Buat frasa pemulihan</label>
                 <input id="chat-passphrase" name="passphrase" type="password" minlength="12"
                        autocomplete="new-password" required>
               </div>
               <div class="field">
                 <label for="chat-passphrase-confirm">Ulangi frasa pemulihan</label>
                 <input id="chat-passphrase-confirm" name="confirmation" type="password" minlength="12"
                        autocomplete="new-password" required>
               </div>
               <button class="btn btn--dark" type="submit">Buat kunci chat</button>
             </form>`}
        <div id="chat-key-error" class="chat-alert" aria-live="polite"></div>
      </div>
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

async function initializeIdentity(serverKey) {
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
      view.innerHTML = `<section class="panel chat-auth"><div class="panel-body">
        <h2 class="chat-auth__title">Kunci chat tidak tersedia di perangkat ini</h2>
        <p class="muted">Server tidak memiliki cadangan terenkripsi untuk kunci privat ini. Kunci baru tidak dibuat otomatis agar akses ke riwayat lama tidak hilang.</p>
      </div></section>`;
      return null;
    }
    identityPanel({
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
        await boot();
      },
    });
    return null;
  }

  identityPanel({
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
      await boot();
    },
  });
  return null;
}

async function makeRoomKeyEnvelopes(userIds, roomKey) {
  const keys = await Promise.all(userIds.map(async (memberId) => {
    try {
      return await api(`/api/chat/keys/users/${memberId}`);
    } catch (e) {
      if (e.status === 404) {
        throw new Error("Salah satu partner belum mengaktifkan chat terenkripsi. Minta dia membuka menu Chat lebih dulu.");
      }
      throw e;
    }
  }));
  return Promise.all(keys.map((key) => wrapRoomKey(key.publicKey, key.userId, key.id, roomKey)));
}

async function roomDetails(summaries) {
  return Promise.all(summaries.map(async (summary) => ({
    summary,
    room: await api(`/api/chat/rooms/${summary.id}`),
  })));
}

function roomTitle({ summary, room }, selfId) {
  if (room.type === "GROUP") return room.name || "Grup tanpa nama";
  return room.members.find((member) => member.userId !== selfId)?.fullName || "Chat pribadi";
}

async function boot() {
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
    window.removeEventListener("pagehide", cleanup);
  };
  window.addEventListener("pagehide", cleanup);

  if (!userId) {
    view.innerHTML = alertBox("Halaman chat kehilangan identitas pengguna. Muat ulang.");
    return;
  }
  view.innerHTML = '<div class="panel"><div class="panel-body muted">Menyiapkan chat terenkripsi...</div></div>';
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB) {
    view.innerHTML = alertBox("Chat terenkripsi memerlukan browser modern dengan Web Crypto dan IndexedDB, serta harus dibuka lewat HTTPS atau localhost.");
    return;
  }

  boot.cleanup?.();
  boot.cleanup = cleanup;

  try {
    const serverKey = await getServerKey();
    const identity = await initializeIdentity(serverKey);
    if (!identity) return;

    view.innerHTML = `
      <div class="chat-toolbar">
        <div>
          <h2 class="chat-toolbar__title">Pesan aman</h2>
          <p class="muted mini">Server hanya menyimpan ciphertext; kunci privat tidak pernah dikirim.</p>
        </div>
        <div class="chat-toolbar__actions">
          <button id="chat-new-group" class="btn btn--line btn--sm" type="button">Buat grup</button>
          <button id="chat-refresh" class="btn btn--line btn--sm" type="button">Muat ulang</button>
        </div>
      </div>
      <div id="chat-notice" class="chat-alert" aria-live="polite"></div>
      <div class="chat-layout">
        <aside class="panel chat-rooms-panel">
          <h3 class="chat-rooms-title">Percakapan</h3>
          <div id="chat-rooms" class="chat-rooms"><p class="muted mini">Memuat...</p></div>
        </aside>
        <section id="chat-thread" class="panel chat-thread">
          <p class="muted">Pilih percakapan atau mulai chat dari halaman Cari partner.</p>
        </section>
      </div>
      <dialog id="chat-group-dialog" class="chat-dialog"></dialog>`;

    const roomList = view.querySelector("#chat-rooms");
    const thread = view.querySelector("#chat-thread");
    const notice = view.querySelector("#chat-notice");
    let rooms = [];
    let selectedId = null;

    async function reloadRooms() {
      const summaries = await api("/api/chat/rooms");
      rooms = await roomDetails(summaries);
      roomList.innerHTML = rooms.length ? rooms.map((item) => `
        <button type="button" class="chat-room${item.summary.id === selectedId ? " is-active" : ""}"
                data-room="${esc(item.summary.id)}">
          <span class="chat-room__name">${esc(roomTitle(item, userId))}</span>
          <span class="chat-room__meta">${item.summary.unreadCount ? `${item.summary.unreadCount} belum dibaca` : "Terenkripsi"}</span>
        </button>`).join("") : '<p class="muted mini">Belum ada percakapan. Mulai dari Cari partner.</p>';
    }

    async function openRoom(roomId, { markRead = true } = {}) {
      selectedId = roomId;
      const previousDraft = thread.querySelector("#chat-send-form textarea")?.value || "";
      const previousBox = thread.querySelector("#chat-messages");
      const previousTop = previousBox?.scrollTop ?? 0;
      const distanceFromBottom = previousBox
        ? previousBox.scrollHeight - previousBox.scrollTop - previousBox.clientHeight
        : 0;
      const room = await api(`/api/chat/rooms/${roomId}`);
      const keys = new Map();
      for (const envelope of room.myKeys) {
        try {
          keys.set(envelope.keyVersion, await unwrapRoomKey(identity.privateKey, envelope));
        } catch {
          // Kunci dari perangkat lain atau identitas lama tidak bisa membuka versi ini.
        }
      }
      const messages = await api(`/api/chat/rooms/${roomId}/messages`, { query: { limit: 50 } });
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
              content = `${isImage ? `<img src="${url}" alt="${esc(attachment.name)}" class="chat-attachment-img">` : ""}
                <a href="${url}" download="${esc(attachment.name)}">${esc(attachment.name)}</a>
                ${attachment.caption ? `<div class="chat-msg__caption">${esc(attachment.caption)}</div>` : ""}`;
            }
          } catch {
            text = "Lampiran atau pesan tidak dapat diverifikasi atau dibuka.";
          }
        }
        return `<article class="chat-msg${message.senderId === userId ? " chat-msg--own" : ""}">
          <div class="chat-msg__head">
            <span>${esc(members.get(message.senderId) || "Anggota")}${message.senderId === userId ? " (kamu)" : ""}</span>
            <span>${fmtDate(message.createdAt)}${message.editedAt ? " · diedit" : ""}</span>
          </div>
          <div class="chat-msg__body">${content || esc(text)}</div>
        </article>`;
      }));
      const self = room.members.find((member) => member.userId === userId);
      const canManage = room.type === "GROUP" && ["OWNER", "ADMIN"].includes(self?.role);
      const memberRows = canManage ? room.members.map((member) => {
        const canRemove = member.userId !== userId && member.role !== "OWNER"
          && (self.role === "OWNER" || member.role !== "ADMIN");
        return `<div class="chat-member">
          <span>${esc(member.fullName)} <span class="muted mini">(${esc(member.role)})</span></span>
          ${canRemove ? `<button type="button" class="btn btn--danger btn--sm"
                                data-chat-remove="${esc(member.userId)}">Keluarkan</button>` : ""}
        </div>`;
      }).join("") : "";
      thread.innerHTML = `
        <div class="chat-thread__head">
          <div>
            <h2 class="chat-thread__title">${esc(roomTitle({ summary: rooms.find((item) => item.summary.id === roomId)?.summary || {}, room }, userId))}</h2>
            <div class="muted mini">${room.members.map((member) => esc(member.fullName)).join(", ")}</div>
          </div>
          <span class="tag tag--neutral">E2EE</span>
        </div>
        <details class="chat-details">
          <summary>Sidik jari kunci anggota</summary>
          <p class="muted mini">Bandingkan lewat kanal lain sebelum mengirim informasi sensitif. Server dapat mengganti kunci publik.</p>
          ${fingerprints.map((item) => `<div class="mini"><b>${esc(item.name)}:</b> <code>${esc(item.fingerprint)}</code></div>`).join("")}
        </details>
        ${room.type === "GROUP" ? `
          <div class="chat-actions">
            ${canManage ? '<button type="button" class="btn btn--line btn--sm" data-chat-action="add">Tambah anggota</button>' : ""}
            <button type="button" class="btn btn--line btn--sm" data-chat-action="rotate">Rotasi kunci</button>
            <button type="button" class="btn btn--danger btn--sm" data-chat-action="leave">Keluar grup</button>
          </div>
          ${memberRows ? `<details class="chat-details"><summary>Kelola anggota</summary><div>${memberRows}</div></details>` : ""}
        ` : `<div class="chat-actions"><button type="button" class="btn btn--line btn--sm"
              data-chat-action="rotate">Rotasi kunci</button></div>`}
        <div id="chat-messages" class="chat-messages">
          ${rendered.length ? rendered.join("") : '<p class="muted mini">Belum ada pesan.</p>'}
        </div>
        <form id="chat-send-form" class="chat-composer">
          <textarea name="message" class="chat-textarea" rows="2" maxlength="10000"
                    placeholder="Tulis pesan terenkripsi...">${esc(previousDraft)}</textarea>
          <div class="chat-composer__actions">
            <label class="btn btn--line btn--sm chat-attach" title="Pilih lampiran (maksimal 1 MB)">
              Lampiran
              <input name="attachment" type="file" class="visually-hidden" aria-label="Pilih lampiran">
            </label>
            <button class="btn btn--dark btn--sm" type="submit">Kirim</button>
          </div>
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
        <form id="chat-add-member-form" class="chat-dialog__form">
          <div class="chat-dialog__head">
            <h2 class="chat-dialog__title">Tambah anggota</h2>
            <button type="button" class="icon-btn" data-close aria-label="Tutup">×</button>
          </div>
          <div class="field">
            <label for="chat-new-member">Anggota baru</label>
            <select id="chat-new-member" name="userId" required>
              <option value="">Pilih partner</option>
              ${eligible.map((candidate) => `<option value="${esc(candidate.userId)}">${esc(candidate.fullName)}</option>`).join("")}
            </select>
          </div>
          <p class="muted mini">Kunci grup akan dirotasi; anggota baru hanya dapat membuka pesan setelah masuk.</p>
          <div id="chat-group-error" class="chat-alert" aria-live="polite"></div>
          <div class="chat-dialog__actions">
            <button type="button" class="btn btn--line btn--sm" data-close>Batal</button>
            <button class="btn btn--dark btn--sm" type="submit">Tambah dan rotasi</button>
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
      await reloadRooms();
      thread.innerHTML = '<p class="muted">Pilih percakapan untuk mulai.</p>';
    }

    async function createGroup() {
      const candidates = await api("/api/matching/candidates", { query: { limit: 50 } });
      const dialog = view.querySelector("#chat-group-dialog");
      if (!candidates.length) {
        notice.innerHTML = alertBox("Belum ada kandidat partner yang bisa ditambahkan ke grup.");
        return;
      }
      dialog.innerHTML = `
        <form id="chat-group-form" class="chat-dialog__form">
          <div class="chat-dialog__head">
            <h2 class="chat-dialog__title">Buat grup terenkripsi</h2>
            <button type="button" class="icon-btn" data-close aria-label="Tutup">×</button>
          </div>
          <div class="field">
            <label for="chat-group-name">Nama grup</label>
            <input id="chat-group-name" name="name" maxlength="120" required>
          </div>
          <div class="mini fw-bold chat-group-members-label">Pilih anggota</div>
          <div class="chat-group-members">
            ${candidates.map((candidate) => `
              <label class="chat-group-member">
                <input type="checkbox" name="members" value="${esc(candidate.userId)}">
                <span>${esc(candidate.fullName)} <span class="muted mini">${esc(candidate.campus || "")}</span></span>
              </label>`).join("")}
          </div>
          <div id="chat-group-error" class="chat-alert" aria-live="polite"></div>
          <div class="chat-dialog__actions">
            <button type="button" class="btn btn--line btn--sm" data-close>Batal</button>
            <button class="btn btn--dark btn--sm" type="submit">Buat grup</button>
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
          const room = await api(`/api/chat/rooms/${selectedId}`);
          await removeGroupMember(room, removeButton.dataset.chatRemove);
        } else if (action && selectedId) {
          const room = await api(`/api/chat/rooms/${selectedId}`);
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

    await reloadRooms();
    if (startUserId && startUserId !== userId) {
      await startDirect(startUserId);
    } else if (rooms.length) {
      await openRoom(rooms[0].summary.id);
    }
    pollTimer = setInterval(async () => {
      if (disposed || polling || sending) return;
      if (thread.querySelector("#chat-send-form")?.contains(document.activeElement)
          || thread.querySelector("#chat-send-form input[type=file]")?.files.length) return;
      polling = true;
      try {
        await reloadRooms();
        if (selectedId) await openRoom(selectedId, { markRead: false });
      } catch {
        // Pesan tetap tampil; aksi "Muat ulang" melaporkan galat secara eksplisit.
      } finally {
        polling = false;
      }
    }, 5000);
  } catch (e) {
    if (!disposed) view.innerHTML = alertBox(e.message || "Chat gagal dimuat.");
  }
}

boot();