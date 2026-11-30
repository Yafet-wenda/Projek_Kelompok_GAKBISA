# 02 — Keamanan dan Autentikasi

Dokumen ini menjelaskan dua cara login yang hidup berdampingan (session untuk halaman, JWT untuk API), aturan otorisasi, dan alur akun (reset sandi, verifikasi email, pembatasan percobaan login).

## 1. Dua security filter chain

Spring Security memilih chain pertama yang cocok dengan URL. GAKBISA mendaftarkan dua chain dengan urutan eksplisit:

| Urutan | Kelas | Cocok untuk | Model sesi | Login | CSRF |
|--------|-------|-------------|------------|-------|------|
| 1 | `SecurityConfig` | `/api/**` | `STATELESS`, `NullSecurityContextRepository` | JWT Bearer | dimatikan |
| 2 | `WebSecurityConfig` | sisanya (HTML, `/web/api/**`, `/media/**`) | `IF_REQUIRED` (session) | form login `/login` | aktif (default) |

Bukti:

- Chain 1: `backend/src/main/java/com/gakbisa/backend/security/SecurityConfig.java:43-82` — `@Order(1)`, `securityMatcher("/api/**")`, `csrf.disable()` di baris 55, `STATELESS` di baris 58, `oauth2ResourceServer` di baris 74.
- Chain 2: `backend/src/main/java/com/gakbisa/backend/security/WebSecurityConfig.java:19-65` — `@Order(2)`, session `IF_REQUIRED` (baris 31), form login dengan parameter `email` dan sukses ke `/dashboard` (baris 43-44), logout menghapus `JSESSIONID` (baris 45-46).

Mengapa CSRF aman dimatikan di API? Karena API tidak memakai cookie sesi sama sekali; kredensial dikirim eksplisit di header `Authorization`. Penyerang lintas situs tidak bisa membaca/menyisipkan header itu otomatis.

## 2. JWT: pembuatan dan verifikasi

Kelas: `backend/src/main/java/com/gakbisa/backend/security/JwtConfig.java` dan `JwtService.java`.

- Algoritma: **HS256** (HMAC dengan secret simetris).
- Secret dibaca dari `gakbisa.security.jwt-secret` (env `JWT_SECRET`).
  - Kosong + profile bukan `prod` → kunci acak 32 byte, dengan peringatan log. Token hilang setiap restart (`JwtConfig.java:31-38`).
  - Kosong + profile `prod` → aplikasi **menolak start** (`JwtConfig.java:32-34`).
  - Terisi tetapi < 32 karakter → aplikasi menolak start (`JwtConfig.java:41-43`).
- Isi token sengaja minim (`JwtService.java:29-41`):
  - `iss` = `gakbisa`
  - `sub` = UUID pengguna
  - `role` = `STUDENT` / `ADMIN`
  - `iat`, `exp` = sekarang + `jwt-ttl-minutes` (default 120 menit)
- Respons login API: `{accessToken, tokenType:"Bearer", expiresIn, user}` (`backend/src/main/java/com/gakbisa/backend/controller/AuthTokenController.java:17-30`).

Saat request masuk ke `/api/**`, token diverifikasi lalu diubah menjadi `Authentication` oleh `JwtUserAuthenticationConverter`:

- `sub` harus UUID valid, kalau tidak → `InvalidBearerTokenException` (`JwtUserAuthenticationConverter.java:42-51`).
- Pengguna **dimuat ulang dari database**, bukan dipercaya dari isi token. Akun yang tidak ada atau statusnya bukan `ACTIVE` langsung ditolak (`JwtUserAuthenticationConverter.java:53-64`).
- Hasilnya di-cache 15 detik (maksimal 1000 entri) agar tidak query setiap request. Konsekuensi: perubahan role atau penangguhan akun berlaku paling lambat ~15 detik kemudian (komentar di `JwtUserAuthenticationConverter.java:18-25`).

`CurrentUser.id()` dan `CurrentUser.isAdmin()` membaca principal yang sama, sehingga controller tidak peduli apakah login lewat session atau JWT (`backend/src/main/java/com/gakbisa/backend/controller/CurrentUser.java:17-31`).

## 3. Login pengguna

### 3.1 Halaman web (session)

- Form login di `/login`, field bernama `email` dan `password`, ditangani Spring Security.
- Sukses → `/dashboard`; gagal → `/login?error` (`WebSecurityConfig.java:43-44`).
- `LoginService` memeriksa email + BCrypt, lalu memastikan status `ACTIVE` (`backend/src/main/java/com/gakbisa/backend/service/LoginService.java:30-41`). Pesan gagal untuk email tidak dikenal dan password salah **sengaja sama** agar tidak membocorkan akun mana yang ada.

