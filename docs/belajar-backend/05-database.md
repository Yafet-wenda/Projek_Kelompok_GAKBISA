# 05 — Database dan Migrasi

Database: PostgreSQL. Skema dikelola **Flyway** dengan berkas SQL bernomor di `backend/src/main/resources/db/migration/`. JPA memakai `ddl-auto: validate`, jadi Hibernate tidak akan membuat/mengubah tabel; kalau entity tidak cocok dengan hasil migrasi, aplikasi gagal start.

## 1. Daftar migrasi

| Versi | Berkas | Isi |
|-------|--------|-----|
| V1 | `V1__init_schema.sql` | Skema inti: users, katalog skill, portofolio, barter, sesi, ulasan, notifikasi, laporan |
| V2 | `V2__chat_e2ee.sql` | Tabel chat E2EE: user_keys, chat_rooms, chat_members, chat_room_keys, chat_messages |
| V3 | `V3__enforce_unique_chat_message_iv.sql` | Unique index IV per (room, key_version) |
| V4 | `V4__retain_chat_message_nonces.sql` | Ledger nonce permanen + `min_message_key_version` |
| V5 | `V5__profile_banner.sql` | Kolom `users.banner_path` |
| V6 | `V6__auth_email.sql` | `users.email_verified` + tabel `auth_tokens` |

Aturan main Flyway: **jangan mengubah migrasi yang sudah dijalankan**. Perubahan berikutnya selalu berupa file baru (V7, V8, ...). Mengedit V1 setelah ada di database akan membuat checksum tidak cocok dan aplikasi menolak start.

## 2. Relasi inti

```
users ──< user_skills >── skills >── skill_categories
  │
  ├──< portfolios
  ├──< barter_requests (requester_id, target_user_id)
  ├──< reviews (reviewer_id, reviewee_id)
  ├──< notifications
  ├──< reports (reporter_id)
  ├──< auth_tokens
  ├──< user_keys
  └──< chat_members >── chat_rooms
                          ├──< chat_messages
                          ├──< chat_room_keys
                          └──< chat_message_nonces

barter_requests ──< learning_sessions ──< reviews
reports.target_id → mengarah ke users.id ATAU portfolios.id (polimorfik, tanpa FK)
```

Catatan: `reports.target_id` sengaja tidak punya foreign key karena bisa menunjuk ke dua tabel berbeda. Ini trade-off yang umum; validasinya dilakukan di service.

## 3. Tabel V1

### 3.1 `users`

| Kolom | Tipe | Aturan |
|-------|------|--------|
| `id` | UUID | PK, default `gen_random_uuid()` |
| `full_name` | VARCHAR(120) | NOT NULL |
| `email` | VARCHAR(254) | NOT NULL, UNIQUE |
| `password_hash` | VARCHAR(255) | NOT NULL (BCrypt) |
| `role` | VARCHAR(20) | CHECK `STUDENT`/`ADMIN` |
| `bio`, `campus` | TEXT / VARCHAR(150) | opsional |
| `avatar_path` | TEXT | URL media avatar |
| `status` | VARCHAR(20) | CHECK `ACTIVE`/`SUSPENDED`, default `ACTIVE` |
| `created_at` | TIMESTAMPTZ | default `now()` |

Tambahan dari migrasi lain: `banner_path` (V5), `email_verified BOOLEAN NOT NULL DEFAULT TRUE` (V6). Default TRUE untuk akun lama; akun baru dibuat `false` oleh `AuthService`.

### 3.2 `skill_categories`

- `id` UUID PK, `name` VARCHAR(80) UNIQUE, `description` TEXT.

### 3.3 `skills`

- `category_id` → `skill_categories(id)` NOT NULL.
- `name` VARCHAR(100), `description` TEXT.
- Index `idx_skills_category`.
- Catatan: nama skill tidak unik secara global, sehingga pencarian memakai `findByNameIgnoreCase` dan pembuatan skill baru harus berhati-hati agar tidak menghasilkan duplikat (lihat `UserService.resolveSkill`).

### 3.4 `user_skills`

- `user_id` → users, `skill_id` → skills.
- `type` CHECK `OFFER`/`WANT`.
- `level` CHECK `BEGINNER`/`INTERMEDIATE`/`ADVANCED`.
- `notes` TEXT.
- **UNIQUE (user_id, skill_id, type)** — satu skill tidak bisa didaftarkan dua kali untuk tipe yang sama.
- Index `(user_id, type)` untuk daftar keahlian per pengguna.

### 3.5 `portfolios`

- `user_id` → users.
- `title` VARCHAR(150), `description` TEXT.
- `file_path` TEXT (path objek di Supabase), `file_name`, `mime_type`, `file_size`.
- `visibility` CHECK `PUBLIC`/`PRIVATE`.
- Index `(user_id)` dan `(visibility)`.

