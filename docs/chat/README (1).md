# Chat real-time E2EE GAKBISA

## Status dan arsitektur

Modul chat mencakup Inbox `#/chat`, ruang direct/grup, ruang kontekstual barter/sesi/kelompok, REST API, WebSocket native, lampiran terenkripsi, dan key backup. Implementasinya memakai skema Flyway yang sudah ada (`V2`, `V9`, `V12`) ditambah `V16__chat_e2ee_message_marker.sql` untuk membedakan pesan pra-E2EE dan menyimpan kutipan laporan opsional.

Browser mengenkripsi isi pesan dan lampiran dengan Web Crypto API. Kunci privat disimpan di IndexedDB; server hanya menyimpan kunci publik, kunci ruang terbungkus, metadata, ciphertext, dan blob terenkripsi. Pesan lama diberi `encrypted=false` dan ditampilkan dengan label pra-E2EE.

## Endpoint utama

Kontrak lengkap ada di [`../API.md`](../API.md). Endpoint utamanya:

- `/api/chat/keys` untuk mendaftarkan/merotasi kunci ECDH P-256 dan cadangan privat terenkripsi.
- `/api/chat/rooms` untuk Inbox, direct/group, anggota, kunci ruang, status baca/mute, pesan, laporan, dan lampiran.
- `/api/chat/rooms/context?type=...&id=...` untuk membuka room barter, sesi, atau kelompok yang sudah ada.
- `/ws/realtime` untuk event real-time. JWT dikirim sebagai pesan `AUTH` pertama, bukan query URL. `/ws/chat` tetap tersedia sebagai alias kompatibilitas.

Alur WebSocket: buka `ws(s)://{API_BASE}/ws/realtime`, kirim `AUTH`, tunggu `AUTHENTICATED`, lalu gunakan `SUBSCRIBE_ROOM`/`UNSUBSCRIBE_ROOM` untuk ruang aktif. Event pesan, baca, rotasi kunci, typing, dan notifikasi dikirim ke semua koneksi aktif pengguna/anggota room setelah perubahan tersimpan. Klien melakukan heartbeat, menyambung ulang dengan jeda bertahap, dan hanya beralih ke polling lambat saat socket putus.

## Alur kunci dan pesan

1. Saat pertama membuka chat, browser membuat pasangan kunci ECDH P-256, menyimpan private key di IndexedDB, lalu mengirim public JWK ke `/api/chat/keys`.
2. Browser membuat kunci ruang AES-256-GCM acak dan membungkus salinannya untuk tiap anggota menggunakan ephemeral ECDH P-256, HKDF-SHA-256, lalu AES-GCM.
3. Kunci ruang terbungkus disimpan di `/api/chat/rooms/{roomId}/keys`. Kunci baru dibuat ketika keanggotaan grup berubah.
4. Pesan dienkripsi dengan AES-256-GCM dan IV acak 12 byte sebelum dikirim. Pesan edit memakai kunci versi ruang terbaru.
5. Lampiran dienkripsi di browser sebelum diunggah. Metadata nama/jenis file juga berada di ciphertext pesan.
6. Backup private key opsional memakai PBKDF2-SHA-256 dan AES-256-GCM. Passphrase tidak dikirim ke server.

Jika partner belum mengaktifkan kunci, UI menahan pengiriman E2EE dan menampilkan informasi. Jika private key tidak ada di perangkat, UI meminta restore backup. Kehilangan private key tanpa backup berarti riwayat yang terkait tidak bisa dibuka.

## Kompatibilitas dan privasi

Endpoint chat barter, sesi, dan kelompok yang lama tetap tersedia untuk klien lama. Payload lama disimpan sebagai Base64 dan dibaca sebagai pesan pra-E2EE. Pesan baru dari Inbox menggunakan endpoint unified dan selalu ciphertext. Server tidak membuat notifikasi berisi isi pesan.

Server tetap melihat metadata seperti anggota, waktu, ukuran payload, dan nama grup. Pencarian isi pesan berjalan pada pesan yang sudah didekripsi di perangkat. Untuk melaporkan isi pesan E2EE, pelapor dapat memilih secara sukarela untuk menyertakan kutipan.

## Verifikasi lokal

- Backend: dari direktori `backend`, jalankan `./mvnw test` (Windows: `mvnw.cmd test`).
- Startup dengan validasi skema: jalankan aplikasi dengan konfigurasi PostgreSQL yang sesuai; Flyway menerapkan migrasi lalu Hibernate memakai `ddl-auto: validate`.
- Frontend: modul ES dapat diperiksa dengan `node --check` satu file per panggilan.
- Web Crypto/IndexedDB memerlukan origin aman (HTTPS atau `localhost`).
