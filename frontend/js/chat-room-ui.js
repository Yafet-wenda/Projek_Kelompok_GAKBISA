import { api, apiBlob } from "./api.js";
import { currentUser } from "./auth.js";
import { esc, fmtDate, toast, alertBox } from "./ui.js";
import {
  KeyBackupRequired, PartnerKeyMissing, createPrivateKeyBackup, decryptFile, decryptMessage,
  encryptFile, encryptText, ensureRoomKey, prepareRoomKey, rememberRoomKey, restorePrivateKey,
} from "./chat-crypto.js";
import { isConnected, on, sendTyping, subscribeRoom } from "./realtime.js";

export function openRoomChatDialog(parent, roomId, title = "Chat") {
  const dialog = document.createElement("dialog");
  dialog.className = "gk-dialog cr-dialog";
  dialog.innerHTML = `<section class="gk-card cr-dialog-card"><div id="cr-dialog-room"></div></section>`;
  parent.append(dialog);
  dialog.addEventListener("close", () => { dialog.querySelector("#cr-dialog-room")?.__cleanup?.(); dialog.remove(); }, { once: true });
  dialog.showModal();
  api(`/api/chat/rooms/${roomId}`, { cache: false }).catch(() => null).then((room) => {
    if (!dialog.isConnected) return;
    if (!room) {
      dialog.querySelector("#cr-dialog-room").innerHTML = alertBox("Ruang chat tidak dapat dimuat.");
      return;
    }
    mountChatRoom(dialog.querySelector("#cr-dialog-room"), room, { compact: true, title });
  });
  return dialog;
}

export async function openContextChatDialog(parent, contextType, contextId, title = "Chat") {
  try {
    const room = await api("/api/chat/rooms/context", { query: { type: contextType, id: contextId }, cache: false });
    return openRoomChatDialog(parent, room.id, title);
  } catch (error) {
    toast(error.message, "error");
    return null;
  }
}