### 3.6 `barter_requests`

- `requester_id`, `target_user_id` → users.
- `offered_user_skill_id`, `wanted_user_skill_id` → user_skills.
- `status` CHECK `PENDING`/`ACCEPTED`/`REJECTED`/`CANCELLED`/`COMPLETED`.
- `CHECK (requester_id <> target_user_id)` — tidak bisa barter dengan diri sendiri di level database.
- `created_at`, `updated_at`.
- Index `(requester_id, status)` dan `(target_user_id, status)` untuk inbox/outbox.

### 3.7 `learning_sessions`

- `barter_request_id` → barter_requests.
- `scheduled_at` TIMESTAMPTZ, `duration_minutes` CHECK > 0.
- `meeting_provider` CHECK `JITSI`/`EXTERNAL_LINK`.
- `meeting_room` VARCHAR(255) **UNIQUE**, `meeting_url` TEXT.
- `status` CHECK `SCHEDULED`/`ONGOING`/`COMPLETED`/`CANCELLED`.
- `completed_at` TIMESTAMPTZ.
- Index `(status)`.

### 3.8 `reviews`

- `learning_session_id` → learning_sessions.
- `reviewer_id`, `reviewee_id` → users.
- `rating` SMALLINT CHECK 1–5.
- **UNIQUE (learning_session_id, reviewer_id)** — satu ulasan per peserta per sesi.
- `CHECK (reviewer_id <> reviewee_id)`.
- Index `(reviewee_id)` untuk menghitung reputasi.

### 3.9 `notifications`

- `user_id` → users, `type` VARCHAR(40), `title` VARCHAR(120), `body` TEXT.
- `is_read` BOOLEAN default FALSE.
- Index `(user_id, is_read)`.

### 3.10 `reports`

- `reporter_id` → users.
- `target_type` CHECK `PORTFOLIO`/`USER`; `target_id` UUID tanpa FK.
- `reason` TEXT NOT NULL.
- `status` CHECK `OPEN`/`REVIEWING`/`RESOLVED`/`DISMISSED`.
- Index `(status)`.

## 4. Tabel chat V2

### 4.1 `user_keys`

Menyimpan kunci publik dan **cadangan kunci privat yang sudah dienkripsi**.

| Kolom | Catatan |
|-------|---------|
| `public_key` TEXT | base64 raw ECDH P-256 |
| `algorithm` VARCHAR(30) | default `ECDH-P256` |
| `encrypted_private_key` TEXT | ciphertext AES-GCM dari browser |
| `backup_salt`, `backup_iv` TEXT | parameter PBKDF2/AES |
| `is_active` BOOLEAN | |
| `revoked_at` TIMESTAMPTZ | |

**Unique index parsial** `uq_user_keys_active ON user_keys(user_id) WHERE is_active` memastikan hanya satu kunci aktif per pengguna. Saat menerbitkan kunci baru, kunci lama dinonaktifkan lebih dulu (`ChatService.publishKey`).

### 4.2 `chat_rooms`

| Kolom | Catatan |
|-------|---------|
| `type` | `PRIVATE`/`GROUP` |
| `name` | wajib untuk GROUP |
| `direct_key` VARCHAR(73) UNIQUE | `"<uuid kecil>:<uuid besar>"` untuk PRIVATE |
| `current_key_version` | default 1, CHECK > 0 |
| `created_by` | |
| `created_at`, `updated_at` | |

**CHECK `chk_chat_room_shape`**: PRIVATE wajib punya `direct_key`; GROUP wajib `direct_key` NULL dan `name` NOT NULL. Jadi bentuk ruang tidak bisa "setengah jadi".

Tambahan V4: `min_message_key_version INTEGER NOT NULL DEFAULT 1`.

### 4.3 `chat_members`

- `room_id` → chat_rooms **ON DELETE CASCADE**.
- `user_id` → users.
- `role` CHECK `OWNER`/`ADMIN`/`MEMBER`.
- `joined_at`, `left_at` (NULL = masih anggota), `last_read_at`, `muted`.
- **UNIQUE (room_id, user_id)**.
- Index parsial `(user_id) WHERE left_at IS NULL` untuk daftar ruang aktif.

### 4.4 `chat_room_keys`

Satu baris = amplop room key untuk satu anggota pada satu versi.

- `recipient_key_id` → user_keys (kunci publik yang dipakai).
- `ephemeral_public_key`, `iv`, `wrapped_key`.
- **UNIQUE (room_id, user_id, key_version)**.
- Index `(user_id, room_id)`.

### 4.5 `chat_messages`

