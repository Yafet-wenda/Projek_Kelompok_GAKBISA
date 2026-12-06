// Mesin pencarian katalog keahlian: jalan di browser, tanpa library tambahan.
//
// Yang dikerjakan:
//  1. Normalisasi teks (huruf kecil, tanpa aksen/tanda baca) supaya "UI/UX" = "ui ux".
//  2. Kamus alias bahasa sehari-hari: "ngoding" -> Pemrograman, "excel" -> Microsoft Office, dst.
//  3. Toleransi salah ketik (jarak Levenshtein): "exel", "pemograman", "desan grafis".
//  4. Ranking skor: nama persis > awalan > mengandung > alias > mirip > deskripsi.
//
// Menambah istilah baru cukup menambah satu baris di ALIASES.

/** Kata pengisi yang dibuang dari pencarian: "cara belajar excel" -> "excel". */
const STOP = new Set([
  "belajar", "cara", "kursus", "les", "tutorial", "bisa", "mau", "ingin", "pengen", "dong",
  "tolong", "cari", "carikan", "yang", "untuk", "dan", "di", "ke", "dari", "aku", "saya",
  "gimana", "bagaimana", "ajarin", "ajari", "dasar", "pemula",
]);

/**
 * trigger  : kata/frasa yang mungkin diketik orang (ditulis dalam bentuk ternormalisasi).
 * targets  : potongan nama kategori/keahlian yang dituju (urutan = prioritas).
 */
