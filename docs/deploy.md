# Menayangkan GAKBISA (deploy, backup, monitoring)

Dokumen ini untuk menjalankan backend GAKBISA di server sungguhan. Semua contoh
memakai PostgreSQL Supabase (lihat `backend/.env.example`), tetapi langkah yang
sama berlaku untuk PostgreSQL biasa.

## 1. Prasyarat

- Java 25 (JRE saja cukup untuk menjalankan fat jar).
- Akses database PostgreSQL (Supabase). Flyway menjalankan migrasi otomatis
  saat start; tidak perlu menyentuh database secara manual.
- Domain + HTTPS. Cookie sesi `JSESSIONID` wajib dikirim lewat HTTPS.

## 2. Konfigurasi (environment)

Aplikasi membaca environment variable langsung; berkas `.env` hanya untuk
pengembangan lokal. Untuk server, setel variabel berikut (semua rahasia disimpan
di secret manager / `env_file` yang tidak di-commit):

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD` | ya | Koneksi PostgreSQL. Pakai host pooler Supabase (port 5432 / 6543). |
| `DB_SSL_MODE` | ya untuk Supabase | `require` (terenkripsi). Lokal: `disable`. |
| `JWT_SECRET` | ya | Minimal 32 karakter acak. Bila kosong, token lama tidak berlaku setiap restart. |
| `CORS_ALLOWED_ORIGINS` | bila ada frontend terpisah | Pisahkan dengan koma. Kosongkan bila hanya SSR. |
| `SPRING_MAIL_HOST`, `SPRING_MAIL_PORT`, `SPRING_MAIL_USERNAME`, `SPRING_MAIL_PASSWORD` | untuk email sungguhan | Tanpa ini email reset/verifikasi ditulis ke folder outbox, bukan dikirim. |
| `MAIL_FROM`, `APP_BASE_URL` | ya | `APP_BASE_URL` dipakai untuk tautan reset sandi/verifikasi (mis. `https://gakbisa.example.com`). |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `STORAGE_BUCKET` | untuk berkas portofolio | Kunci service role tidak boleh bocor ke browser. |
| `ROOT_ADMIN_EMAIL`, `ROOT_ADMIN_PASSWORD` | opsional | Akun admin awal yang dibuat saat seed. |
| `GAKBISA_ENV` | opsional | Nama berkas env alternatif (dipakai skrip lokal, bukan untuk production). |

Membuat `JWT_SECRET` yang layak:

```bash
openssl rand -base64 48
```

## 3. Menjalankan aplikasi

### Opsi A: fat jar (paling sederhana)

```bash
cd backend
./mvnw -DskipTests package
java -jar target/gakbisa-backend-0.1.0-SNAPSHOT.jar \
  --spring.profiles.active=prod
```

Isi environment lewat `export`/`set` atau systemd `EnvironmentFile`.

### Opsi B: Docker Compose

```bash
# sekali saja:
cp backend/.env.example backend/.env.docker   # isi nilainya, jangan commit
docker compose up -d --build
docker compose logs -f app
```

Volume `gakbisa-uploads` menyimpan foto profil yang diunggah
(`/app/uploads`), `gakbisa-mail` menyimpan outbox email saat SMTP belum diisi.
Healthcheck bawaan memanggil `GET /login` setiap 30 detik.

> Perhatian: Dockerfile dibuat untuk Java 25 (Temurin). Bila server belum punya
> Docker, jalankan Opsi A; hasilnya identik.

## 4. Reverse proxy + HTTPS (nginx)

SSE chat (`/api/chat/events`) berumur panjang: proxy **tidak boleh** men-buffer
atau memutus koneksi lebih cepat dari 25 menit.

```nginx
server {
    listen 443 ssl http2;
    server_name gakbisa.example.com;

    client_max_body_size 60m;   # sesuai batas multipart aplikasi

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Real-IP $remote_addr;
    }

    location /api/chat/events {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_read_timeout 1h;
        proxy_set_header Host $host;
    }
}

server {
    listen 80;
    server_name gakbisa.example.com;
    return 301 https://$host$request_uri;
}
```

