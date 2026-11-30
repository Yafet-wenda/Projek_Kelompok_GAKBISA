# 07 — Peta Endpoint (Halaman Web, API JWT, API Sesi)

Dokumen ini adalah "peta jalan" aplikasi: daftar semua URL yang bisa dipanggil, ke controller mana,
butuh login atau tidak, dan butuh role apa. Semua path di bawah diverifikasi dari anotasi
`@GetMapping` / `@PostMapping` / `@PutMapping` / `@DeleteMapping` di package
`backend/src/main/java/com/gakbisa/backend/controller/`.

Baca dulu [01-arsitektur-dan-alur.md](01-arsitektur-dan-alur.md) bagian "tiga jalur request"
supaya paham kenapa ada tiga kelompok URL.

---

## 1. Tiga zona URL

| Zona | Pola path | Keamanan | Dipakai oleh |
|---|---|---|---|
| **Halaman SSR** | `/`, `/dashboard`, `/barter`, ... | Spring Session (cookie `JSESSIONID`), CSRF aktif | Browser yang render HTML Thymeleaf |
| **API JWT** | `/api/**` | Stateless, header `Authorization: Bearer <JWT>`, CSRF mati | `chat.js`, aplikasi/klien eksternal, curl |
| **API Sesi (web)** | `/web/api/**`, `/web/portfolios/**` | Session yang sama dengan halaman SSR | JavaScript di dalam halaman Thymeleaf |

Aturan pembagiannya sederhana:

- **`/api/**`** → `SecurityConfig` (`@Order(1)`). Tidak pernah memakai cookie; setiap request harus
  membawa JWT. Karena stateless, login sukses tidak membuat sesi.
- **Sisanya** → `WebSecurityConfig` (`@Order(2)`). Memakai sesi; form login menulis `JSESSIONID`;
  semua POST dari browser wajib menyertakan token CSRF.
- **`/web/api/**`** adalah "jembatan" untuk JS di halaman SSR. Contoh: notifikasi dan meeting butuh
  data JSON, tetapi JS-nya tidak memegang JWT — cukup menumpang cookie sesi.

> Konsekuensi yang sering bikin bingung: `GET /api/me` butuh JWT, sedangkan `GET /web/api/me`
> cukup cookie. Keduanya mengembalikan data user yang sama.

Legenda kolom **Akses**:

| Simbol | Arti |
|---|---|
| 🌐 | Publik (tanpa login) |
| 👤 | Perlu login (JWT di `/api/**`, sesi di halaman/`/web/**`) |
| 🛡 | Perlu role `ADMIN` |
| — | Ditangani Spring Security, bukan controller |

---

## 2. Halaman SSR (Thymeleaf + sesi)

Semua ada di `WebController.java` kecuali disebut lain. View yang dikembalikan adalah nama template
di `src/main/resources/templates/`.

### 2.1 Halaman publik

| Method | Path | Akses | Fungsi |
|---|---|---|---|
| GET | `/` | 🌐 | Landing page + statistik publik |
| GET | `/index.html` | 🌐 | Alias landing (redirect/forward) |
| GET | `/login` | 🌐 | Form login (parameter username = `email`) |
| POST | `/login` | — | Diproses Spring Security (`usernameParameter("email")`), sukses → `/dashboard` |
| GET | `/register` | 🌐 | Form registrasi |
| POST | `/register` | 🌐 | Buat akun `STUDENT`, lalu redirect ke login |
| GET | `/catalog` | 🌐 | Katalog skill publik |
| GET | `/lupa-sandi` | 🌐 | Form "lupa sandi" (`AccountSecurityController`) |
| POST | `/lupa-sandi` | 🌐 | Kirim tautan reset (selalu jawaban netral) |
| GET | `/reset-sandi` | 🌐 | Form reset dengan token |
| POST | `/reset-sandi` | 🌐 | Simpan sandi baru |
| GET | `/verifikasi-email` | 🌐 | Verifikasi email lewat token di query |
| POST | `/verifikasi-email/kirim-ulang` | 🌐 | Kirim ulang email verifikasi |
| GET | `/access-denied` | 🌐 | Halaman 403 |
| POST | `/logout` | — | Diproses Spring Security, hapus sesi + cookie `JSESSIONID` |