### 3.2 API (JWT)

- `POST /api/auth/login` dengan JSON `{email,password}`.
- Sukses mengembalikan token; `LoginService` yang sama dipakai, jadi aturan status akun identik.

### 3.3 Registrasi

- Web: `POST /register` → `AuthService.register` → redirect `/login?registered`, lalu email verifikasi dikirim (`WebController.java:192-205`).
- API: `POST /api/register` → 201 Created (`AuthController.java:28-33`).
- Password disimpan sebagai hash BCrypt (`SecurityConfig.java:38-41`; `AuthService.java:36`).
- Email unik dijaga dua lapis: pengecekan awal + tangkapan `DataIntegrityViolationException` untuk balapan dua request bersamaan (`AuthService.java:29-46`).

### 3.4 Logout

`POST /logout` menghapus session, authentication, dan cookie `JSESSIONID` (`WebSecurityConfig.java:45-46`).

## 4. Sesi web yang selalu diperbarui

`WebSessionRefreshFilter` berjalan setelah `SecurityContextHolderFilter` (`WebSecurityConfig.java:63`).

Setiap request dengan session:

1. Memuat ulang user dari database.
2. Jika akun dihapus atau tidak `ACTIVE` → context dibersihkan dan session di-invalidate. Artinya akun yang ditangguhkan langsung terlempar keluar pada request berikutnya.
3. Jika masih aktif → principal dibuat ulang dari data terbaru dan disimpan kembali ke session. Ini mencegah hak akses lama bertahan setelah role berubah (`backend/src/main/java/com/gakbisa/backend/security/WebSessionRefreshFilter.java:24-45`).

Bandingkan dengan API: di sana pembaruan identitas memakai cache 15 detik, bukan session.

## 5. Aturan otorisasi

### API `/api/**`

| Aturan | URL |
|--------|-----|
| Publik | `OPTIONS /**`, `GET /api/health` |
| Publik | `POST /api/auth/login`, `POST /api/register` |
| Publik (GET saja) | `/api/skills`, `/api/categories`, `/api/portfolios`, `/api/portfolios/*`, `/api/users/*`, `/api/public/*` |
| ADMIN | `/api/admin/**` |
| Wajib login | sisanya, termasuk seluruh `/api/chat/**` |

Sumber: `SecurityConfig.java:60-73`.

Catatan: `DispatcherType.ASYNC` dan `ERROR` dibuka agar SSE tidak ditolak saat koneksi async selesai (`SecurityConfig.java:61-62`).

### Web

| Aturan | URL |
|--------|-----|
| Publik | `/`, `/index.html`, `/login`, `/register`, `/catalog`, `/lupa-sandi`, `/reset-sandi`, `/verifikasi-email`, `/web/api/me`, aset statis, `/media/profile/**`, `/web/portfolios/*/content` |
| Publik (POST) | `/register`, `/lupa-sandi`, `/reset-sandi` |
| ADMIN | `/admin`, `/admin/**` |
| Wajib login | sisanya, termasuk `/dashboard`, `/barter`, `/sessions`, `/chat`, `/profile`, `/portfolio`, `/notifications` |

Sumber: `WebSecurityConfig.java:32-42`.

Perhatikan: halaman `/chat` wajib login karena jalur web, tetapi data chat diambil lewat `/api/chat/**` dengan token yang diterbitkan khusus untuk halaman itu (lihat bagian 7).

## 6. Header keamanan dan CORS

- CSP dan `Referrer-Policy: strict-origin-when-cross-origin` dipasang di kedua chain (`SecurityConfig.java:50-54`, `WebSecurityConfig.java:26-30`).
- CORS hanya untuk `/api/**`, origin dari `CORS_ALLOWED_ORIGINS` (dipisah koma), metode GET/POST/PUT/PATCH/DELETE/OPTIONS, header `Authorization`, `Content-Type`, `Accept`, `allowCredentials=false` (`SecurityConfig.java:84-100`).
- Karena `allowCredentials=false`, klien lintas origin memakai Bearer token, bukan cookie.

## 7. Token untuk halaman chat

Halaman `/chat` dirender dengan session, tetapi JavaScript-nya memanggil API stateless. Jembatannya:

