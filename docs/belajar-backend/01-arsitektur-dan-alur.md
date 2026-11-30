# 01 — Arsitektur dan Alur Request

## 1. Bentuk aplikasi

GAKBISA backend adalah **satu aplikasi monolit Spring Boot** yang melayani tiga hal sekaligus:

1. Halaman HTML yang dirender server (Thymeleaf) — untuk pengguna yang login lewat form.
2. REST API JSON dengan token JWT — untuk klien stateless (dipakai juga oleh halaman chat).
3. Server-Sent Events (SSE) — kanal notifikasi real-time chat.

Tidak ada pemisahan service/microservice. Semua fitur berada di satu proses, satu database, satu build.

Bukti konfigurasi build:

- Parent Spring Boot 4.1.2 dan Java 25: `backend/pom.xml:7-22`.
- Thymeleaf, Security, JPA, Validation, Mail, Flyway, PostgreSQL, OAuth2 Resource Server (untuk JWT HS256): `backend/pom.xml:31-83`.
- Saat build, isi `../frontend/css` dan `../frontend/images` disalin ke classpath `static/`: `backend/pom.xml:108-122`. Artinya CSS/gambar tidak disimpan di `backend/src/main/resources/static` (kecuali yang memang ada di sana), melainkan di folder `frontend/` di root repo.

## 2. Lapisan kode

Struktur paket di `backend/src/main/java/com/gakbisa/backend/`:

```
controller/   → menerima HTTP, memanggil service, menyiapkan model/DTO
service/      → aturan bisnis, transaksi, validasi lintas-entitas
repository/   → Spring Data JPA (query ke PostgreSQL)
domain/       → entity JPA + enum status (BarterStatus, SessionStatus, dll.)
dto/          → bentuk data untuk request/response JSON dan form
security/     → filter chain, JWT, user details, rate limit
config/       → properti, exception handler, seed data, konfigurasi storage
view/         → helper label bahasa Indonesia untuk template
```

Aliran umum satu request:

```
HTTP request
   │
   ├─ Filter keamanan (rate limit → JWT/session → otorisasi)
   │
   ├─ Controller  ──validasi bentuk input (Bean Validation / manual)──┐
   │                                                                  │
   ├─ Service  ──aturan bisnis + @Transactional──> Repository ──> PostgreSQL
   │                                                                  │
   └─ Response: HTML (Thymeleaf) / JSON / SSE  <── DTO atau entity ───┘
```

Aturan praktis yang konsisten di repo ini:

- Controller **tidak** menyimpan aturan bisnis rumit. Contoh: validasi "barter hanya boleh ke skill yang memang ditawarkan target" ada di `BarterService.send` (`backend/src/main/java/com/gakbisa/backend/service/BarterService.java:49-87`), bukan di controller.
- Service melempar exception domain (`ValidationException`, `ForbiddenException`, `NotFoundException`, `UnauthorizedException`) dari `config/AppExceptions.java`. Handler global mengubahnya menjadi HTTP status + ProblemDetail.
- Entity tidak dikirim mentah ke klien API jika bentuknya berisiko (misalnya `User` menyimpan `passwordHash`); controller memakai DTO seperti `UserDto`.

## 3. Tiga jalur request

### 3.1 Jalur HTML (session login)

Dipakai untuk hampir semua halaman: `/dashboard`, `/barter`, `/sessions`, `/profile`, `/portfolio`, `/notifications`, `/admin/**`, dan `/chat`.

- Controller: `WebController` (`backend/src/main/java/com/gakbisa/backend/controller/WebController.java`).
- Autentikasi: form login `/login` (parameter `email`) → session HTTP. Sukses diarahkan ke `/dashboard` (`backend/src/main/java/com/gakbisa/backend/security/WebSecurityConfig.java:44`).
- Otorisasi: aturan URL di `WebSecurityConfig`; `/admin/**` wajib role ADMIN (`WebSecurityConfig.java:41`).
- Data untuk template disiapkan sebagai atribut `Model`, contoh dashboard menghitung statistik dan completion profil di `WebController.java:214-245`.
- Aksi form memakai POST + redirect (pola Post/Redirect/Get). Kegagalan bisnis diubah menjadi flash message, bukan stack trace: helper `formAction` di `WebController.java:1028-1038`.