Header keamanan (CSP, `Referrer-Policy`, dsb.) sudah dikirim aplikasi; jangan
menimpanya di proxy kecuali menambah HSTS di level TLS:

```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
```

Jitsi memakai iframe `8x8.vc`; CSP aplikasi mengizinkan hanya domain itu
(`frame-src`). Bila menggunakan Jitsi self-hosted, tambahkan domain tersebut ke
`ContentSecurityPolicy.DIRECTIVES`.

## 5. Backup

Tiga lapisan yang perlu diamankan:

1. **Database** (data pengguna, chat terenkripsi, laporan).
   - Supabase: aktifkan *Point-in-Time Recovery* bila paketnya mendukung.
   - Backup manual (aman dijalankan kapan saja, tanpa menghentikan aplikasi):
     ```bash
     pg_dump "$DATABASE_URL" --format=custom --no-owner \
       --file=gakbisa-$(date +%F).dump
     ```
     Simpan di tempat berbeda dari server (object storage / laptop ketua).
   - Uji restore minimal sekali: `pg_restore -d <database-uji> gakbisa-TANGGAL.dump`.
2. **Berkas unggahan** (`uploads/profile-media` atau volume `gakbisa-uploads`).
   ```bash
   tar czf uploads-$(date +%F).tgz -C backend uploads
   ```
3. **Rahasia** (`.env`, kunci Supabase, `JWT_SECRET`): simpan di secret manager
   atau catatan terenkripsi tim. Jangan pernah commit ke git.

Jadwalkan harian (mis. cron 02.00 UTC) dan simpan 7 harian + 4 mingguan.

## 6. Monitoring

Minimum yang harus dipantau:

- **Hidup/mati**: probe HTTP `GET /login` → 200 (dipakai healthcheck Docker).
  Pasang uptime monitor eksternal pada URL ini.
- **Log aplikasi**: `docker compose logs -f app` atau `journalctl -u gakbisa`.
  Yang perlu dicari: `ERROR`, `Timeout acquiring a connection`, `Flyway`.
- **Koneksi database**: Hikari dibatasi 5 koneksi; bila log penuh
  `Timeout acquiring a connection`, kurangi trafik atau naikkan pool dengan
  sadar batas pooler Supabase.
- **SSE**: bila chat terasa tidak realtime, cek proxy (`proxy_buffering off`)
  dan koneksi `:ping` setiap 20 detik pada log akses.
- **Disk**: `uploads/` dan log bisa tumbuh; pasang peringatan 80% kapasitas.
- **Metrik aplikasi**: belum ada endpoint Prometheus. Bila dibutuhkan,
  tambahkan `spring-boot-starter-actuator` + endpoint `/actuator/health`
  yang dibatasi aksesnya.

## 7. Rilis dan rollback

1. `git pull` → `./mvnw -DskipTests package` (atau `docker compose build`).
2. Uji cepat: `/login`, `/dashboard`, `/chat`, `/admin`.
3. Ganti proses lama (systemd restart / `docker compose up -d`).
4. Bila gagal: kembalikan jar versi sebelumnya dan restart. Migrasi Flyway
   bersifat maju saja — jangan pernah mengubah migrasi yang sudah tayang;
   buat migrasi baru untuk koreksi.

## 8. Daftar periksa sebelum tayang

- [ ] `JWT_SECRET` terisi dan berbeda dari nilai lokal.
- [ ] `APP_BASE_URL` memakai domain HTTPS.
- [ ] SMTP terisi (uji "lupa sandi" sampai email diterima).
- [ ] Akun root admin dibuat, kata sandi awal diganti.
- [ ] Backup database + unggahan terjadwal dan pernah diuji restore.
- [ ] Uptime monitor menunjuk `https://<domain>/login`.
- [ ] Proxy tidak men-buffer `/api/chat/events`.