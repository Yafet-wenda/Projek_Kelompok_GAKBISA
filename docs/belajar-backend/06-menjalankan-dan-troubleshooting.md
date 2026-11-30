# 06 — Menjalankan, Build, Test, dan Troubleshooting

## 1. Prasyarat

- Java 25 (proyek memakai `java.version=25` di `backend/pom.xml:21`).
- Maven tidak perlu di-install; gunakan `mvnw.cmd` di folder `backend`.
- PostgreSQL lokal **atau** akses Supabase, tergantung berkas env yang dipilih.
- Port **8080** bebas.

## 2. Cara menjalankan (dari source)

Dari folder backend:

```bat
cd E:\Projek GAKBISA\backend
.\run.cmd supa
```

atau untuk database lokal:

```bat
cd E:\Projek GAKBISA\backend
.\run.cmd
```

Dari root repo juga bisa:

```bat
cd E:\Projek GAKBISA
.\run.cmd supa
```

Yang dilakukan `run.cmd` → `start.ps1` (`backend/start.ps1`):

1. Memilih berkas env: `supa` → `.env.supabase`, selain itu `.env` (`start.ps1:13-14`).
2. Memastikan `DB_HOST` terisi dan bukan placeholder (`start.ps1:31-36`).
3. Jika host `localhost`/`127.0.0.1`, menyalakan cluster PostgreSQL dev bila port-nya belum hidup (`start.ps1:43-73`).
4. Menjalankan `mvnw.cmd -q spring-boot:run` (`start.ps1:77`).

Buka `http://localhost:8080` setelah log menunjukkan aplikasi siap.

**Penting:** jalankan hanya **satu instance**. Dua instance akan berebut port 8080 dan/atau memproses database yang sama dengan asumsi yang tidak aman (rate limit dan SSE broker berbasis memori proses).

## 3. Build JAR

```bat
cd E:\Projek GAKBISA\backend
mvnw.cmd -DskipTests package
```

Hasil: `backend\target\gakbisa-backend-0.1.0-SNAPSHOT.jar` (nama mengikuti `artifactId` + `version`).

Catatan Windows:

