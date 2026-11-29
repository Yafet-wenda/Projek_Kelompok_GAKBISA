import { api } from "../api.js";
import { esc, fmtDate, toast } from "../ui.js";
import { on } from "../realtime.js";

export default async function page(view) {
  let list = await api("/api/notifications", { cache: false });
  let closed = false;
  const unsubs = [];
  const cleanup = () => { closed = true; unsubs.splice(0).forEach((off) => off()); };
  window.addEventListener("hashchange", cleanup, { once: true });

  function render() {
    if (closed) return;
    view.innerHTML = `
      <div class="d-flex justify-content-between align-items-center mb-3">
        <h1 class="h4 fw-bold m-0">Notifikasi</h1>
        <button id="all" class="gk-btn gk-btn--secondary gk-btn--sm">Tandai semua dibaca</button>
      </div>
      ${list.length ? list.map((n) => `
        <div class="gk-card p-3 mb-2 ${n.read ? "" : "border-primary"}" data-id="${esc(n.id)}" data-read="${n.read}" style="cursor:pointer">
          <div class="d-flex justify-content-between"><span class="${n.read ? "" : "fw-bold"}">${esc(n.title)}</span>
            <span class="gk-badge">${esc(n.type)}</span></div>
          <div class="small">${esc(n.body)}</div><div class="small text-muted">${fmtDate(n.createdAt)}</div>
        </div>`).join("") : '<p class="text-muted">Tidak ada notifikasi.</p>'}`;
    view.querySelector("#all").onclick = async () => {
      await api("/api/notifications/read-all", { method: "POST" });
      toast("Semua notifikasi ditandai dibaca");
      list = list.map((notification) => ({ ...notification, read: true }));
      render();
    };
    view.querySelectorAll("[data-id]").forEach((el) => (el.onclick = async () => {
      if (el.dataset.read === "true") return;
      await api(`/api/notifications/${el.dataset.id}/read`, { method: "POST" });
      list = list.map((notification) => notification.id === el.dataset.id ? { ...notification, read: true } : notification);
      render();
    }));
  }

  render();
  unsubs.push(on("NOTIFICATION_NEW", (event) => {
    if (!event.id || list.some((notification) => notification.id === event.id)) return;
    list.unshift({ id: event.id, title: event.title, body: event.body || "", type: event.typeName || event.notificationType || "INFO", read: false, createdAt: event.createdAt });
    list = list.slice(0, 50);
    render();
  }));
  unsubs.push(on("NOTIFICATION_READ", (event) => {
    list = list.map((notification) => event.all || notification.id === event.id ? { ...notification, read: true } : notification);
    render();
  }));
  unsubs.push(on("SYNC_REQUIRED", async () => {
    try { list = await api("/api/notifications", { cache: false }); render(); } catch { /* daftar tetap dapat dipakai saat jaringan pulih */ }
  }));
}
