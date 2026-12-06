import { api } from "../api.js";
import { currentUser } from "../auth.js";
import { currentQuery, navigate } from "../router.js";
import { esc, toast, alertBox } from "../ui.js";
import { buildIndex, suggest, searchSkills, EXAMPLE_QUERIES } from "../skill-search.js";

const PAGE_SIZE = 12;
const CACHE_MS = 5 * 60 * 1000;
let cache = null; // { at, categories, skills, index }

/** Ambil semua keahlian sekali (halaman 50-an), lalu simpan beberapa menit di memori. */
async function loadCatalog() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;

  const [categories, first] = await Promise.all([
    api("/api/categories").catch(() => []),
    api("/api/skills", { query: { page: 0, size: 50 } }),
  ]);
  const content = [...(first.content || [])];
  const totalPages = Math.min(first.totalPages || 1, 60);
  if (totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) => api("/api/skills", { query: { page: i + 1, size: 50 } })),
    );
    rest.forEach((p) => content.push(...(p.content || [])));
  }
  const unique = [...new Map(content.map((s) => [s.id, s])).values()]
    .sort((a, b) => a.name.localeCompare(b.name, "id"));

  cache = { at: Date.now(), categories, skills: unique, index: buildIndex(categories, unique) };
  return cache;
}

const STYLE_ID = "gk-catalog-search-style";
function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = `
    .gk-sb { position: relative; }
    .gk-sb-icon { position: absolute; left: 16px; top: 50%; transform: translateY(-50%); opacity: .55; pointer-events: none; }
    .gk-sb-input { padding-left: 42px !important; padding-right: 38px !important; border-radius: 999px !important; height: 48px; }
    .gk-sb-clear { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); border: 0; background: transparent;
      color: inherit; opacity: .55; width: 28px; height: 28px; border-radius: 50%; line-height: 1; }
    .gk-sb-clear:hover { opacity: 1; background: rgba(127,140,170,.18); }
    .gk-suggest { position: absolute; left: 0; right: 0; top: calc(100% + 8px); z-index: 1050; padding: 6px;
      background: var(--gk-card-bg, #fff); border: 1px solid var(--gk-border, #d0d5dd); border-radius: 16px;
      box-shadow: 0 14px 36px rgba(0,0,0,.28); max-height: 420px; overflow-y: auto; }
    .gk-suggest [role="option"] { display: flex; align-items: center; gap: 12px; padding: 9px 12px; border-radius: 10px;
      cursor: pointer; color: var(--gk-ink, inherit); }
    .gk-suggest [role="option"].is-active, .gk-suggest [role="option"]:hover { background: rgba(26,107,255,.16); }
    .gk-suggest .gk-sg-icon { opacity: .6; width: 18px; text-align: center; flex: none; }
    .gk-suggest .gk-sg-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .gk-suggest .gk-sg-sub { font-size: 11px; opacity: .6; white-space: nowrap; }
    .gk-suggest mark { background: none; color: inherit; font-weight: 700; padding: 0; }
    .gk-suggest .gk-sg-head { font-size: 11px; opacity: .6; padding: 6px 12px 2px; letter-spacing: .04em; text-transform: uppercase; }
  `;
  document.head.appendChild(el);
}

/** Tebalkan bagian teks yang sama dengan yang diketik (kalau ada). */
function highlight(text, q) {
  const needle = q.trim().toLowerCase();
  const i = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (i < 0) return esc(text);
  return `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + needle.length))}</mark>${esc(text.slice(i + needle.length))}`;
}

