export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "-";

/** Nilai untuk <input type="datetime-local"> dari ISO (zona waktu lokal). */
export const toLocalInput = (iso) => {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export function toast(message, kind = "success") {
  const el = document.createElement("div");
  el.className = `gk-alert gk-alert--${kind}`;
  el.style.minWidth = "260px";
  el.textContent = message;
  document.getElementById("toasts").appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

export const alertBox = (msg, kind = "danger") =>
  `<div class="gk-alert gk-alert--${kind}" role="alert">${esc(msg)}</div>`;

export const statusBadge = (s) => `<span class="gk-badge gk-badge--${esc(s)}">${esc(s)}</span>`;

/** Konfirmasi aksi dengan dialog native yang mengikuti tema aplikasi. */
export function confirmDialog({
  title,
  message,
  confirmText = "Ya, lanjutkan",
  cancelText = "Batal",
  danger = false,
}) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "gk-dialog";
    dialog.setAttribute("aria-labelledby", "gk-dialog-title");
    dialog.innerHTML = `
      <form class="gk-card gk-dialog__panel" method="dialog">
        <h2 class="gk-dialog__title" id="gk-dialog-title">${esc(title)}</h2>
        <p class="gk-dialog__message">${esc(message)}</p>
        <div class="gk-dialog__actions">
          <button type="button" data-cancel class="gk-btn gk-btn--secondary">${esc(cancelText)}</button>
          <button type="submit" value="confirm" class="gk-btn ${danger ? "gk-btn--danger" : "gk-btn--primary"}">${esc(confirmText)}</button>
        </div>
      </form>`;

    const finish = () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
    };
    dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close("cancel"));
    dialog.addEventListener("close", finish, { once: true });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close("cancel");
    });
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector('button[value="confirm"]').focus({ preventScroll: true });
  });
}

/** Meminta teks dengan validasi panjang tanpa menutup dialog saat nilai belum valid. */
export function promptDialog({
  title,
  label,
  placeholder = "",
  minLength = 0,
  maxLength = 500,
  required = true,
  submitText = "Kirim",
}) {
  const min = Math.max(0, Number(minLength) || 0);
  const max = Math.max(min, Number(maxLength) || 500);
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "gk-dialog";
    dialog.setAttribute("aria-labelledby", "gk-prompt-title");
    dialog.innerHTML = `
      <form class="gk-card gk-dialog__panel">
        <h2 class="gk-dialog__title" id="gk-prompt-title">${esc(title)}</h2>
        <label class="gk-dialog__label" for="gk-prompt-input">${esc(label)}</label>
        <textarea id="gk-prompt-input" class="gk-dialog__input" name="value" rows="4" maxlength="${max}" placeholder="${esc(placeholder)}" ${required ? "required" : ""}></textarea>
        <div class="gk-dialog__hint" aria-live="polite">${required ? `Minimal ${min} karakter.` : `Opsional, maksimal ${max} karakter.`}</div>
        <div class="gk-dialog__error" role="alert" aria-live="assertive"></div>
        <div class="gk-dialog__actions">
          <button type="button" class="gk-btn gk-btn--secondary" data-cancel>Batal</button>
          <button type="submit" class="gk-btn gk-btn--primary">${esc(submitText)}</button>
        </div>
      </form>`;

    let value = null;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      dialog.remove();
      resolve(value);
    };
    const input = dialog.querySelector("textarea");
    const error = dialog.querySelector(".gk-dialog__error");
    const hint = dialog.querySelector(".gk-dialog__hint");
    input.addEventListener("input", () => {
      const length = input.value.trim().length;
      hint.textContent = `${length} karakter${min ? ` · minimal ${min}` : ""} · maksimal ${max}`;
      error.textContent = "";
    });
    dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close("cancel"));
    dialog.querySelector("form").addEventListener("submit", (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if ((required && text.length === 0) || text.length < min || text.length > max) {
        error.textContent = required && text.length === 0
          ? "Bagian ini wajib diisi."
          : `Panjang teks harus ${min}–${max} karakter.`;
        input.focus();
        return;
      }
      value = text;
      dialog.close("submit");
    });
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      dialog.close("cancel");
    });
    dialog.addEventListener("close", finish, { once: true });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close("cancel");
    });
    document.body.append(dialog);
    dialog.showModal();
    input.focus({ preventScroll: true });
  });
}