export function mountChatRoom(container, initialRoom, { compact = false, title = null } = {}) {
  let room = initialRoom;
  const me = currentUser();
  let members = [];
  let roomKey = null;
  let pageCursor = null;
  let hasMore = false;
  let loading = false;
  let replyToId = null;
  let allMessages = [];
  let rendered = new Map();
  let lastSignature = "";
  const signatureOf = (list) => list.map((m) => `${m.id}:${m.editedAt || ""}:${m.deleted ? 1 : 0}`).join("|");
  let unsubscribe = null;
  let typingTimer = null;
  let typingStopTimer = null;
  let keyRetryTimer = null;
  let offSync = null;
  let offConnection = null;
  const objectUrls = new Set();

  const cleanup = () => {
    unsubscribe?.();
    unsubscribe = null;
    clearTimeout(typingTimer);
    clearTimeout(typingStopTimer);
    clearTimeout(keyRetryTimer);
    offSync?.(); offSync = null;
    offConnection?.(); offConnection = null;
    sendTyping(room.id, false);
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.clear();
    window.removeEventListener("hashchange", onHashChange);
  };
  const onHashChange = () => {
    cleanup();
    const parentDialog = container.closest("dialog");
    if (parentDialog?.open) parentDialog.close();
  };
  window.addEventListener("hashchange", onHashChange);
  container.__cleanup = cleanup;

  const heading = title || room.name;
  container.innerHTML = `
    <section class="cr-room ${compact ? "cr-room--compact" : ""}">
      <header class="cr-room-head">
        <div class="min-w-0"><h2 class="h5 fw-bold mb-1 text-truncate">${esc(heading)}</h2>
          <div class="small text-muted"><span id="cr-lock-status"><i class="bi bi-shield-lock me-1"></i>Menyiapkan kunci E2EE…</span><span class="mx-2">·</span><span id="cr-key-version">Kunci v${esc(room.currentKeyVersion)}</span><span class="mx-2">·</span><span id="cr-socket-status">Mode cadangan aktif</span></div>
        </div>
        <div class="d-flex gap-1 flex-wrap justify-content-end">
          ${!compact ? `<button type="button" class="btn btn-sm btn-outline-secondary" data-members><i class="bi bi-people me-1"></i>Anggota</button>` : ""}
          <button type="button" class="btn btn-sm btn-outline-secondary" data-key-settings title="Cadangan kunci"><i class="bi bi-key me-1"></i>Kunci</button>
          <a class="btn btn-sm btn-outline-primary" href="#/chat/${esc(room.id)}" title="Buka di layar penuh"><i class="bi bi-arrows-fullscreen me-1"></i>Layar penuh</a>
          ${compact ? `<button type="button" class="btn btn-sm btn-outline-secondary" data-close>✕</button>` : ""}
          <button type="button" class="btn btn-sm btn-outline-secondary" data-mute>${room.muted ? "Nyalakan notifikasi" : "Bisukan"}</button>
        </div>
      </header>
      <div id="cr-banner"></div>
      <div class="cr-toolbar"><label class="visually-hidden" for="cr-search">Cari di pesan yang sudah dibuka</label><input id="cr-search" class="form-control form-control-sm" type="search" placeholder="Cari pesan di perangkat ini…"><span class="small text-muted">Pencarian hanya pada pesan yang sudah dimuat dan dibuka di perangkat ini.</span></div>
      <div id="cr-messages" class="gk-chat-msgs cr-messages" aria-live="polite"></div>
      <button id="cr-older" class="btn btn-sm btn-link align-self-center" type="button" hidden>Muat pesan lebih lama</button>
      <div id="cr-typing" class="small text-muted" aria-live="polite"></div>
      <div id="cr-reply" class="cr-reply" hidden></div>
      <div id="cr-error"></div>
      <form id="cr-form" class="cr-compose">
        <label class="btn btn-outline-secondary mb-0" title="Lampiran terenkripsi"><i class="bi bi-paperclip"></i><input type="file" id="cr-file" hidden></label>
        <input name="text" class="form-control" maxlength="2000" autocomplete="off" placeholder="Tulis pesan terenkripsi…">
        <button type="submit" class="gk-btn gk-btn--chat-send text-white"><i class="bi bi-send-fill me-1"></i>Kirim</button>
      </form>
      <div class="small text-muted mt-1">Pesan dan lampiran dienkripsi di perangkat ini sebelum dikirim.</div>
    </section>
    <dialog class="gk-dialog cr-action-dialog" id="cr-action-dialog"></dialog>`;

  const $ = (selector) => container.querySelector(selector);
  const messagesBox = $("#cr-messages");
  const errorBox = $("#cr-error");
  const banner = $("#cr-banner");
  const search = $("#cr-search");
  const dialog = $("#cr-action-dialog");

  function showError(message) { errorBox.innerHTML = alertBox(message); }
  function showBanner(message, kind = "warning", action = "") {
    banner.innerHTML = `<div class="alert alert-${kind} py-2 mb-2">${esc(message)}${action}</div>`;
  }

  async function setupKeys() {
    clearTimeout(keyRetryTimer);
    try {
      members = await api(`/api/chat/rooms/${room.id}/members`, { cache: false });
      roomKey = await ensureRoomKey(room, members, me.id);
      $("#cr-lock-status").innerHTML = '<i class="bi bi-shield-lock-fill text-success me-1"></i>E2EE aktif';
      banner.innerHTML = "";
    } catch (error) {
      roomKey = null;
      $("#cr-lock-status").innerHTML = '<i class="bi bi-shield-exclamation text-warning me-1"></i>E2EE belum siap';
      if (error instanceof KeyBackupRequired) {
        showBanner(error.message, "warning", '<button type="button" class="btn btn-sm btn-outline-dark ms-2" data-restore-key>Pulihkan kunci</button>');
        $("[data-restore-key]").onclick = () => showKeyDialog(error.key);
      } else if (error instanceof PartnerKeyMissing) {
        showBanner(`${error.message} Chat akan aktif otomatis begitu mereka membuka GAKBISA.`, "info");
        keyRetryTimer = setTimeout(setupKeys, 8000); // cek lagi sampai kunci lawan bicara terdaftar
      } else {
        showBanner(error.message || "Kunci E2EE tidak dapat dibuka.", "warning");
      }
    }
  }

  async function openInitialPage() {
    unsubscribe = subscribeRoom(room.id, handleRealtimeEvent, () => loadLatest(false));
    offSync = on("SYNC_REQUIRED", () => { setupKeys().then(() => loadLatest(false)); });
    offConnection = on("CONNECTION", updateSocketLabel);
    await loadLatest(true);
    await api(`/api/chat/rooms/${room.id}/read`, { method: "POST" }).catch(() => {});
    window.dispatchEvent(new Event("gk:chat-unread"));
    updateSocketLabel();
  }

  async function loadLatest(initial = false) {
    if (loading) return;
    loading = true;
    try {
      const result = await api(`/api/chat/rooms/${room.id}/messages`, { query: { limit: 50 }, cache: false });
      const knownBefore = new Set(allMessages.map((message) => message.id));
      mergeMessages(result.messages || []);
      const fromOthers = allMessages.some((message) => !knownBefore.has(message.id) && !message.isMe);
      // Polling berkala: lewati render ulang bila tidak ada pesan baru/berubah (tidak berkedip, scroll aman).
      if (!initial && signatureOf(allMessages) === lastSignature) { errorBox.innerHTML = ""; return; }
      pageCursor = result.nextBeforeAt && result.nextBeforeId ? { beforeAt: result.nextBeforeAt, beforeId: result.nextBeforeId } : null;
      hasMore = Boolean(result.hasMore);
      $("#cr-older").hidden = !hasMore;
      await renderMessages(initial);
      errorBox.innerHTML = "";
      if (!initial && fromOthers && !document.hidden) {
        api(`/api/chat/rooms/${room.id}/read`, { method: "POST" }).catch(() => {});
        window.dispatchEvent(new Event("gk:chat-unread"));
      }
    } catch (error) { showError(error.message || "Pesan tidak dapat dimuat."); }
    finally { loading = false; }
  }

  function mergeMessages(incoming) {
    const byId = new Map(allMessages.map((message) => [message.id, message]));
    for (const message of incoming) byId.set(message.id, message);
    allMessages = [...byId.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || String(a.id).localeCompare(String(b.id)));
  }

  async function loadOlder() {
    if (!hasMore || !pageCursor || loading) return;
    loading = true;
    const beforeHeight = messagesBox.scrollHeight;
    try {
      const result = await api(`/api/chat/rooms/${room.id}/messages`, { query: { ...pageCursor, limit: 50 }, cache: false });
      mergeMessages(result.messages || []);
      pageCursor = result.nextBeforeAt && result.nextBeforeId ? { beforeAt: result.nextBeforeAt, beforeId: result.nextBeforeId } : null;
      hasMore = Boolean(result.hasMore);
      $("#cr-older").hidden = !hasMore;
      await renderMessages(false);
      messagesBox.scrollTop = messagesBox.scrollHeight - beforeHeight;
    } catch (error) { showError(error.message); }
    finally { loading = false; }
  }

  async function present(message) {
    if (message.deleted) return { ...message, displayText: "Pesan dihapus", metadata: null };
    if (!message.encrypted) return { ...message, displayText: message.content || "", metadata: null };
    try {
      const plaintext = await decryptMessage(message, me.id);
      if (message.messageType === "TEXT") return { ...message, displayText: plaintext, metadata: null };
      const metadata = JSON.parse(plaintext);
      return { ...message, displayText: [metadata.text, metadata.name || "Lampiran terenkripsi"].filter(Boolean).join(" · "), metadata };
    } catch {
      return { ...message, displayText: "Pesan ini belum dapat dibuka di perangkat ini", metadata: null, unreadable: true };
    }
  }

  async function renderMessages(scrollBottom = false) {
    // Jika pembaca sedang di dasar percakapan, tetap ikuti pesan terbaru seperti WhatsApp.
    const nearBottom = messagesBox.scrollHeight - messagesBox.scrollTop - messagesBox.clientHeight < 160;
    const prepared = await Promise.all(allMessages.map(present));
    lastSignature = signatureOf(allMessages);
    rendered = new Map(prepared.map((message) => [message.id, message]));
    const query = search.value.trim().toLocaleLowerCase("id-ID");
    const visible = query ? prepared.filter((message) => (message.displayText || "").toLocaleLowerCase("id-ID").includes(query)) : prepared;
    messagesBox.innerHTML = visible.length ? visible.map(renderMessage).join("") : `<div class="gk-chat-empty">${query ? "Tidak ada pesan yang cocok pada pesan yang sudah dimuat." : "Belum ada pesan. Mulai percakapan ini."}</div>`;
    if (scrollBottom || nearBottom) messagesBox.scrollTop = messagesBox.scrollHeight;
  }

  function renderMessage(message) {
    const reply = message.replyToId ? rendered.get(message.replyToId) : null;
    const replyHtml = reply ? `<div class="cr-reply-quote">Balasan ke ${esc(reply.senderName)}: ${esc((reply.displayText || "Pesan terenkripsi").slice(0, 100))}</div>` : "";
    const fileHtml = message.metadata ? `<div class="cr-attachment"><i class="bi ${message.messageType === "IMAGE" ? "bi-image" : "bi-file-earmark-lock"} me-1"></i>${esc(message.metadata.name || "Lampiran terenkripsi")}<div class="d-flex gap-2 mt-1"><button type="button" class="btn btn-sm btn-light" data-file-action="download" data-message="${esc(message.id)}">Unduh</button>${message.messageType === "IMAGE" ? `<button type="button" class="btn btn-sm btn-light" data-file-action="preview" data-message="${esc(message.id)}">Pratinjau</button>` : ""}</div></div>` : "";
    const actions = message.deleted || message.unreadable ? "" : `<div class="cr-message-actions">
      <button type="button" data-message-action="reply" data-message="${esc(message.id)}" title="Balas">Balas</button>
      ${message.isMe && message.encrypted && message.messageType === "TEXT" ? `<button type="button" data-message-action="edit" data-message="${esc(message.id)}">Edit</button>` : ""}
      ${message.isMe ? `<button type="button" data-message-action="delete" data-message="${esc(message.id)}">Hapus</button>` : `<button type="button" data-message-action="report" data-message="${esc(message.id)}">Laporkan</button>`}
    </div>`;
    return `<div class="gk-chat-row ${message.isMe ? "gk-chat-row--me" : "gk-chat-row--partner"}" data-message-row="${esc(message.id)}">
      <article class="gk-chat-bubble ${message.isMe ? "gk-chat-bubble--me" : "gk-chat-bubble--partner"}">
        ${!message.isMe ? `<div class="gk-chat-sender">${esc(message.senderName)}</div>` : ""}${replyHtml}
        ${message.deleted ? `<div class="cr-deleted"><i class="bi bi-trash3 me-1"></i>Pesan dihapus</div>` : `<div class="gk-chat-text">${esc(message.displayText)}</div>${fileHtml}`}
        <div class="gk-chat-time">${esc(fmtDate(message.createdAt))}${message.editedAt ? " · diedit" : ""}${!message.encrypted && !message.deleted ? " · pesan lama sebelum E2EE" : ""}</div>${actions}
      </article></div>`;
  }

  async function handleRealtimeEvent(event) {
    const created = ["MESSAGE_CREATED", "CHAT_MESSAGE_CREATED"].includes(event.type);
    const edited = ["MESSAGE_EDITED", "CHAT_MESSAGE_EDITED"].includes(event.type);
    const deleted = ["MESSAGE_DELETED", "CHAT_MESSAGE_DELETED"].includes(event.type);
    if (created || edited || deleted) {
      if (event.message && (created || edited)) {
        mergeMessages([{ ...event.message, isMe: event.message.senderId === me.id }]);
        await renderMessages(false);
      } else if (deleted && event.messageId) {
        allMessages = allMessages.map((message) => message.id === event.messageId
          ? { ...message, deleted: true, ciphertext: null, iv: null, attachmentPath: null, content: null }
          : message);
        await renderMessages(false);
      }
      await loadLatest(false);
      if (created && event.message?.senderId !== me.id && !document.hidden) {
        await api(`/api/chat/rooms/${room.id}/read`, { method: "POST" }).catch(() => {});
        window.dispatchEvent(new Event("gk:chat-unread"));
      }
    } else if (event.type === "ROOM_KEY_ROTATED" || event.type === "ROOM_KEYS_UPDATED") {
      room.currentKeyVersion = event.keyVersion || room.currentKeyVersion;
      $("#cr-key-version").textContent = `Kunci v${room.currentKeyVersion}`;
      roomKey = null;
      await setupKeys();
      await loadLatest(false);
    } else if (event.type === "TYPING" && event.userId !== me.id && event.typing !== false) {
      $("#cr-typing").textContent = "Partner sedang mengetik…";
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => { if (container.isConnected) $("#cr-typing").textContent = ""; }, 2500);
    } else if (event.type === "TYPING" && event.userId !== me.id) {
      clearTimeout(typingTimer);
      $("#cr-typing").textContent = "";
    }
  }

  function updateSocketLabel() {
    const status = $("#cr-socket-status");
    if (status) status.textContent = isConnected() ? "Terhubung real-time" : "Menyambung · pembaruan otomatis aktif";
  }

  function showKeyDialog(knownKey = null) {
    dialog.innerHTML = `<form method="dialog" class="gk-card p-4 cr-dialog-card">
      <div class="d-flex justify-content-between align-items-start"><div><h2 class="h5 fw-bold">Cadangan kunci E2EE</h2><p class="small text-muted">Passphrase tidak dikirim ke server. Simpan dengan aman untuk memulihkan chat di perangkat lain.</p></div><button type="button" class="btn-close" data-close aria-label="Tutup"></button></div>
      <div id="key-dialog-error"></div><label class="form-label">Passphrase<input name="passphrase" class="form-control" type="password" minlength="10" autocomplete="new-password" required></label>
      <div class="d-flex gap-2 justify-content-end"><button type="button" class="btn btn-outline-secondary" data-restore>Pulihkan cadangan</button><button type="button" class="btn btn-primary" data-backup>Buat/perbarui cadangan</button></div>
    </form>`;
    dialog.showModal();
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    dialog.querySelector("[data-backup]").onclick = async () => {
      const passphrase = dialog.querySelector("[name=passphrase]").value;
      try { await createPrivateKeyBackup(me.id, passphrase); toast("Cadangan kunci tersimpan terenkripsi"); dialog.close(); }
      catch (error) { dialog.querySelector("#key-dialog-error").innerHTML = alertBox(error.message); }
    };
    dialog.querySelector("[data-restore]").onclick = async () => {
      const passphrase = dialog.querySelector("[name=passphrase]").value;
      try {
        await restorePrivateKey(me.id, passphrase, knownKey);
        toast("Kunci berhasil dipulihkan di perangkat ini");
        dialog.close(); await setupKeys(); await loadLatest(false);
      } catch (error) { dialog.querySelector("#key-dialog-error").innerHTML = alertBox(error.message); }
    };
  }

  function showActionDialog(title, body) {
    dialog.innerHTML = `<form class="gk-card p-4 cr-dialog-card"><div class="d-flex justify-content-between align-items-start"><h2 class="h5 fw-bold">${esc(title)}</h2><button type="button" class="btn-close" data-close aria-label="Tutup"></button></div><div id="action-error"></div>${body}</form>`;
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    dialog.showModal();
  }

  async function sendMessage(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const textInput = form.elements.text;
    const fileInput = $("#cr-file");
    const text = textInput.value.trim();
    const file = fileInput.files?.[0] || null;
    if (!text && !file) return;
    if (file && file.size > 10 * 1024 * 1024) {
      showBanner("Ukuran lampiran maksimal 10 MB.", "warning");
      return;
    }
    const button = form.querySelector("button[type=submit]");
    const originalButton = button.innerHTML;
    button.disabled = true;
    button.innerHTML = '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>Mengirim…';
    try {
      if (!roomKey) {
        members = await api(`/api/chat/rooms/${room.id}/members`, { cache: false });
        roomKey = await ensureRoomKey(room, members, me.id);
      }
      let messageType = "TEXT";
      let attachmentPath = null;
      let payload = text;
      if (file) {
        const encryptedFile = await encryptFile(roomKey, file);
        const formData = new FormData();
        formData.append("file", encryptedFile.bytes, "attachment.enc");
        const uploaded = await api(`/api/chat/rooms/${room.id}/attachments`, { method: "POST", form: formData });
        attachmentPath = uploaded.attachmentPath;
        messageType = file.type.startsWith("image/") ? "IMAGE" : "FILE";
        payload = JSON.stringify({ text, name: file.name, type: file.type || "application/octet-stream", size: file.size, fileIv: encryptedFile.iv });
      }
      const encrypted = await encryptText(roomKey, payload);
      await api(`/api/chat/rooms/${room.id}/messages`, { method: "POST", body: {
        keyVersion: room.currentKeyVersion, messageType, ciphertext: encrypted.ciphertext, iv: encrypted.iv,
        attachmentPath, replyToId,
      } });
      textInput.value = "";
      fileInput.value = "";
      setReply(null);
      search.value = "";
      banner.innerHTML = "";
      await loadLatest(true);
      toast(file ? "Lampiran berhasil dikirim." : "Pesan berhasil dikirim.");
    } catch (error) { showBanner(error.message || "Pesan belum dapat dikirim.", "warning"); }
    finally { button.disabled = false; button.innerHTML = originalButton; textInput.focus(); }
  }

  function setReply(message) {
    replyToId = message?.id || null;
    const replyBox = $("#cr-reply");
    replyBox.hidden = !message;
    replyBox.innerHTML = message ? `<span>Membalas ${esc(message.senderName)}: ${esc((message.displayText || "Pesan").slice(0, 100))}</span><button type="button" data-cancel-reply aria-label="Batalkan balasan">✕</button>` : "";
    replyBox.querySelector("[data-cancel-reply]")?.addEventListener("click", () => setReply(null));
  }

  async function messageAction(button) {
    const message = rendered.get(button.dataset.message);
    if (!message) return;
    const action = button.dataset.messageAction;
    if (action === "reply") { setReply(message); $("#cr-form [name=text]").focus(); return; }
    if (action === "report") { showReportDialog(message); return; }
    if (action === "edit") { showEditDialog(message); return; }
    if (action === "delete") { showDeleteDialog(message); }
  }

  function showReportDialog(message) {
    const quoted = message.encrypted ? `<label class="form-check small"><input class="form-check-input" type="checkbox" name="quote"><span class="form-check-label">Sertakan kutipan pesan ini secara sukarela</span></label>` : "";
    showActionDialog("Laporkan pesan", `<label class="form-label">Alasan (5–500 karakter)<textarea name="reason" class="form-control" minlength="5" maxlength="500" required></textarea></label>${quoted}<div class="d-flex justify-content-end gap-2"><button type="button" class="btn btn-outline-secondary" data-close>Batal</button><button type="submit" class="btn btn-danger">Kirim laporan</button></div>`);
    dialog.querySelectorAll("[data-close]").forEach((button) => button.onclick = () => dialog.close());
    dialog.querySelector("form").onsubmit = async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const reason = form.elements.reason.value.trim();
      if (reason.length < 5 || reason.length > 500) { $("#action-error").innerHTML = alertBox("Alasan laporan harus 5–500 karakter"); return; }
      const quotedText = form.elements.quote?.checked ? message.displayText : null;
      try {
        await api(`/api/chat/rooms/${room.id}/messages/${message.id}/report`, { method: "POST", body: { reason, quotedText } });
        dialog.close(); toast("Pesan dilaporkan kepada admin");
      } catch (error) { $("#action-error").innerHTML = alertBox(error.message); }
    };
  }

  function showDeleteDialog(message) {
    showActionDialog("Hapus pesan", `<p>Pesan ini akan dihapus untuk semua anggota ruang.</p><div class="d-flex justify-content-end gap-2"><button type="button" class="btn btn-outline-secondary" data-close>Batal</button><button type="submit" class="btn btn-danger">Hapus untuk semua</button></div>`);
    dialog.querySelectorAll("[data-close]").forEach((button) => button.onclick = () => dialog.close());
    dialog.querySelector("form").onsubmit = async (event) => {
      event.preventDefault();
      try { await api(`/api/chat/rooms/${room.id}/messages/${message.id}`, { method: "DELETE" }); dialog.close(); await loadLatest(false); }
      catch (error) { $("#action-error").innerHTML = alertBox(error.message); }
    };
  }

  function showEditDialog(message) {
    showActionDialog("Edit pesan", `<label class="form-label">Isi pesan<textarea name="text" class="form-control" maxlength="2000" required></textarea></label><div class="d-flex justify-content-end gap-2"><button type="button" class="btn btn-outline-secondary" data-close>Batal</button><button type="submit" class="btn btn-primary">Simpan perubahan</button></div>`);
    const textarea = dialog.querySelector("textarea");
    textarea.value = message.displayText;
    dialog.querySelectorAll("[data-close]").forEach((button) => button.onclick = () => dialog.close());
    dialog.querySelector("form").onsubmit = async (event) => {
      event.preventDefault();
      const text = textarea.value.trim();
      if (!text) { $("#action-error").innerHTML = alertBox("Pesan tidak boleh kosong"); return; }
      try {
        const encrypted = await encryptText(roomKey, text);
        await api(`/api/chat/rooms/${room.id}/messages/${message.id}`, { method: "PATCH", body: { keyVersion: room.currentKeyVersion, ...encrypted } });
        dialog.close(); await loadLatest(false);
      } catch (error) { $("#action-error").innerHTML = alertBox(error.message); }
    };
  }

  async function fileAction(button) {
    const message = rendered.get(button.dataset.message);
    if (!message?.metadata) return;
    try {
      const key = await getRoomKeyForMessage(message);
      const encryptedBlob = await apiBlob(`/api/chat/rooms/${room.id}/attachments/${message.id}`);
      const plainBlob = await decryptFile(key, encryptedBlob, message.metadata.fileIv, message.metadata.type);
      const url = URL.createObjectURL(plainBlob);
      objectUrls.add(url);
      if (button.dataset.fileAction === "preview" && message.messageType === "IMAGE") {
        showActionDialog("Pratinjau lampiran", `<div class="cr-image-preview"><img alt="Pratinjau terenkripsi"></div><div class="text-end mt-3"><button type="button" class="btn btn-secondary" data-close>Tutup</button></div>`);
        dialog.querySelector("img").src = url;
        dialog.querySelector("[data-close]").onclick = () => dialog.close();
      } else {
        const link = document.createElement("a");
        link.href = url; link.download = message.metadata.name || "lampiran"; link.click();
        setTimeout(() => { URL.revokeObjectURL(url); objectUrls.delete(url); }, 60_000);
      }
    } catch (error) { showError(error.message || "Lampiran tidak dapat dibuka."); }
  }

  async function getRoomKeyForMessage(message) {
    const { getRoomKey } = await import("./chat-crypto.js");
    return getRoomKey(room.id, message.keyVersion, me.id);
  }

  async function showMembersDialog() {
    if (room.type !== "GROUP" || room.studyGroupLinked) {
      showActionDialog("Anggota ruang", `<div id="members-list">Memuat…</div><div class="text-end mt-3"><button type="button" class="btn btn-secondary" data-close>Tutup</button></div>`);
      dialog.querySelector("[data-close]").onclick = () => dialog.close();
      try {
        const roster = await api(`/api/chat/rooms/${room.id}/members`, { cache: false });
        dialog.querySelector("#members-list").innerHTML = roster.map((member) => `<div class="d-flex justify-content-between border-bottom py-2"><span>${esc(member.fullName)}${member.isMe ? " (kamu)" : ""}</span><span class="small text-muted">${esc(member.role)} · ${member.hasActiveKey ? "E2EE aktif" : "belum memiliki kunci"}</span></div>`).join("");
      } catch (error) { dialog.querySelector("#members-list").innerHTML = alertBox(error.message); }
      return;
    }
    try {
      members = await api(`/api/chat/rooms/${room.id}/members`, { cache: false });
      const mine = members.find((member) => member.userId === me.id);
      const canManage = ["OWNER", "ADMIN"].includes(mine?.role);
      if (!canManage) return showMembersDialogReadOnly();
      const candidates = await api("/api/matching/candidates", { query: { limit: 10 }, cache: false });
      const eligible = candidates.filter((candidate) => !members.some((member) => member.userId === candidate.userId));
      showActionDialog("Kelola anggota grup chat", `<div id="members-list">${members.map((member) => `<div class="d-flex justify-content-between align-items-center border-bottom py-2"><span>${esc(member.fullName)} <small class="text-muted">${esc(member.role)} · ${member.hasActiveKey ? "kunci aktif" : "tanpa kunci"}</small></span>${member.userId !== me.id && member.role !== "OWNER" ? `<button type="button" class="btn btn-sm btn-outline-danger" data-remove-member="${esc(member.userId)}">Keluarkan</button>` : ""}</div>`).join("")}</div>
        <form id="add-member-form" class="border-top mt-3 pt-3"><label class="form-label">Tambah dari rekomendasi partner<select name="memberIds" class="form-select" multiple size="4">${eligible.map((candidate) => `<option value="${esc(candidate.userId)}">${esc(candidate.fullName)}${candidate.campus ? ` · ${esc(candidate.campus)}` : ""}</option>`).join("")}</select></label><button type="submit" class="btn btn-primary">Tambah dan rotasi kunci</button></form><div class="d-flex justify-content-end mt-3"><button type="button" class="btn btn-secondary" data-close>Tutup</button></div>`);
      dialog.querySelector("[data-close]").onclick = () => dialog.close();
      dialog.querySelectorAll("[data-remove-member]").forEach((button) => button.onclick = () => removeMember(button.dataset.removeMember));
      dialog.querySelector("#add-member-form").onsubmit = (event) => addMembers(event, eligible);
    } catch (error) { showError(error.message); }
  }

  function showMembersDialogReadOnly() {
    dialog.innerHTML = `<div class="gk-card p-4"><h2 class="h5 fw-bold">Anggota ruang</h2>${members.map((member) => `<div class="border-bottom py-2">${esc(member.fullName)} · ${esc(member.role)}</div>`).join("")}<div class="text-end mt-3"><button class="btn btn-secondary" data-close>Tutup</button></div></div>`;
    dialog.querySelector("[data-close]").onclick = () => dialog.close(); dialog.showModal();
  }

  async function addMembers(event, eligible) {
    event.preventDefault();
    const selected = [...event.currentTarget.elements.memberIds.selectedOptions].map((option) => option.value);
    if (!selected.length) { dialog.querySelector("#action-error").innerHTML = alertBox("Pilih anggota yang akan ditambahkan."); return; }
    try {
      const userIds = [...new Set([...members.map((member) => member.userId), ...selected])];
      const version = room.currentKeyVersion + 1;
      const prepared = await prepareRoomKey(room.id, version, userIds);
      room = await api(`/api/chat/rooms/${room.id}/members`, { method: "POST", body: { memberIds: selected, wrappedKeys: prepared.wrappedKeys } });
      await rememberRoomKey(room.id, room.currentKeyVersion, prepared.key);
      toast("Anggota ditambahkan dan kunci ruang dirotasi");
      dialog.close(); await setupKeys(); await loadLatest(false);
    } catch (error) { dialog.querySelector("#action-error").innerHTML = alertBox(error.message); }
  }

  async function removeMember(userId) {
    try {
      const remain = members.filter((member) => member.userId !== userId).map((member) => member.userId);
      const version = room.currentKeyVersion + 1;
      const prepared = await prepareRoomKey(room.id, version, remain);
      room = await api(`/api/chat/rooms/${room.id}/members/${userId}`, { method: "DELETE", body: { wrappedKeys: prepared.wrappedKeys } });
      await rememberRoomKey(room.id, room.currentKeyVersion, prepared.key);
      toast("Anggota dikeluarkan dan kunci ruang dirotasi");
      dialog.close(); await setupKeys(); await loadLatest(false);
    } catch (error) { dialog.querySelector("#action-error").innerHTML = alertBox(error.message); }
  }

  $("#cr-form").addEventListener("submit", sendMessage);
  $("#cr-form [name=text]").addEventListener("input", () => {
    sendTyping(room.id, true);
    clearTimeout(typingStopTimer);
    typingStopTimer = setTimeout(() => sendTyping(room.id, false), 900);
  });
  $("#cr-file").addEventListener("change", () => {
    const file = $("#cr-file").files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      $("#cr-file").value = "";
      showBanner("Ukuran lampiran maksimal 10 MB. Pilih file yang lebih kecil.", "warning");
      return;
    }
    showBanner(`Lampiran siap dienkripsi: ${file.name} (${Math.ceil(file.size / 1024)} KB). Tekan Kirim untuk mengirim. Maksimal 10 MB.`, "info");
  });
  $("#cr-older").addEventListener("click", loadOlder);
  search.addEventListener("input", () => renderMessages(false));
  messagesBox.addEventListener("click", (event) => {
    const messageButton = event.target.closest("[data-message-action]");
    const fileButton = event.target.closest("[data-file-action]");
    if (messageButton) messageAction(messageButton).catch((error) => showError(error.message));
    if (fileButton) fileAction(fileButton).catch((error) => showError(error.message));
  });
  $("[data-key-settings]").onclick = () => showKeyDialog();
  $("[data-members]")?.addEventListener("click", showMembersDialog);
  $("[data-mute]").onclick = async (event) => {
    const muted = !room.muted;
    try { room = await api(`/api/chat/rooms/${room.id}/mute`, { method: "PATCH", body: { muted } }); event.currentTarget.textContent = muted ? "Nyalakan notifikasi" : "Bisukan"; }
    catch (error) { showError(error.message); }
  };
  $("[data-close]")?.addEventListener("click", () => container.closest("dialog")?.close());
  setupKeys().then(openInitialPage).catch((error) => { showError(error.message); openInitialPage(); });
  return cleanup;
}