- `key_version` CHECK > 0.
- `message_type` CHECK `TEXT`/`IMAGE`/`FILE`.
- `ciphertext` TEXT, `iv` TEXT (keduanya base64).
- `attachment_path` TEXT (kolom dipertahankan, tetapi aplikasi menolak path; lampiran dikirim inline).
- `reply_to_id` → chat_messages **ON DELETE SET NULL**.
- `edited_at`, `deleted_at`.
- **CHECK `chk_chat_message_payload`**: pesan yang tidak dihapus wajib punya ciphertext dan IV.
- Index `(room_id, created_at DESC, id DESC)` untuk riwayat, dan `(sender_id)`.

### 4.6 V3: unique IV

`CREATE UNIQUE INDEX uq_chat_messages_room_key_iv ON chat_messages(room_id, key_version, iv) WHERE iv IS NOT NULL`

Ini pertahanan tingkat database terhadap penggunaan ulang nonce. Service juga mengecek lebih awal agar pesan errornya ramah.

### 4.7 V4: ledger nonce dan pensiun versi kunci

`chat_message_nonces` menyimpan semua (room, key_version, IV) yang pernah dipakai, **termasuk setelah pesan diedit/dihapus**. Alasannya: pesan yang dihapus tidak lagi punya IV di `chat_messages`, sehingga unique index V3 tidak bisa mencegah IV itu dipakai ulang.

Migrasi V4 juga:

1. Menyalin semua IV lama ke ledger.
2. Menambahkan `chat_rooms.min_message_key_version`.
3. Menaikkan `min_message_key_version` ke `current_key_version + 1` untuk ruang yang punya pesan edit/hapus pada versi kunci saat ini, karena nonce yang tertimpa tidak bisa dipulihkan (komentar di `V4__retain_chat_message_nonces.sql:15`).

Akibat di aplikasi: `requireWritableKey` menolak mengirim/mengubah pesan dengan versi kunci yang sudah di bawah batas, dengan pesan "Ganti kunci ruang sebelum mengirim atau mengubah pesan" (`ChatService.java:358-365`).

## 5. Tabel V6: `auth_tokens`

- `user_id` → users **ON DELETE CASCADE**.
- `purpose` VARCHAR(32): `PASSWORD_RESET` atau `EMAIL_VERIFY`.
- `token_hash` VARCHAR(64) UNIQUE — SHA-256 hex dari token mentah. Token mentah tidak disimpan.
- `expires_at`, `used_at`.
- Index `(user_id, purpose)`.

TTL diatur aplikasi: reset 30 menit, verifikasi 24 jam (`AccountSecurityService.java:31-32`).

## 6. Index: kapan dipakai

| Index | Mendukung |
|-------|-----------|
| `idx_user_skills_user` | daftar skill pengguna (matching, profil) |
| `idx_barter_requester`, `idx_barter_target` | inbox/outbox barter |
| `idx_sessions_status` | filter sesi aktif |
| `idx_reviews_reviewee` | rata-rata rating |
| `idx_notifications_user` | hitung belum dibaca |
| `idx_reports_status` | antrean moderasi |
| `idx_chat_members_user` (parsial) | daftar chat user |
| `idx_chat_messages_room_time` | riwayat pesan per ruang |
| `idx_chat_room_keys_user` | amplop kunci milik user |
| `idx_auth_tokens_user_purpose` | cek token aktif |

## 7. Integritas yang dijaga di dua tempat

Beberapa aturan sengaja ada di service **dan** database:

| Aturan | Service | Database |
|--------|---------|----------|
| Satu kunci aktif per user | `publishKey` menonaktifkan lama | unique index parsial |
| Satu ulasan per sesi | `ReviewService` cek + tangkap error | UNIQUE |
| IV unik per ruang+versi | `reserveNonce` | unique index + ledger |
| Satu ruang pribadi per pasangan | `createDirectRoom` cek dulu | `direct_key UNIQUE` |
| Bentuk ruang PRIVATE/GROUP | service membuat sesuai tipe | CHECK shape |

Pola ini benar: service memberi pesan ramah, database menjadi jaring pengaman terakhir untuk balapan (race condition).

## 8. Hal yang perlu diingat saat mengubah skema

1. Tambah file migrasi baru; jangan edit yang lama.
2. Sesuaikan entity JPA, karena `ddl-auto: validate`.
3. Pikirkan data lama: beri default/NULL-able, lalu backfill (contoh V4 dan V6).
4. Tambahkan index untuk kolom yang sering difilter/diurutkan.
5. Untuk aturan unik, pertimbangkan unique index parsial jika hanya berlaku pada subset baris (contoh kunci aktif).
6. Jalankan `mvnw.cmd test`; ada test integrasi chat yang memakai H2 (`ChatNonceIntegrationTest`).