const ALIASES = [
  // — Teknologi & IT —
  { trigger: ["ngoding", "coding", "koding", "ngecode", "programmer", "programming", "developer", "dev", "software",
      "bikin web", "bikin website", "bikin aplikasi", "web", "website", "aplikasi", "app", "android", "mobile app",
      "backend", "frontend", "fullstack", "algoritma", "script"],
    targets: ["pemrograman", "perangkat lunak", "teknologi informasi"] },
  { trigger: ["excel", "word", "powerpoint", "ppt", "spreadsheet", "rumus excel", "office", "ms office", "ms word",
      "ketik", "mengetik", "google sheets", "sheets", "slide"],
    targets: ["microsoft office", "perkantoran"] },
  { trigger: ["komputer", "laptop", "pc", "it", "install windows", "instal", "rakit pc", "servis laptop"],
    targets: ["teknologi informasi dan komputer"] },
  { trigger: ["sql", "database", "basis data", "mysql", "postgres", "mongodb", "query"],
    targets: ["database", "data"] },
  { trigger: ["statistik", "analisis data", "data analyst", "olah data", "spss", "tableau", "power bi"],
    targets: ["data", "artificial intelligence dan data science"] },
  { trigger: ["ai", "kecerdasan buatan", "machine learning", "ml", "deep learning", "chatgpt", "data science"],
    targets: ["artificial intelligence"] },
  { trigger: ["hack", "hacking", "hacker", "keamanan", "security", "pentest", "ctf", "cyber"],
    targets: ["cybersecurity"] },
  { trigger: ["jaringan", "wifi", "mikrotik", "cisco", "network", "lan", "server", "cloud"],
    targets: ["jaringan komputer"] },
  { trigger: ["arduino", "iot", "robot", "robotika", "sensor", "esp32", "raspberry"],
    targets: ["robotika"] },

  // — Desain & Multimedia —
  { trigger: ["desain", "design", "canva", "photoshop", "logo", "poster", "ilustrasi", "corel", "coreldraw",
      "illustrator", "bikin logo", "feed instagram", "grafis"],
    targets: ["desain grafis", "desain"] },
  { trigger: ["ui", "ux", "figma", "wireframe", "prototype", "tampilan aplikasi", "mockup"],
    targets: ["ui ux"] },
  { trigger: ["video", "edit video", "editing", "capcut", "premiere", "vlog", "reels", "tiktok", "youtube",
      "konten kreator", "konten", "after effects", "podcast", "audio"],
    targets: ["editing video", "fotografi dan videografi"] },
  { trigger: ["foto", "fotografi", "kamera", "drone", "lightroom", "memotret", "videografi", "sinematografi"],
    targets: ["fotografi"] },
  { trigger: ["animasi", "3d", "blender", "motion graphic", "motion", "modeling"],
    targets: ["animasi"] },
  { trigger: ["game", "gaming", "main game", "esports", "e sports", "mobile legends", "unity", "game dev", "godot"],
    targets: ["game"] },

  // — Bahasa & Komunikasi —
  { trigger: ["inggris", "english", "toefl", "ielts", "jepang", "korea", "mandarin", "arab", "jerman", "prancis",
      "bahasa asing", "translate", "terjemah", "menerjemahkan", "grammar"],
    targets: ["bahasa"] },
  { trigger: ["nulis", "menulis", "esai", "artikel", "blog", "skripsi", "copywriting", "cerpen", "novel", "caption",
      "karya tulis", "jurnalistik"],
    targets: ["penulisan"] },
  { trigger: ["ngomong", "public speaking", "presentasi", "pidato", "mc", "pembawa acara", "berbicara", "debat"],
    targets: ["komunikasi"] },

  // — Bisnis & Manajemen —
  { trigger: ["bisnis", "usaha", "jualan", "dagang", "startup", "wirausaha", "umkm", "online shop", "dropship", "toko online"],
    targets: ["bisnis dan kewirausahaan"] },
  { trigger: ["marketing", "pemasaran", "iklan", "ads", "sosmed", "social media", "seo", "endorse", "affiliate", "branding"],
    targets: ["pemasaran"] },
  { trigger: ["akuntansi", "pajak", "laporan keuangan", "pembukuan", "jurnal akuntansi", "audit"],
    targets: ["akuntansi"] },
  { trigger: ["uang", "nabung", "hemat", "investasi", "saham", "budgeting", "atur uang", "keuangan", "reksadana", "crypto"],
    targets: ["keuangan pribadi", "akuntansi dan keuangan"] },
  { trigger: ["hukum", "legal", "kontrak", "pidana", "perdata"], targets: ["hukum"] },
  { trigger: ["hrd", "rekrutmen", "sdm", "wawancara kerja", "interview", "cv"], targets: ["sumber daya manusia"] },
  { trigger: ["hotel", "wisata", "travel", "tour guide", "pariwisata"], targets: ["pariwisata"] },
  { trigger: ["logistik", "ekspedisi", "pengiriman", "supply chain"], targets: ["transportasi dan logistik"] },

  // — Teknik & Industri —
  { trigger: ["listrik", "elektro", "elektronika", "solder", "rangkaian", "instalasi listrik"], targets: ["teknik elektro"] },
  { trigger: ["mesin", "motor", "mobil", "bengkel", "otomotif", "servis motor", "las", "cnc", "bubut"], targets: ["teknik mesin"] },
  { trigger: ["bangunan", "autocad", "sipil", "arsitek", "arsitektur", "rab", "sketchup", "gambar teknik"], targets: ["konstruksi"] },
  { trigger: ["tambang", "energi", "minyak", "panel surya"], targets: ["pertambangan"] },

  // — Pertanian & Lingkungan —
  { trigger: ["tanam", "bertani", "kebun", "hidroponik", "pertanian", "pupuk", "sawah", "tanaman"], targets: ["pertanian", "perkebunan"] },
  { trigger: ["ikan", "budidaya ikan", "lele", "udang", "akuarium", "perikanan"], targets: ["perikanan"] },
  { trigger: ["ternak", "kucing", "anjing", "hewan", "sapi", "ayam", "peliharaan", "dokter hewan"], targets: ["peternakan"] },
  { trigger: ["hutan", "konservasi", "lingkungan", "sampah", "daur ulang", "limbah", "kompos"], targets: ["lingkungan", "kehutanan"] },

  // — Keterampilan sehari-hari —
  { trigger: ["masak", "memasak", "resep", "kue", "bikin kue", "baking", "kuliner", "chef", "makanan", "roti", "barista",
      "kopi", "minuman", "dessert", "tata boga", "jajanan"],
    targets: ["kuliner"] },
  { trigger: ["jahit", "menjahit", "vermak", "fashion", "baju", "rajut", "merajut", "bordir", "tailor", "busana", "pola baju"],
    targets: ["tata busana"] },
  { trigger: ["kerajinan", "diy", "craft", "handmade", "resin", "macrame", "tas rajut", "kriya", "origami", "souvenir"],
    targets: ["kerajinan"] },
  { trigger: ["makeup", "make up", "skincare", "rias", "perawatan kulit", "kecantikan", "hijab tutorial", "rambut", "barbershop", "nail art"],
    targets: ["kecantikan"] },
  { trigger: ["perbaikan rumah", "beres beres", "tanaman hias", "rapi rumah", "tukang", "cat tembok", "servis ac", "ledeng"],
    targets: ["perawatan rumah"] },

  // — Seni, Musik, Olahraga —
  { trigger: ["gitar", "piano", "nyanyi", "vokal", "musik", "drum", "biola", "ukulele", "bass", "produksi musik", "dj"],
    targets: ["musik"] },
  { trigger: ["olahraga", "gym", "futsal", "renang", "lari", "yoga", "fitness", "basket", "badminton", "voli", "bugar", "senam", "bela diri"],
    targets: ["olahraga"] },
  { trigger: ["gambar", "lukis", "sketsa", "menggambar", "melukis", "kaligrafi", "watercolor", "seni rupa"],
    targets: ["seni rupa", "desain grafis"] },

  // — Pendidikan, Sains, Kesehatan —
  { trigger: ["p3k", "pertolongan pertama", "cpr", "kesehatan", "gizi", "diet", "kesehatan mental", "obat"], targets: ["kesehatan"] },
  { trigger: ["mengajar", "ngajar", "guru", "tutor", "privat", "bimbel", "mentor", "pengajar"], targets: ["pendidikan dan pengajaran"] },
  { trigger: ["riset", "penelitian", "jurnal", "metodologi", "sains", "paper", "skripsi riset", "laboratorium"], targets: ["penelitian"] },
  { trigger: ["matematika", "mtk", "fisika", "kimia", "biologi", "kalkulus", "aljabar"], targets: ["penelitian", "pendidikan"] },

  // — Soft skill —
  { trigger: ["pede", "percaya diri", "minder", "grogi", "insecure"], targets: ["kepercayaan diri"] },
  { trigger: ["waktu", "disiplin", "nunda", "menunda", "prokrastinasi", "jadwal", "produktif", "produktivitas"],
    targets: ["manajemen waktu", "disiplin"] },
  { trigger: ["stres", "stress", "capek", "burnout", "cemas", "overthinking", "tenang"], targets: ["manajemen stres"] },
  { trigger: ["pemimpin", "ketua", "organisasi", "ormawa", "rapat", "kepanitiaan", "bem", "himpunan", "memimpin"],
    targets: ["kepemimpinan", "berorganisasi"] },
  { trigger: ["kerja kelompok", "teman tim", "tim", "kolaborasi", "teamwork"], targets: ["kerja sama tim"] },
  { trigger: ["nego", "negosiasi", "bujuk", "persuasi", "lobi", "networking", "relasi", "koneksi"], targets: ["negosiasi", "networking"] },
  { trigger: ["empati", "peduli", "sosial", "relawan", "volunteer"], targets: ["empati"] },
  { trigger: ["kritis", "analisis", "logika", "berpikir"], targets: ["berpikir"] },
  { trigger: ["kreatif", "ide", "inovasi", "brainstorm"], targets: ["kreativitas"] },
  { trigger: ["masalah", "problem solving", "solusi", "keputusan"], targets: ["pemecahan masalah", "pengambilan keputusan"] },
  { trigger: ["emosi", "marah", "kontrol diri", "eq"], targets: ["kecerdasan emosional"] },
  { trigger: ["konflik", "berantem", "damai", "mediasi"], targets: ["manajemen konflik"] },
];