Catatan: `/login` dan `/logout` **bukan** method controller. Itu `formLogin()` dan `logout()` di
[WebSecurityConfig.java](../../backend/src/main/java/com/gakbisa/backend/security/WebSecurityConfig.java).

### 2.2 Halaman user (perlu login)

| Method | Path | Fungsi |
|---|---|---|
| GET | `/dashboard` | Ringkasan profil, kelengkapan, aktivitas |
| GET | `/matching` | Rekomendasi partner |
| GET | `/barter` | Daftar barter masuk/keluar |
| GET | `/barter/{id}` | Detail barter |
| GET | `/barter/request/{id}` | Form ajukan barter ke user `{id}` |
| POST | `/barter/request/{id}` | Simpan barter baru |
| POST | `/barter/{id}/accept` | Terima barter |
| POST | `/barter/{id}/reject` | Tolak barter |
| POST | `/barter/{id}/cancel` | Batalkan barter |
| GET | `/sessions` | Daftar sesi belajar |
| GET | `/sessions/{id}` | Detail sesi + tautan Jitsi |
| POST | `/sessions/create/{barterId}` | Jadwalkan sesi dari barter `ACCEPTED` |
| POST | `/sessions/{id}/reschedule` | Ubah jadwal |
| POST | `/sessions/{id}/start` | Mulai sesi |
| POST | `/sessions/{id}/complete` | Selesaikan sesi |
| POST | `/sessions/{id}/cancel` | Batalkan sesi |
| POST | `/reviews/session/{id}` | Kirim ulasan untuk sesi selesai |
| GET | `/portfolio` | Portofolio milik sendiri |
| GET | `/portfolio/user/{id}` | Portofolio user lain |
| GET | `/portfolio/upload` | Form unggah portofolio |
| POST | `/portfolio/upload` | Simpan portofolio (multipart) |
| GET | `/portfolio/{id}/edit` | Form edit portofolio |
| POST | `/portfolio/{id}/edit` | Simpan perubahan |
| POST | `/portfolio/{id}/delete` | Hapus portofolio |
| GET | `/notifications` | Halaman notifikasi |
| POST | `/notifications/{id}/read` | Tandai satu sudah dibaca |
| POST | `/notifications/read-all` | Tandai semua sudah dibaca |
| GET | `/chat` | Halaman chat E2EE; server menyisipkan `chatToken` (JWT) ke model |
| GET | `/profile` | Profil sendiri |
| GET | `/profile/{id}` | Profil publik user lain |
| GET | `/profile/skills` | Form kelola skill |
| POST | `/profile/skills` | Tambah skill |
| POST | `/profile/skills/{id}/delete` | Hapus skill |
| GET | `/profile/edit` | Form edit profil |
| POST | `/profile/edit` | Simpan profil |
| POST | `/reports` | Laporkan user/konten |