### 3.2 Jalur REST `/api/**` (JWT, stateless)

Dipakai untuk API umum dan seluruh fitur chat.

- Security chain pertama, hanya mencocokkan `/api/**` (`backend/src/main/java/com/gakbisa/backend/security/SecurityConfig.java:44-49`).
- Tidak memakai session (`STATELESS`, `NullSecurityContextRepository`) dan CSRF dimatikan karena tidak ada cookie sesi (`SecurityConfig.java:55-62`).
- Klien mengirim `Authorization: Bearer <JWT>`.
- Endpoint publik dibuka eksplisit (health, login, register, GET katalog/publik) di `SecurityConfig.java:63-72`.
- `/api/chat/**` memakai jalur ini, dengan token yang diterbitkan saat halaman `/chat` dibuka (lihat 3.4).

### 3.3 Jalur data untuk halaman `/web/api/**` dan `/web/portfolios/**`

Halaman Thymeleaf kadang perlu data yang tidak dirender saat HTML dibuat (misalnya status login ringan, notifikasi, akses meeting). Jalur ini memakai **session**, bukan JWT:

- `WebDataController` (`backend/src/main/java/com/gakbisa/backend/controller/WebDataController.java`).
- `GET /web/api/me` mengembalikan `{login:false}` bila belum login, atau data pengguna bila sudah (`WebDataController.java:39-45`).
- `GET /web/api/sessions/{id}/meeting` mengembalikan akses meeting dengan header `Cache-Control: no-store` (`WebDataController.java:52-56`).
- `GET /web/portfolios/{id}/content` mengalirkan isi portofolio; untuk portofolio privat hanya pemilik/admin yang lolos (lewat `PortfolioService.content`).

### 3.4 SSE chat

- `GET /api/chat/events` membuka koneksi SSE (`backend/src/main/java/com/gakbisa/backend/controller/ChatController.java:29`).
- Server menyimpan emitter per user di `ChatEventBroker` (`backend/src/main/java/com/gakbisa/backend/service/ChatEventBroker.java:29-55`).
- Notifikasi dikirim **setelah transaksi commit**, bukan di tengah transaksi (`ChatService.publishAfterCommit`, `backend/src/main/java/com/gakbisa/backend/service/ChatService.java:389-400`). Ini mencegah klien menerima pesan yang ternyata gagal disimpan.

## 4. Urutan startup yang penting

Saat `spring-boot:run` dijalankan, hal-hal berikut terjadi berurutan secara konsep:

1. **Dotenv dimuat lebih dulu.** `DotenvInitializer` membaca berkas env (default `.env`, atau `GAKBISA_ENV`) dan menaruh nilainya sebagai *system property* (`backend/src/main/java/com/gakbisa/backend/config/DotenvInitializer.java:17-29`). Alasannya: IDE yang menjalankan `main` langsung tetap mendapat kredensial tanpa `start.ps1`.
   - Komentar di kode menegaskan berkas yang dibaca harus sama dengan yang dipilih `start.ps1`; kalau tidak, mode Supabase bisa tertimpa `.env` lokal (`DotenvInitializer.java:14-18`).
2. **Konfigurasi Spring dimuat** dari `application.yml`, termasuk `spring.config.import: optional:file:${GAKBISA_ENV:.env}`.
3. **Flyway memigrasikan skema** (V1–V6) sebelum JPA dipakai. Validasi migrasi aktif di `application-prod.yml` (`validate-on-migrate: true`).
4. **JPA memvalidasi entity terhadap tabel** (`ddl-auto: validate`). Jika entity dan migrasi tidak cocok, aplikasi gagal start — ini disengaja agar skema tidak "diperbaiki diam-diam".
5. **Seed data** dijalankan `SeedDataRunner` (kategori/skill awal dan akun admin root, jika belum ada).
6. **Server mendengarkan port 8080** (`server.port` di `application.yml`).