- Jika IDE (IntelliJ/VS Code Java) sedang berjalan, `mvnw.cmd clean` bisa gagal karena language server mengunci folder `target\`. Solusi: tutup IDE/stop language server, atau jalankan `mvnw.cmd package` tanpa `clean` (cukup untuk build ulang biasa).
- Build menyalin `../frontend/css` dan `../frontend/images` ke dalam JAR (`backend/pom.xml:108-122`). Jadi mengubah CSS/gambar di folder `frontend/` memerlukan build ulang (atau restart `spring-boot:run`) agar perubahan ikut.

## 4. Menjalankan tanpa install (folder USB)

Folder `jalankan-di-pc-lain/` berisi:

| Isi | Fungsi |
|-----|--------|
| `GAKBISA.jar` | aplikasi hasil build |
| `jre/` | Java runtime bawaan |
| `.env.supabase` | koneksi Supabase |
| `run.cmd`, `start.ps1` | peluncur |

Cara pakai ada di `jalankan-di-pc-lain/README-JALANKAN.txt`. Poin penting:

- Selalu jalankan dari folder itu; jangan memisahkan JAR, JRE, dan env.
- Port 8080 harus bebas.
- Butuh internet karena database di Supabase.
- JAR di USB **tidak otomatis** ikut berubah saat source diubah. Setelah perubahan kode, build ulang lalu ganti `GAKBISA.jar`.
- SmartScreen mungkin muncul; pilih "More info" → "Run anyway".

## 5. Test

```bat
cd E:\Projek GAKBISA\backend
mvnw.cmd test
```

Test yang tersedia (16 kelas) di `backend/src/test/java/`:

| Kelas | Fokus yang diuji |
|-------|------------------|
| `service/BarterStatusTest` | Aturan transisi status barter |
| `service/BarterServiceTest` | Kirim/respons/batal barter |
| `service/BarterSessionConcurrencyTest` | Perilaku saat aksi bersamaan |
| `service/SessionServiceTest` | Jadwal, ubah status, aturan sesi |
| `service/MatchingServiceTest` | Bobot dan seleksi matching |
| `service/UserServiceSkillTest` | Tambah/hapus skill, duplikat |
| `service/PortfolioValidationTest` | Validasi tipe/ukuran portofolio |
| `service/AuthServiceTest` | Registrasi, email duplikat |
| `service/AccountSecurityServiceTest` | Reset sandi, token sekali pakai |
| `service/ChatServiceTest` | Aturan ruang, kunci, pesan |
| `service/ChatNonceIntegrationTest` | Nonce/IV unik (integrasi) |
| `service/JitsiMeetingServiceTest` | Akses meeting |
| `service/ProfileMediaServiceTest` | Avatar/banner, deteksi format |
| `service/image/ImageFormatRegistryTest` | PBO deteksi format gambar |
| `WebControllerTest` | Alur halaman web |
| `WebServingTest` | Halaman/aset tersaji benar |

Test memakai H2 in-memory (`backend/pom.xml:101-105`). Konsekuensinya, perilaku yang sangat spesifik PostgreSQL (misalnya partial unique index) tidak selalu diuji identik; tetap jalankan aplikasi dengan PostgreSQL untuk verifikasi akhir. `ChatNonceIntegrationTest` ada untuk menutup sebagian celah ini.

## 6. Troubleshooting yang sering terjadi

### 6.1 "Port 8080 was already in use"

Artinya ada proses lain yang sudah memegang port 8080. Biasanya:

1. Instance GAKBISA lama belum dimatikan.
2. Aplikasi Spring lain (pernah terjadi: proyek lain bernama SehatHarian) masih berjalan.

Cara memeriksa di Windows:

```bat
netstat -ano | findstr :8080
curl -s -o NUL -w "%{http_code}" http://localhost:8080/
```

- `netstat` menunjukkan PID pemegang port.
- `curl` membuktikan apakah ada yang menjawab. Terkadang `netstat` tidak menampilkan listener IPv6, tetapi `curl` berhasil; percayai hasil `curl`.

Identifikasi prosesnya sebelum mematikan:

```bat
tasklist /FI "PID eq <PID>"
```

Matikan hanya proses yang sudah dipastikan bukan pekerjaan penting. Jangan mematikan proses acak.

### 6.2 Halaman "Whitelabel Error Page" / "no explicit mapping for /error"

Itu halaman error default Spring Boot. GAKBISA punya template error sendiri (`templates/error.html`), jadi kalau yang muncul Whitelabel, kemungkinan besar yang menjawab di port 8080 adalah **aplikasi lain**, bukan GAKBISA. Periksa dengan `curl` dan `tasklist` seperti di atas, lalu jalankan GAKBISA setelah port bebas.

### 6.3 Perubahan template/CSS tidak terlihat

- Proyek tidak memakai devtools/hot reload. Setelah mengubah template Thymeleaf atau CSS, **hentikan dan jalankan ulang** server.
- CSS/gambar ada di `frontend/` dan disalin ke classpath saat build. Jika menjalankan JAR USB, JAR harus dibuild ulang.

### 6.4 `mvnw clean` gagal menghapus `target`

Biasanya karena IDE Java language server memegang file. Tutup IDE/stop language server, atau gunakan `mvnw.cmd package` tanpa `clean`.

### 6.5 Flyway menolak start karena checksum

Penyebab: berkas migrasi yang **sudah pernah dijalankan** diedit.

- Di development, opsi paling aman adalah mengembalikan berkas ke isi semula, lalu membuat migrasi baru untuk perubahan.
- Jangan menghapus baris `flyway_schema_history` di database bersama (Supabase) tanpa koordinasi; itu bisa merusak riwayat migrasi tim.

### 6.6 Semua token JWT tiba-tiba tidak berlaku setelah restart

Penyebab: `JWT_SECRET` kosong, sehingga aplikasi membuat kunci acak baru setiap start (`backend/src/main/java/com/gakbisa/backend/security/JwtConfig.java:31-38`). Isi `JWT_SECRET` minimal 32 karakter di berkas env untuk pemakaian normal.

### 6.7 Akun yang ditangguhkan masih bisa beberapa detik

Untuk API, identitas di-cache 15 detik (`JwtUserAuthenticationConverter`). Untuk halaman web, `WebSessionRefreshFilter` memeriksa ulang setiap request. Kalau butuh pencabutan instan di API, cache harus dihapus/diperkecil — ini trade-off performa vs kecepatan pencabutan.

### 6.8 Email reset/verifikasi tidak terkirim

Jika SMTP belum diatur, `MailService` menulis email ke `target/dev-mail` (default). Buka berkas `.txt` di sana untuk mengambil tautan. Berkas ini memuat token: **jangan dibagikan**.

### 6.9 Unggah portofolio gagal

Pesan "Ruang penyimpanan berkas belum aktif di server ini" berarti `SUPABASE_URL`/`SUPABASE_SERVICE_KEY` kosong. Selain itu periksa:

- Ukuran ≤ 50 MB (`MAX_FILE_SIZE_BYTES`).
- Jenis file benar-benar JPG/PNG/WEBP/PDF/MP4/WEBM (dibaca dari isi).
- `Content-Type` yang dikirim browser tidak bertentangan dengan isi file.

### 6.10 Chat tidak bisa dimulai dengan partner

Pesan "Salah satu partner belum mengaktifkan chat terenkripsi" berarti partner belum pernah membuka menu Chat, sehingga belum punya kunci publik aktif. Minta partner membuka Chat lebih dulu.

### 6.11 "Kunci aktif berbeda dari kunci di perangkat ini"

Browser menyimpan kunci lokal, tetapi kunci publik di server berbeda. Jangan membuat kunci baru. Pulihkan kunci lama dengan frasa pemulihan, atau gunakan perangkat yang memegang kunci tersebut.

## 7. Checklist belajar mandiri

1. [ ] Jalankan `mvnw.cmd test` dan pastikan semua hijau.
2. [ ] Jalankan aplikasi, buka `/`, `/catalog`, `/login`, `/dashboard`.
3. [ ] Login sebagai mahasiswa, tambah skill OFFER dan WANT, lihat halaman `/matching`.
4. [ ] Kirim barter ke kandidat, terima dari akun kedua, jadwalkan sesi.
5. [ ] Tandai sesi selesai, beri ulasan, cek reputasi di profil.
6. [ ] Buka `/chat`, buat frasa pemulihan, kirim pesan, buka di browser lain dan pulihkan.
7. [ ] Login admin, tinjau satu laporan.
8. [ ] Baca ulang `BarterStatus`, `MatchingService`, dan `ChatService` sambil mencocokkan perilaku yang baru dilihat.

## 8. Perintah ringkas

| Tujuan | Perintah |
|--------|----------|
| Jalankan (Supabase) | `cd E:\Projek GAKBISA\backend` lalu `.\run.cmd supa` |
| Jalankan (lokal) | `.\run.cmd` |
| Test | `mvnw.cmd test` |
| Build JAR | `mvnw.cmd -DskipTests package` |
| Cek port | `netstat -ano \| findstr :8080` |
| Cek respons web | `curl -s -o NUL -w "%{http_code}" http://localhost:8080/` |