- Saat merender `/chat`, server menerbitkan JWT baru untuk user yang sedang login dan menaruhnya di atribut `chatToken` (`WebController.java:580-586`).
- Token itu dipakai JS untuk memanggil `/api/chat/**` dan membuka SSE.
- Konsekuensi keamanan: token tidak disimpan di cookie dan umurnya mengikuti TTL JWT (default 2 jam). Jika halaman dibiarkan terbuka lebih lama, API akan menolak dan pengguna perlu memuat ulang halaman untuk mendapatkan token baru.

## 8. Pembatasan percobaan (rate limit)

`ApiRateLimitFilter` adalah `OncePerRequestFilter` dengan `@Order(1)` (`backend/src/main/java/com/gakbisa/backend/security/ApiRateLimitFilter.java:18-41`):

| Sasaran | Batas | Jendela |
|---------|-------|---------|
| `POST /api/auth/login` | 10 percobaan | 60 detik |
| GET endpoint publik tertentu (`/api/health`, `/api/public/landing-stats`, `/api/skills`, `/api/categories`, `/api/portfolios`, `/api/portfolios/{id}`, `/api/users/{id}`) | 120 permintaan | 60 detik |

- Kunci pembatas adalah alamat klien: `X-Forwarded-For` pertama bila ada, kalau tidak `remoteAddr` (`ApiRateLimitFilter.java:67-73`).
- Saat terlampaui: HTTP **429** + header `Retry-After: 60` + body JSON (`ApiRateLimitFilter.java:75-80`).
- Penyimpanan berupa peta di memori proses. Kalau aplikasi dijalankan lebih dari satu instance, batas menjadi per-instance, bukan global.

## 9. Reset sandi dan verifikasi email

Kelas: `backend/src/main/java/com/gakbisa/backend/service/AccountSecurityService.java`.

Prinsip:

- Token dibuat acak 32 byte, dikirim mentah lewat tautan email, tetapi **yang disimpan di database hanya hash SHA-256** (`AccountSecurityService.java:132-143`). Bocornya database tidak langsung memberi token yang bisa dipakai.
- Token sekali pakai: saat dipakai, `used_at` diisi (`AccountSecurityService.java:145-155`).
- Masa berlaku: reset sandi **30 menit**, verifikasi email **24 jam** (`AccountSecurityService.java:31-32`).
- Permintaan reset **selalu terlihat berhasil**, baik email terdaftar maupun tidak, agar tidak bisa dipakai menebak email terdaftar (`AccountSecurityService.java:51-71`).
- Token baru tidak dikirim jika masih ada token aktif untuk tujuan yang sama, untuk mencegah spam email (`recentTokenExists`, baris 128-130).
- Setelah reset sandi berhasil, semua token reset milik user dihapus (`AccountSecurityService.java:86`).
- Email dikirim lewat `MailService`. Bila SMTP belum dikonfigurasi, email ditulis ke folder outbox `target/dev-mail` agar alur tetap bisa diuji (`backend/src/main/java/com/gakbisa/backend/service/MailService.java:47-81`).

Rute web terkait: `/lupa-sandi` (GET/POST), `/reset-sandi` (GET/POST), `/verifikasi-email` (GET), `/verifikasi-email/kirim-ulang` (POST) — lihat `AccountSecurityController`.

## 10. Integrasi Supabase Auth (opsional)

Ada dua endpoint tambahan, `POST /api/supabase/signup` dan `/api/supabase/signin`, yang memanggil `SupabaseAuthService` (`AuthController.java:35-45`). Ini **bukan** jalur utama login aplikasi: token yang dipakai `/api/**` tetap JWT terbitan `JwtService`. Endpoint Supabase ini meneruskan operasi ke Supabase Auth dan mengembalikan hasilnya; jangan tertukar dengan login BCrypt lokal.

## 11. Ringkasan "siapa boleh apa"

- Tamu: landing, katalog, profil publik, portofolio publik, registrasi, lupa sandi.
- Mahasiswa login: semua fitur belajar (matching, barter, sesi, chat, portofolio, notifikasi) dan hanya data miliknya/partisipasinya.
- Admin: seluruh `/admin/**` dan `/api/admin/**`, termasuk review laporan, kelola kategori/skill, ubah status akun. Admin juga boleh melihat portofolio privat lewat aturan di `PortfolioService.requireVisible` (`backend/src/main/java/com/gakbisa/backend/service/PortfolioService.java:95-103`).
- Kepemilikan tetap dicek di service, bukan hanya di URL. Contoh: barter hanya bisa dilihat dua peserta (`WebController.java:270-285`), notifikasi hanya milik penerima (`NotificationService.markRead`, `backend/src/main/java/com/gakbisa/backend/service/NotificationService.java:43-52`).