## 5. Konfigurasi environment (nama variabel saja)

Konfigurasi utama ada di `backend/src/main/resources/application.yml`. Variabel yang dibaca dari env:

| Kelompok | Variabel | Dipakai untuk |
|----------|----------|---------------|
| Database | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`, `DB_SSL_MODE` | URL JDBC PostgreSQL + `sslmode` (`application.yml:9-15`) |
| JWT | `JWT_SECRET`, `JWT_TTL_MINUTES` | tanda tangan HS256 dan umur token (`application.yml:38-43`) |
| CORS | `CORS_ALLOWED_ORIGINS` | origin frontend yang boleh memanggil API (`application.yml:45`) |
| Storage | `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `STORAGE_BUCKET`, `MAX_FILE_SIZE_BYTES`, `ALLOWED_MIME_TYPES` | bucket portofolio dan batas unggah (`application.yml:46-51`) |
| Mail | `SPRING_MAIL_*`, `MAIL_FROM`, `APP_BASE_URL`, `MAIL_OUTBOX_DIR` | email reset/verifikasi (`application.yml:52-57`) |
| Root admin | `ROOT_ADMIN_EMAIL`, `ROOT_ADMIN_PASSWORD` | akun admin awal oleh seeder (`application.yml:58-61`) |
| Lain | `GAKBISA_ENV` | memilih berkas env (`.env` / `.env.supabase`) |

Detail penting:

- `JWT_SECRET` kosong berarti aplikasi membuat kunci acak setiap start. Akibatnya semua token lama tidak berlaku setelah restart — hanya cocok untuk development (`application.yml:40-42`).
- Batas multipart HTTP adalah 55 MB per file / 60 MB per request (`application.yml:30-33`), sedangkan batas khusus portofolio adalah 50 MB (`MAX_FILE_SIZE_BYTES`).

Catatan keamanan:

- Nilai rahasia **tidak** ditulis di repo/dokumen. Berkas `.env*` tidak boleh di-commit.
- `start.ps1` sengaja hanya membaca key yang dibutuhkan dan tidak mencetak nilainya ke layar (`backend/start.ps1:20-27`).

## 6. Penanganan error

- Exception domain → `GlobalExceptionHandler` memetakan ke status HTTP yang tepat dan `ProblemDetail` untuk API (`backend/src/main/java/com/gakbisa/backend/config/GlobalExceptionHandler.java`).
- Untuk halaman web, kegagalan form ditangkap di controller dan diubah menjadi pesan ramah (`formAction`).
- Untuk endpoint `/web/api/**`, `JsonSecurityErrors` membuat respons error berbentuk JSON, bukan redirect HTML ke halaman login.
- Halaman error HTML memakai template `error` milik aplikasi (bukan Whitelabel Spring).

## 7. Contoh menelusuri satu fitur

Ambil contoh "kirim permintaan barter" dari halaman web:

1. Form POST ke `/barter/request/{id}` → `WebController.sendBarter` (`WebController.java:301-324`).
2. Controller memvalidasi field wajib dan memanggil `BarterService.send` (`BarterService.java:49`).
3. Service memeriksa: bukan ke diri sendiri, skill milik pengirim, target benar-benar menawarkan skill yang diminta, bukan duplikat, lalu menyimpan `BarterRequest` status `PENDING`.
4. Penerima mendapat notifikasi (`NotificationService.push`).
5. Controller redirect ke `/barter` dengan flash message sukses.

Pola ini berulang di fitur lain: **controller tipis → service memegang aturan → repository menyimpan → notifikasi/efek samping setelah aturan lolos**.