export default async function page(view) {
  injectStyle();

  const q = (currentQuery().get("q") || "").trim();
  const categoryId = currentQuery().get("categoryId") || "";
  const groupParam = currentQuery().get("group") || "";
  const pageNum = Math.max(0, parseInt(currentQuery().get("page") || "0", 10) || 0);

  let catalogError = "";
  let data;
  try {
    data = await loadCatalog();
  } catch (error) {
    catalogError = error.message || "Terjadi kesalahan saat memuat katalog keahlian.";
    data = { categories: [], skills: [], index: buildIndex([], []) };
  }
  const { categories, skills: allSkills, index } = data;

  // — Saring dan urutkan —
  const catById = new Map(categories.map((c) => [c.id, c]));
  const catByName = new Map(categories.map((c) => [c.name, c]));
  const activeCategory = categoryId ? catById.get(categoryId) : null;

  let list = allSkills;
  let matchedCategories = [];
  if (q) {
    const r = searchSkills(index, q);
    list = r.skills;
    matchedCategories = r.matchedCategories;
  }
  if (activeCategory) list = list.filter((s) => s.category === activeCategory.name);
  else if (groupParam) list = list.filter((s) => catByName.get(s.category)?.group === groupParam);

  const totalElements = list.length;
  const totalPages = Math.ceil(totalElements / PAGE_SIZE);
  const safePage = Math.min(pageNum, Math.max(0, totalPages - 1));
  const pageItems = list.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const groups = [...new Map(
    categories
      .slice()
      .sort((a, b) => (a.groupOrder ?? 99) - (b.groupOrder ?? 99))
      .map((c) => [c.group || "Lainnya", c.group || "Lainnya"]),
  ).values()];

  const hrefOf = (params) => {
    const qp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v && qp.set(k, v));
    const str = qp.toString();
    return `#/catalog${str ? `?${str}` : ""}`;
  };
  const go = (params) => navigate(hrefOf(params).slice(1));

  // — Tampilan —
  const card = (s) => `
    <div class="col-md-6 col-lg-4">
      <div class="gk-card p-3 h-100 d-flex flex-column justify-content-between">
        <div>
          <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
            <h2 class="h6 fw-bold m-0" style="color:var(--gk-ink)">${esc(s.name)}</h2>
            <span class="gk-badge" style="font-size:11px">${esc(s.category)}</span>
          </div>
          <p class="small text-muted mb-3" style="min-height:36px">
            ${esc(s.description || "Tidak ada deskripsi khusus untuk keahlian ini.")}
          </p>
        </div>
        <div class="d-flex flex-wrap gap-2 pt-2 border-top">
          <a href="${currentUser() ? `#/matching?keyword=${encodeURIComponent(s.name)}` : "#/login"}"
             class="gk-btn gk-btn--sm text-white" style="background:var(--gk-primary);font-size:12px">
            <i class="bi bi-search me-1"></i>${currentUser() ? "Cari pengajar" : "Masuk untuk cari pengajar"}
          </a>
          ${currentUser() ? `
          <div class="dropdown">
            <button class="gk-btn gk-btn--sm dropdown-toggle" type="button" data-bs-toggle="dropdown"
                    style="font-size:12px;background:rgba(127,140,170,0.12)">
              + Tambah ke Profil
            </button>
            <ul class="dropdown-menu">
              <li><button class="dropdown-item small" data-add-skill="${esc(s.id)}" data-skill-name="${esc(s.name)}" data-type="OFFER">
                <i class="bi bi-award me-2 text-primary"></i>Sebagai Keahlian yang Diajarkan (OFFER)
              </button></li>
              <li><button class="dropdown-item small" data-add-skill="${esc(s.id)}" data-skill-name="${esc(s.name)}" data-type="WANT">
                <i class="bi bi-lightbulb me-2 text-warning"></i>Sebagai Keahlian yang Dipelajari (WANT)
              </button></li>
            </ul>
          </div>` : ""}
        </div>
      </div>
    </div>`;

  const pagination = totalPages > 1 ? `
    <nav class="d-flex justify-content-center align-items-center gap-2 mt-4" aria-label="Navigasi halaman">
      <button class="btn btn-sm btn-outline-secondary" id="page-prev" ${safePage <= 0 ? "disabled" : ""}>&larr; Sebelumnya</button>
      <span class="small text-muted">Halaman ${safePage + 1} dari ${totalPages}</span>
      <button class="btn btn-sm btn-outline-secondary" id="page-next" ${safePage >= totalPages - 1 ? "disabled" : ""}>Berikutnya &rarr;</button>
    </nav>` : "";

  const filtering = Boolean(q || categoryId || groupParam);

  const filterPill = activeCategory ? `
    <a href="${hrefOf({ q })}" class="btn btn-sm btn-primary rounded-pill" title="Hapus filter kategori">
      <i class="bi bi-folder2-open me-1"></i>${esc(activeCategory.name)}<i class="bi bi-x-lg ms-2"></i>
    </a>` : "";

  const examples = !filtering ? `
    <div class="small text-muted d-flex flex-wrap align-items-center gap-2 mb-3">
      <span>Coba cari:</span>
      ${EXAMPLE_QUERIES.map((e) => `<a href="${hrefOf({ q: e })}" class="gk-badge text-decoration-none">${esc(e)}</a>`).join("")}
    </div>` : "";

  const infoLine = q && !catalogError ? `
    <p class="small text-muted mb-3">
      ${totalElements} hasil untuk “${esc(q)}”${matchedCategories.length
        ? ` &middot; dicocokkan dengan: ${matchedCategories.map(esc).join(", ")}` : ""}
    </p>` : "";

  view.innerHTML = `
    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
      <div>
        <h1 class="h4 fw-bold m-0"><i class="bi bi-grid me-2"></i>Katalog Keahlian</h1>
        <p class="small text-muted mb-0">Ketik apa yang ingin kamu pelajari, misalnya “ngoding”, “excel”, atau “edit video”.</p>
      </div>
      <span class="badge bg-secondary rounded-pill px-3 py-2">${catalogError ? "Katalog tidak tersedia"
        : filtering ? `${totalElements} hasil` : `${totalElements} total keahlian`}</span>
    </div>

    <form id="catalog-search-form" class="d-flex gap-2 mb-2 flex-wrap" role="search">
      <div class="gk-sb flex-grow-1" style="min-width:240px">
        <i class="bi bi-search gk-sb-icon"></i>
        <input id="catalog-q" name="q" type="text" class="form-control gk-sb-input" value="${esc(q)}"
               placeholder="Cari keahlian…" autocomplete="off" spellcheck="false"
               role="combobox" aria-expanded="false" aria-controls="gk-suggest" aria-autocomplete="list">
        <button type="button" id="catalog-clear" class="gk-sb-clear ${q ? "" : "d-none"}" aria-label="Hapus teks">
          <i class="bi bi-x-lg"></i>
        </button>
        <div id="gk-suggest" class="gk-suggest d-none" role="listbox"></div>
      </div>
      ${groups.length > 1 ? `
      <select id="catalog-group" class="form-select rounded-pill" style="width:auto" aria-label="Bidang">
        <option value="">Semua bidang</option>
        ${groups.map((g) => `<option value="${esc(g)}" ${g === groupParam && !categoryId ? "selected" : ""}>${esc(g)}</option>`).join("")}
      </select>` : ""}
      <button class="gk-btn text-white" style="background:var(--gk-primary)">Cari</button>
      ${filtering ? `<a href="#/catalog" class="gk-btn gk-btn--secondary">Reset</a>` : ""}
    </form>

    ${filterPill ? `<div class="mb-3">${filterPill}</div>` : ""}
    ${examples}
    ${infoLine}
    <div id="catalog-msg"></div>

    <div class="row g-3">
      ${pageItems.length ? pageItems.map(card).join("") : `
        <div class="col-12">
          <div class="gk-card p-4 text-center text-muted">
            <i class="bi ${catalogError ? "bi-exclamation-circle" : "bi-search"} fs-2 mb-2"></i>
            <p class="mb-1">${catalogError ? "Katalog belum dapat ditampilkan. Coba muat ulang beberapa saat lagi."
              : `Belum ada keahlian yang cocok${q ? ` untuk “${esc(q)}”` : ""}.`}</p>
            ${catalogError ? "" : `<p class="small mb-0">Coba kata lain, misalnya ${EXAMPLE_QUERIES.slice(0, 3).map((e) => `<a href="${hrefOf({ q: e })}">${esc(e)}</a>`).join(", ")}.</p>`}
          </div>
        </div>`}
    </div>

    ${pagination}`;

  if (catalogError) {
    view.querySelector("#catalog-msg").innerHTML = alertBox(`Gagal memuat katalog keahlian: ${catalogError}`);
  }

  // — Kotak pencarian dengan saran otomatis —
  const form = view.querySelector("#catalog-search-form");
  const input = view.querySelector("#catalog-q");
  const clearBtn = view.querySelector("#catalog-clear");
  const box = view.querySelector("#gk-suggest");
  const groupSel = view.querySelector("#catalog-group");

  let options = []; // butir yang bisa dipilih
  let active = -1;

  const currentGroup = () => (groupSel ? groupSel.value : "");

  function choose(opt) {
    box.classList.add("d-none");
    if (opt.type === "category") go({ categoryId: opt.id });
    else if (opt.type === "skill") go({ q: opt.label, group: currentGroup() });
    else go({ q: opt.label, group: currentGroup() });
  }

  function render() {
    const text = input.value.trim();
    options = [];
    let html = "";
    if (!text) {
      html += `<div class="gk-sg-head">Coba cari</div>`;
      EXAMPLE_QUERIES.forEach((e) => options.push({ type: "example", label: e, icon: "bi-search" }));
    } else {
      options.push({ type: "query", label: text, icon: "bi-search", sub: "Cari semua hasil" });
      suggest(index, text, 7).forEach((it) => options.push(it.kind === "category"
        ? { type: "category", id: it.id, label: it.name, icon: "bi-folder2-open", sub: "Kategori" }
        : { type: "skill", label: it.name, icon: "bi-award", sub: it.category }));
    }
    // Saat belum mengetik, daftar contoh dipisah dari baris judul; selain itu langsung butir.
    html += options.map((o, i) => `
      <div role="option" id="gk-opt-${i}" data-idx="${i}" aria-selected="${i === active}" class="${i === active ? "is-active" : ""}">
        <i class="bi ${o.icon} gk-sg-icon"></i>
        <span class="gk-sg-label">${o.type === "query" ? `“${esc(o.label)}”` : highlight(o.label, text)}</span>
        ${o.sub ? `<span class="gk-sg-sub">${esc(o.sub)}</span>` : ""}
      </div>`).join("");
    box.innerHTML = html;
    box.classList.toggle("d-none", !options.length);
    input.setAttribute("aria-expanded", String(options.length > 0));
  }

  function setActive(i) {
    if (!options.length) return;
    active = (i + options.length) % options.length;
    box.querySelectorAll("[role=option]").forEach((el, idx) => {
      el.classList.toggle("is-active", idx === active);
      el.setAttribute("aria-selected", String(idx === active));
    });
    box.querySelector(`#gk-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }

  input.addEventListener("input", () => {
    active = -1;
    clearBtn.classList.toggle("d-none", !input.value);
    render();
  });
  input.addEventListener("focus", () => { active = -1; render(); });
  input.addEventListener("blur", () => box.classList.add("d-none"));
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown") { ev.preventDefault(); if (box.classList.contains("d-none")) render(); setActive(active + 1); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); setActive(active - 1); }
    else if (ev.key === "Escape") { box.classList.add("d-none"); }
    else if (ev.key === "Enter" && active >= 0 && options[active]) { ev.preventDefault(); choose(options[active]); }
  });

  // mousedown dicegah supaya input tidak kehilangan fokus sebelum klik diproses.
  box.addEventListener("mousedown", (ev) => ev.preventDefault());
  box.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-idx]");
    if (el && options[Number(el.dataset.idx)]) choose(options[Number(el.dataset.idx)]);
  });

  clearBtn.addEventListener("click", () => {
    input.value = "";
    clearBtn.classList.add("d-none");
    input.focus();
    render();
  });

  groupSel?.addEventListener("change", () => go({ q: input.value.trim(), group: groupSel.value }));

  form.onsubmit = (ev) => {
    ev.preventDefault();
    box.classList.add("d-none");
    const keyword = input.value.trim();
    go(categoryId && keyword === q ? { q: keyword, categoryId } : { q: keyword, group: currentGroup() });
  };

  // — Pagination —
  const pageParams = (n) => ({ q, categoryId, group: categoryId ? "" : groupParam, page: n ? String(n) : "" });
  view.querySelector("#page-prev")?.addEventListener("click", () => go(pageParams(safePage - 1)));
  view.querySelector("#page-next")?.addEventListener("click", () => go(pageParams(safePage + 1)));

  // — Tambah cepat ke profil —
  view.onclick = async (ev) => {
    const btn = ev.target.closest("button[data-add-skill]");
    if (!btn) return;
    const skillId = btn.dataset.addSkill;
    const skillName = btn.dataset.skillName;
    const type = btn.dataset.type;
    view.querySelector("#catalog-msg").innerHTML = ""; // buang galat dari percobaan sebelumnya
    try {
      await api("/api/me/skills", {
        method: "POST",
        body: { skillId, skillName, type, level: "INTERMEDIATE" },
      });
      toast(`Keahlian “${skillName}” ditambahkan ke ${type === "OFFER" ? "OFFER" : "WANT"}`);
    } catch (e) {
      view.querySelector("#catalog-msg").innerHTML = alertBox(e.message);
    }
  };
}