Detail penting `/chat` ([WebController.java:580](../../backend/src/main/java/com/gakbisa/backend/controller/WebController.java#L580)):
halaman ini menerbitkan JWT baru (`jwtService.issue(viewer())`) dan menaruhnya di atribut
`chatToken`. `chat.js` memakai token itu untuk memanggil seluruh `/api/chat/**`, karena halaman
SSR dan API JWT adalah dua dunia terpisah.

### 2.3 Halaman admin

Semua di bawah ini dijaga `.requestMatchers("/admin", "/admin/**").hasRole("ADMIN")`.

| Method | Path | Fungsi |
|---|---|---|
| GET | `/admin`, `/admin/dashboard` | Ringkasan admin |
| GET | `/admin/users` | Daftar user |
| GET | `/admin/users/new` | Form user baru |
| POST | `/admin/users` | Buat user |
| GET | `/admin/users/{id}` | Detail user |
| POST | `/admin/users/{id}` | Simpan perubahan user |
| POST | `/admin/users/{id}/delete` | Hapus user |
| POST | `/admin/users/{id}/suspend` | Suspend user |
| POST | `/admin/users/{id}/activate` | Aktifkan kembali |
| POST | `/admin/users/bulk` | Aksi massal |
| GET | `/admin/reports` | Daftar laporan |
| POST | `/admin/reports/{id}/review` | Tinjau laporan |
| POST | `/admin/reports/bulk` | Aksi massal laporan |
| GET | `/admin/categories` | Daftar kategori |
| POST | `/admin/categories` | Tambah kategori |
| POST | `/admin/categories/{id}/edit` | Ubah kategori |
| POST | `/admin/categories/{id}/delete` | Hapus kategori |
| POST | `/admin/categories/{id}/skills` | Tambah skill ke kategori |
| POST | `/admin/skills/{id}/edit` | Ubah skill |
| POST | `/admin/skills/{id}/delete` | Hapus skill |

---

## 3. API `/api/**` (JWT)

Base URL: `http://localhost:8080`. Setiap response error memakai format JSON dari
`ApiExceptionHandler` (lihat [01](01-arsitektur-dan-alur.md#6-penanganan-error)).

### 3.1 Publik (tanpa JWT)

| Method | Path | Controller | Keterangan |
|---|---|---|---|
| GET | `/api/health` | `AuthTokenController` | `{"status":"ok"}`, untuk cek server hidup |
| POST | `/api/auth/login` | `AuthTokenController` | Body `{"email","password"}` → `accessToken`, `tokenType`, `expiresIn`, `user` |
| POST | `/api/register` | `AuthController` | Body `RegisterRequest`, balas **201** `UserDto` |
| POST | `/api/supabase/signup` | `AuthController` | Query param `email`, `password` (bukan body) |
| POST | `/api/supabase/signin` | `AuthController` | Query param `email`, `password`; balas token Supabase (string) |
| GET | `/api/skills` | `SkillsController` | Daftar skill katalog |
| GET | `/api/categories` | `SkillsController` | Daftar kategori |
| GET | `/api/portfolios` | `PortfolioController` | Portofolio publik |
| GET | `/api/portfolios/{id}` | `PortfolioController` | Detail metadata portofolio |
| GET | `/api/users/{id}` | `PublicProfileController` | Profil publik user |
| GET | `/api/public/landing-stats` | `PublicStatsController` | Statistik landing page |

**Jebakan wildcard:** aturan publik memakai `/api/portfolios/*` dan `/api/users/*` dengan `*` =
**satu segmen path**. Jadi `GET /api/portfolios/{id}/content` dan
`GET /api/portfolios/user/{userId}` **tidak** publik — keduanya butuh JWT.

### 3.2 Login user

#### Akun & profil

| Method | Path | Controller | Body / catatan |
|---|---|---|---|
| GET | `/api/me` | `AuthController` | User yang sedang login |
| PUT | `/api/me` | `MeController` | Perbarui profil |
| POST | `/api/me/avatar` | `MeController` | Multipart `file` (gambar profil) |
| POST | `/api/me/banner` | `MeController` | Multipart `file` (banner profil) |

#### Skill milik sendiri

| Method | Path | Controller |
|---|---|---|
| GET | `/api/me/skills` | `SkillsController` |
| POST | `/api/me/skills` | `SkillsController` |
| DELETE | `/api/me/skills/{id}` | `SkillsController` |

#### Dashboard & matching

| Method | Path | Controller | Catatan |
|---|---|---|---|
| GET | `/api/dashboard` | `DashboardController` | Ringkasan dashboard |
| GET | `/api/matching/candidates` | `MatchingController` | Query `limit` (default 10); skor dari `MatchingService` |

#### Barter

| Method | Path | Controller | Catatan |
|---|---|---|---|
| POST | `/api/barter` | `BarterController` | Ajukan barter |
| GET | `/api/barter/inbox` | `BarterController` | Barter yang masuk |
| GET | `/api/barter/outbox` | `BarterController` | Barter yang keluar |
| POST | `/api/barter/{id}/respond` | `BarterController` | Terima/tolak |
| POST | `/api/barter/{id}/cancel` | `BarterController` | Batalkan |
| GET | `/api/barter/{id}` | `BarterController` | Detail |

#### Sesi belajar

| Method | Path | Controller | Catatan |
|---|---|---|---|
| POST | `/api/sessions` | `SessionController` | Jadwalkan sesi |
| GET | `/api/sessions` | `SessionController` | Daftar sesi user |
| GET | `/api/sessions/{id}` | `SessionController` | Detail sesi |
| POST | `/api/sessions/{id}/status` | `SessionController` | Ubah status (mulai/selesai/batal) |
| GET | `/api/sessions/{id}/meeting` | `MeetingController` | Tautan Jitsi + info akses |

#### Ulasan & reputasi

| Method | Path | Controller |
|---|---|---|
| POST | `/api/reviews` | `ReviewController` |
| GET | `/api/reviews/mine` | `ReviewController` |
| GET | `/api/reviews/user/{userId}` | `ReviewController` |
| GET | `/api/reviews/user/{userId}/reputation` | `ReviewController` |

#### Notifikasi

| Method | Path | Controller |
|---|---|---|
| GET | `/api/notifications` | `NotificationController` |
| GET | `/api/notifications/unread-count` | `NotificationController` |
| POST | `/api/notifications/{id}/read` | `NotificationController` |
| POST | `/api/notifications/read-all` | `NotificationController` |

#### Portofolio

| Method | Path | Controller | Catatan |
|---|---|---|---|
| GET | `/api/portfolios` | `PortfolioController` | Milik sendiri/daftar |
| GET | `/api/portfolios/user/{userId}` | `PortfolioController` | Portofolio user lain |
| POST | `/api/portfolios` | `PortfolioController` | Multipart (metadata + `file`) |
| GET | `/api/portfolios/{id}` | `PortfolioController` | Metadata |
| GET | `/api/portfolios/{id}/content` | `PortfolioController` | Byte file |
| GET | `/api/portfolios/{id}/access-url` | `PortfolioController` | URL akses sementara |
| DELETE | `/api/portfolios/{id}` | `PortfolioController` | Hapus |
| PUT | `/api/portfolios/{id}` | `PortfolioController` | Ubah metadata |

#### Laporan

| Method | Path | Controller |
|---|---|---|
| POST | `/api/reports` | `ReportAdminController` |

#### Chat E2EE

Semua butuh JWT. Isi pesan **selalu** ciphertext — server tidak pernah bisa membacanya
(detail di [04-chat-e2ee.md](04-chat-e2ee.md)).

| Method | Path | Controller | Catatan |
|---|---|---|---|
| GET | `/api/chat/events` | `ChatController` | SSE penanda perubahan ruang |
| POST | `/api/chat/keys` | `ChatController` | Publikasikan public key identitas |
| GET | `/api/chat/keys/me` | `ChatController` | Public key sendiri (204 bila belum ada) |
| GET | `/api/chat/keys/users/{userId}` | `ChatController` | Public key lawan bicara |
| POST | `/api/chat/rooms/direct` | `ChatController` | Buat/gunakan ruang 1-on-1 |
| POST | `/api/chat/rooms/group` | `ChatController` | Buat ruang grup (1–99 anggota) |
| GET | `/api/chat/rooms` | `ChatController` | Daftar ruang + unread |
| GET | `/api/chat/rooms/{roomId}` | `ChatController` | Detail ruang |
| PUT | `/api/chat/rooms/{roomId}/keys` | `ChatController` | Rotasi room key (versi baru) |
| POST | `/api/chat/rooms/{roomId}/members` | `ChatController` | Tambah anggota (memicu rotasi) |
| POST | `/api/chat/rooms/{roomId}/members/{userId}/remove` | `ChatController` | Keluarkan anggota (memicu rotasi) |
| POST | `/api/chat/rooms/{roomId}/leave` | `ChatController` | Keluar ruang |
| GET | `/api/chat/rooms/{roomId}/messages` | `ChatController` | Riwayat (paginasi, maks 100) |
| POST | `/api/chat/rooms/{roomId}/messages` | `ChatController` | Kirim pesan terenkripsi |
| PUT | `/api/chat/rooms/{roomId}/messages/{messageId}` | `ChatController` | Edit pesan |
| DELETE | `/api/chat/rooms/{roomId}/messages/{messageId}` | `ChatController` | Hapus pesan |
| POST | `/api/chat/rooms/{roomId}/read` | `ChatController` | Tandai ruang sudah dibaca |

Catatan SSE: `EventSource` browser tidak bisa mengirim header `Authorization`, jadi `chat.js`
membuka aliran ini dengan `fetch()` + Bearer lalu membaca stream-nya secara manual
(`chat.js:881`). Server mengizinkan `DispatcherType.ASYNC` di filter chain `/api/**` agar
koneksi tidak ditolak saat stream selesai.

### 3.3 Admin API

| Method | Path | Controller | Fungsi |
|---|---|---|---|
| POST | `/api/reports` | `ReportAdminController` | (juga dipakai user) kirim laporan |
| GET | `/api/admin/reports` | `ReportAdminController` | Daftar laporan |
| GET | `/api/admin/reports/page` | `ReportAdminController` | Daftar laporan berhalaman |
| POST | `/api/admin/reports/{id}/review` | `ReportAdminController` | Tinjau laporan |
| GET | `/api/admin/users` | `ReportAdminController` | Daftar user |
| GET | `/api/admin/users/page` | `ReportAdminController` | Daftar user berhalaman |
| POST | `/api/admin/users/{id}/status` | `ReportAdminController` | Ubah status user |
| GET | `/api/admin/summary` | `ReportAdminController` | Ringkasan statistik |
| GET | `/api/admin/categories` | `ReportAdminController` | Daftar kategori |
| POST | `/api/admin/categories` | `ReportAdminController` | Tambah kategori |
| POST | `/api/admin/skills` | `ReportAdminController` | Tambah skill |

Perhatikan: `GET /api/admin/categories` dan `POST /api/admin/categories` memakai path sama,
dibedakan method. Ini pola REST normal, bukan duplikasi.

---

## 4. API sesi untuk halaman web (`/web/**`)

| Method | Path | Akses | Controller | Fungsi |
|---|---|---|---|---|
| GET | `/web/api/me` | 🌐 | `WebDataController` | `{"login":false}` bila belum login, atau `UserDto` |
| GET | `/web/api/notifications` | 👤 | `WebDataController` | Notifikasi untuk dropdown di navbar |
| GET | `/web/api/sessions/{id}/meeting` | 👤 | `WebDataController` | Info meeting Jitsi (`Cache-Control: no-store`) |
| GET | `/web/portfolios/{id}/content` | 🌐 | `WebDataController` | Byte file portofolio untuk `<img>`/`<video>` |

`/web/portfolios/{id}/content` sengaja publik agar bisa dipakai langsung sebagai `src` di HTML.
Namun controller tetap mengirim `viewerId` (null untuk tamu) ke `PortfolioService.content(...)`,
jadi aturan visibilitas portofolio tetap berlaku di service.

---

## 5. Contoh memakai API JWT

### 5.1 Login lalu panggil endpoint

```bash
# 1) Login, simpan token ke variabel shell
TOKEN=$(curl -s -X POST http://localhost:8080/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"rahasia"}' | jq -r .accessToken)

# 2) Pakai token
curl -s http://localhost:8080/api/me -H "Authorization: Bearer $TOKEN"
```

Di PowerShell:

```powershell
$r = Invoke-RestMethod -Method Post http://localhost:8080/api/auth/login `
  -ContentType "application/json" `
  -Body '{"email":"user@example.com","password":"rahasia"}'
Invoke-RestMethod http://localhost:8080/api/me `
  -Headers @{ Authorization = "Bearer $($r.accessToken)" }
```

### 5.2 Status yang sering muncul

| Status | Arti praktis |
|---|---|
| 200 | Sukses |
| 201 | Resource dibuat (`/api/register`, `/api/chat/rooms/direct`, kirim pesan) |
| 204 | Sukses tanpa body (`GET /api/chat/keys/me` bila belum punya key) |
| 400 | Validasi body gagal / payload chat tidak valid |
| 401 | JWT tidak ada, kedaluwarsa, atau user tidak lagi `ACTIVE` |
| 403 | Login tapi bukan pemilik resource, atau bukan `ADMIN` |
| 404 | Resource tidak ada (atau disembunyikan demi privasi) |
| 409 | Konflik aturan bisnis (mis. transisi status tidak sah, ulasan ganda) |
| 429 | Rate limit (`/api/auth/login` 10×/60 detik) |

### 5.3 Kesalahan umum

1. **Memakai cookie untuk `/api/**`** → selalu 401. `/api/**` hanya membaca Bearer.
2. **Memakai JWT untuk halaman SSR** → halaman tetap menganggap Anda tamu. Halaman memakai sesi.
3. **Lupa bahwa `POST /api/supabase/signin` memakai query param**, bukan JSON body.
4. **Mengira semua `/api/portfolios/**` publik** → hanya `GET /api/portfolios` dan
   `GET /api/portfolios/{id}` yang publik.
5. **Menembak `/api/chat/events` dengan `EventSource`** → 401. Harus `fetch` + Bearer.

---

## 6. Cara membaca controller dengan cepat

Kalau Anda ingin menambah endpoint baru, urutannya:

1. Tentukan zona: halaman SSR (butuh view + CSRF) atau API JWT (stateless).
2. Taruh method di controller yang sesuai folder `controller/`, atau buat controller baru dengan
   `@RequestMapping` yang tidak menabrak path yang ada.
3. Kalau path di `/api/**`, pastikan aturan otorisasi di `SecurityConfig` sudah cocok (publik,
   login, atau admin). Default-nya `anyRequest().authenticated()`.
4. Kalau path di halaman SSR, cek juga `WebSecurityConfig` — default-nya juga harus login,
   kecuali ditambahkan ke daftar `permitAll`.
5. Tambahkan ke dokumen ini supaya peta tetap akurat.

---

## 7. Pertanyaan untuk menguji pemahaman

1. Kenapa `GET /api/me` dan `GET /web/api/me` sama-sama ada? Apa bedanya dari sisi autentikasi?
2. Mengapa `/api/chat/events` tidak bisa dibuka dengan `new EventSource(...)`?
3. Endpoint mana yang boleh diakses tamu di `/api/**`? Sebutkan minimal lima.
4. Kalau Anda menambah `GET /api/portfolios/{id}/download`, apakah otomatis publik? Jelaskan
   berdasarkan pola wildcard di `SecurityConfig`.
5. Halaman `/chat` mengirim JWT ke browser. Mengapa desainnya begitu, bukan memakai sesi saja
   untuk memanggil `/api/chat/**`?
6. Apa perbedaan `POST /admin/reports/{id}/review` (SSR) dan
   `POST /api/admin/reports/{id}/review` (API JWT)?
