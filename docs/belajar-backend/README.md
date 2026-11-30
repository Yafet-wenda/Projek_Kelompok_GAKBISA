# Belajar Backend GAKBISA

Dokumen ini dibuat untuk mempelajari **bagian backend** proyek GAKBISA dari kode yang benar-benar ada di repository, bukan dari ringkasan proposal. Semua klaim teknis disertai rujukan berkas dan nomor baris supaya bisa langsung dibuka dan dicocokkan.

Lokasi proyek: `E:\Projek GAKBISA`
Modul backend: `E:\Projek GAKBISA\backend`
Bahasa/framework: Java 25, Spring Boot 4.1.2, Maven Wrapper, PostgreSQL (Flyway), Thymeleaf.

## Urutan baca yang disarankan

| No | Berkas | Isi | Untuk apa |
|----|--------|-----|-----------|
| 0 | [README.md](README.md) | Peta dokumen dan cara pakai | Orientasi |
| 1 | [01-arsitektur-dan-alur.md](01-arsitektur-dan-alur.md) | Lapisan kode, tiga jalur request (HTML, REST, SSE), urutan startup, konfigurasi | Memahami "request masuk ke mana" |
| 2 | [02-keamanan-dan-auth.md](02-keamanan-dan-auth.md) | Dua security filter chain, JWT, sesi web, reset sandi, verifikasi email, rate limit | Memahami siapa boleh apa |
| 3 | [03-modul-domain.md](03-modul-domain.md) | Profil & media (PBO), skill, matching, barter, sesi, ulasan, notifikasi, portofolio, admin | Memahami aturan bisnis |
| 4 | [04-chat-e2ee.md](04-chat-e2ee.md) | Kunci ECDH, kunci ruang, pembungkusan per anggota, rotasi, validasi server, SSE | Memahami fitur paling rumit |
| 5 | [05-database.md](05-database.md) | Tabel per migrasi V1–V6, relasi, constraint, index | Memahami data |
| 6 | [06-menjalankan-dan-troubleshooting.md](06-menjalankan-dan-troubleshooting.md) | Cara run, port, build, error umum, daftar test | Praktik |
| 7 | [07-peta-endpoint.md](07-peta-endpoint.md) | Daftar route HTML, `/api/**`, `/web/api/**` | Referensi cepat |

## Konvensi penulisan

- Path kode ditulis relatif dari root repo, contoh `backend/src/main/java/.../MatchingService.java:35`.
- Angka bobot, timeout, dan batas ukuran dikutip dari konstanta di kode, bukan perkiraan.
- Rahasia (password database, service key Supabase, JWT secret) **tidak pernah** ditulis di dokumen ini. Yang dijelaskan hanya nama variabel environment-nya.
- Dokumen ini tidak mengubah kode apa pun. Kalau kode berubah, bagian yang menyebut baris tertentu bisa bergeser; cari nama kelas/metodenya, bukan hanya nomornya.

## Cara cepat membuktikan dokumen masih cocok

```bat
cd E:\Projek GAKBISA\backend
mvnw.cmd -q test
```

Test yang ada (16 kelas) menjadi "jaring pengaman" perilaku bisnis. Daftarnya ada di [06-menjalankan-dan-troubleshooting.md](06-menjalankan-dan-troubleshooting.md#5-test).