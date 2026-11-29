export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "-";

export const alertBox = (message, kind = "err") =>
  `<div class="notice notice--${kind === "err" ? "danger" : "warning"}" role="alert">${esc(message)}</div>`;

let toastBox = document.getElementById("toasts");
export function toast(message, kind = "ok", ms = 4200) {
  if (!toastBox) {
    toastBox = document.createElement("div");
    toastBox.className = "toasts";
    toastBox.setAttribute("aria-live", "polite");
    document.body.appendChild(toastBox);
  }
  const item = document.createElement("div");
  item.className = kind === "err" ? "toast toast--err" : "toast";
  item.textContent = message;
  toastBox.appendChild(item);
  setTimeout(() => item.remove(), ms);
}