/* ─────────────────────────── utilitas teks ─────────────────────────── */

/** huruf kecil, buang aksen & tanda baca, rapatkan spasi. */
export function norm(s) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const tokensOf = (n) => (n ? n.split(" ") : []);

/** Jarak edit (Levenshtein) dengan batas: berhenti lebih awal bila melebihi `max`. */
export function editDistance(a, b, max = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Toleransi salah ketik menurut panjang kata (kata pendek harus persis). */
const allowedTypos = (len) => (len < 5 ? 0 : len < 9 ? 1 : 2);

/* ─────────────────────────── indeks ─────────────────────────── */

// Kamus alias dinormalisasi sekali saja saat modul dimuat.
const ALIAS_INDEX = ALIASES.map((a) => ({
  triggers: a.trigger.map(norm).filter(Boolean),
  targets: a.targets.map(norm),
}));

/**
 * Bangun indeks dari daftar kategori dan keahlian hasil API.
 * categories: [{id,name,description,group}]   skills: [{id,name,category,description}]
 */
export function buildIndex(categories, skills) {
  const cats = categories.map((c) => ({
    kind: "category",
    id: c.id,
    name: c.name,
    group: c.group || "",
    n: norm(c.name),
    desc: norm(c.description),
    tokens: tokensOf(norm(c.name)),
  }));
  const skl = skills.map((s) => ({
    kind: "skill",
    id: s.id,
    name: s.name,
    category: s.category || "",
    description: s.description || "",
    n: norm(s.name),
    catN: norm(s.category),
    desc: norm(s.description),
    tokens: tokensOf(norm(s.name)),
  }));
  return { cats, skills: skl };
}

/* ─────────────────────────── inti pencarian ─────────────────────────── */

/** Cari entri alias yang cocok dengan kueri. Mengembalikan target berurutan + kekuatan. */
function matchAliases(q, qTokens) {
  const hits = []; // {target, strength}
  for (const entry of ALIAS_INDEX) {
    let strength = 0;
    for (const t of entry.triggers) {
      let s = 0;
      if (q === t) s = 3;
      else if (q.length >= 3 && t.startsWith(q)) s = 2; // sedang mengetik: "ngod" -> ngoding
      else if (` ${q} `.includes(` ${t} `)) s = 2; // "belajar excel dasar" memuat "excel"
      else if (!t.includes(" ") && t.length >= 4) {
        const max = allowedTypos(t.length) || (t.length === 5 ? 1 : 0);
        // salah ketik pada kata tunggal: "exel", "ngodin"
        for (const qt of qTokens) {
          if (qt.length >= 4 && max && editDistance(qt, t, max) <= max) s = Math.max(s, 1);
        }
      }
      if (s > strength) strength = s;
    }
    if (strength > 0) {
      entry.targets.forEach((target, i) => hits.push({ target, strength, rank: i }));
      // Kata kunci yang diketik sendiri juga dianggap tujuan: "exel" -> keahlian bernama "Excel".
      for (const t of entry.triggers) {
        if (!t.includes(" ") && t.length >= 4 && qTokens.some((qt) => qt === t || (qt.length >= 4 && editDistance(qt, t, 1) <= 1))) {
          hits.push({ target: t, strength: 3, rank: -1 });
        }
      }
    }
  }
  return hits;
}

/** Skor satu item (kategori atau keahlian) untuk kueri. via: name|alias|category|fuzzy|desc */
function scoreItem(item, q, qTokens, aliasHits) {
  let score = 0;
  let via = "";
  const set = (s, v) => { if (s > score) { score = s; via = v; } };

  if (q) {
    if (item.n === q) set(100, "name");
    else if (item.n.startsWith(q)) set(92, "name");
    else if (item.n.includes(` ${q}`)) set(85, "name");
    else if (item.n.includes(q)) set(75, "name");
    else if (qTokens.length > 1 && qTokens.every((t) => item.n.includes(t))) set(72, "name");

    // Semua kata kueri cocok dengan awalan kata pada nama; atau mirip karena salah ketik.
    if (score < 60 && qTokens.length) {
      let typoCost = 0;
      const ok = qTokens.every((qt) => {
        if (item.tokens.some((it) => it.startsWith(qt))) return true;
        const max = allowedTypos(qt.length);
        if (!max) return false;
        let best = max + 1;
        for (const it of item.tokens) {
          const d = editDistance(qt, it, max);
          if (d < best) best = d;
          // salah ketik pada awalan kata ("pemogram" ~ "pemrograman")
          if (qt.length >= 6) {
            const p = editDistance(qt, it.slice(0, qt.length), max);
            if (p < best) best = p;
          }
        }
        typoCost += best;
        return best <= max;
      });
      if (ok) set(typoCost ? 66 - typoCost * 6 : 66, typoCost ? "fuzzy" : "name");
    }
  }

  // Alias: nama item memuat target; untuk keahlian, kategori induknya yang memuat target.
  for (const h of aliasHits) {
    const base = 52 + h.strength * 5 - h.rank * 2;
    if (item.n.includes(h.target)) set(base + 8, "alias");
    else if (item.catN && item.catN.includes(h.target)) set(base - 4, "category");
  }

  if (item.catN && q && (item.catN === q || item.catN.startsWith(q) || item.catN.includes(` ${q}`))) set(62, "category");

  if (score === 0 && q.length >= 3 && item.desc && item.desc.includes(q)) set(30, "desc");
  return { score, via };
}

/**
 * Cari di indeks.
 * @returns {{ ranked: Array<{item, score, via}>, matchedCategories: string[] }}
 */
export function search(index, query) {
  const all = norm(query);
  let qTokens = tokensOf(all).filter((t) => !STOP.has(t));
  if (!qTokens.length) qTokens = tokensOf(all);
  const q = qTokens.join(" ");
  if (!q) return { ranked: [], matchedCategories: [] };

  const aliasHits = matchAliases(q, qTokens);
  const ranked = [];
  for (const item of [...index.cats, ...index.skills]) {
    const { score, via } = scoreItem(item, q, qTokens, aliasHits);
    if (score > 0) ranked.push({ item, score, via });
  }
  // Keahlian di dalam kategori yang cocok ikut muncul (di bawah kategorinya).
  const catScore = new Map();
  for (const r of ranked) {
    if (r.item.kind === "category" && r.via !== "desc" && r.score >= 58) catScore.set(r.item.n, r.score);
  }
  if (catScore.size) {
    const byId = new Map(ranked.map((r) => [r.item.id, r]));
    for (const sk of index.skills) {
      const inherited = catScore.get(sk.catN);
      if (inherited === undefined) continue;
      const cur = byId.get(sk.id);
      if (!cur) ranked.push({ item: sk, score: inherited - 12, via: "category" });
      else if (cur.score < inherited - 12) { cur.score = inherited - 12; cur.via = "category"; }
    }
  }
  ranked.sort((a, b) =>
    b.score - a.score
    || (a.item.kind === b.item.kind ? 0 : a.item.kind === "category" ? -1 : 1)
    || a.item.name.localeCompare(b.item.name, "id"));

  const matchedCategories = ranked
    .filter((r) => r.item.kind === "category" && r.via !== "desc")
    .slice(0, 4)
    .map((r) => r.item.name);
  return { ranked, matchedCategories };
}

/** Saran untuk kotak pencarian (maks `limit`), tanpa keahlian yang hanya ikut karena kategorinya. */
export function suggest(index, query, limit = 8) {
  if (norm(query).length < 2) return [];
  const { ranked } = search(index, query);
  return ranked
    .filter((r) => r.via !== "category" && r.via !== "desc" && r.score >= 50)
    .slice(0, limit)
    .map((r) => r.item);
}

/** Hasil untuk halaman katalog: hanya keahlian, terurut menurut relevansi. */
export function searchSkills(index, query) {
  const { ranked, matchedCategories } = search(index, query);
  return { skills: ranked.filter((r) => r.item.kind === "skill").map((r) => r.item), matchedCategories };
}

/** Contoh kueri yang ditampilkan saat kotak pencarian kosong. */
export const EXAMPLE_QUERIES = ["ngoding", "excel", "desain logo", "edit video", "masak", "public speaking"];
