# GAKBISA — Gantian Ajari, Kita Bisa!

Aplikasi pertukaran keahlian antarmahasiswa. Satu aplikasi Spring Boot yang menyajikan
halaman web (Thymeleaf SSR) sekaligus REST API (`/api/**`, JSON + JWT).

```
GAKBISA/
├─ backend/            Aplikasi Spring Boot: halaman SSR, panel admin, dan REST API
├─ docs/API.md         Kontrak REST API
├─ docs/deploy.md      Panduan tayang: environment, Docker, proxy, backup, monitoring
├─ docs/admin-verifikasi/  Skrip + tangkapan layar verifikasi panel admin
├─ docs/chat/          Catatan desain chat terenkripsi
├─ docs/laporan/       Proposal proyek
├─ legacy-spa/         Arsip SPA lama (HTML + ES modules) — tidak dipakai lagi
├─ legacy-thymeleaf/   Arsip tampilan Thymeleaf generasi pertama
└─ run.cmd             Pintasan menjalankan backend (memanggil backend/start.ps1)
```

## Menjalankan

**Cara cepat (Windows, profil Supabase):**
```bash
.\run.cmd supa
```
Lalu buka <http://localhost:8080>. Data koneksi dan `JWT_SECRET` dibaca dari `backend/.env.supabase`
(atau `backend/.env` untuk database lokal). `JWT_SECRET` minimal 32 karakter; tanpa itu server
memakai kunci acak sementara dan semua token hangus setiap restart.

**Cara manual (Java 25):**
```bash
cd backend
./mvnw spring-boot:run
```

**Menayangkan ke server** (fat jar / Docker Compose, HTTPS, backup, monitoring):
lihat [docs/deploy.md](docs/deploy.md).

## Fitur utama

| Area | Rute | Keterangan |
|---|---|---|
| Autentikasi | `/login`, `/register` | Sesi form-login untuk halaman; API memakai Bearer JWT |
| Dashboard | `/dashboard` | Ringkasan aktivitas dan rekomendasi |
| Katalog & pencarian | `/catalog` | Cari keahlian/kategori dengan filter dan paginasi |
| Matching | `/matching` | Kandidat partner + skor kecocokan |
| Barter | `/barter` | Permintaan, terima/tolak, jadwalkan sesi |
| Sesi belajar | `/sessions` | Jadwal, ubah waktu, selesai/batal, ulasan, ruang Jitsi |
| Portofolio | `/portfolio` | Unggah, edit, hapus, moderasi bukti |
| Chat E2EE | `/chat` | Pesan terenkripsi ujung-ke-ujung di browser; server hanya menyimpan ciphertext |
| Panel admin | `/admin/**` | CRUD pengguna & kategori, moderasi laporan (khusus ADMIN) |

Detail kontrak API ada di [docs/API.md](docs/API.md).

## Chat terenkripsi

Identitas chat (ECDH P-256) dibuat di browser dan disimpan di IndexedDB. Kunci privat
dicadangkan terenkripsi dengan frasa pemulihan (PBKDF2 + AES-GCM), sehingga perangkat baru
bisa memulihkan riwayat. Setiap anggota room menerima kunci room yang dibungkus
(ECDH + AES-GCM). Pesan, lampiran, dan kunci tidak pernah dikirim dalam bentuk terbuka ke server.

## Menguji

```bash
cd backend
./mvnw test
```

Uji end-to-end browser (Playwright) untuk chat dua akun ada di `docs/chat/chat-e2e-ssr.mjs`;
verifikasi panel admin ada di `docs/admin-verifikasi/` beserta tangkapan layarnya.

## Arsip

- `legacy-spa/` — aplikasi web statis lama (memanggil API lewat CORS). Fitur yang belum
  sempat diporting ke SSR sudah tercakup di `backend/`; folder ini disimpan hanya sebagai referensi.
- `legacy-thymeleaf/` — tampilan Thymeleaf generasi pertama dan controller lama berpackage
  `com.gakbisa` yang tidak ikut dikompilasi.