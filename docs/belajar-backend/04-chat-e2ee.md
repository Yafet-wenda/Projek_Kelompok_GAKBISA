# 04 — Chat End-to-End Encryption (E2EE)

Fitur ini menggabungkan tiga bagian: kriptografi di browser (`chat-crypto.js`), penyimpanan ciphertext di server (`ChatService`), dan notifikasi real-time (`ChatEventBroker`). Dokumen ini menjelaskan **siapa memegang kunci apa** dan **apa yang bisa/tidak bisa dilakukan server**.

## 1. Prinsip dasar

- Setiap pengguna punya pasangan kunci **ECDH P-256**: kunci publik dikirim ke server, kunci privat **hanya** ada di browser.
- Setiap ruang punya **kunci simetris AES-256-GCM** (room key) yang dibuat di browser, tidak pernah dikirim dalam bentuk polos.
- Room key dibungkus (wrap) terpisah untuk setiap anggota memakai kunci publik anggota tersebut (skema ECIES).
- Pesan dienkripsi dengan room key. Server hanya menerima ciphertext + IV + nomor versi kunci.
- Server **tidak bisa** membaca isi pesan, tidak punya kunci privat, dan tidak punya room key polos.

Bukti skema database: komentar di `backend/src/main/resources/db/migration/V2__chat_e2ee.sql:1-3` menyatakan server hanya menyimpan ciphertext dan kunci terbungkus.

## 2. Hierarki kunci

```
Kunci identitas pengguna
├── publik  (ECDH P-256, base64 raw)        → dikirim & disimpan server
└── privat  (PKCS#8)                        → hanya di IndexedDB browser
       │
       │ dipakai untuk membuka "amplop"
       ▼
Room key (AES-256-GCM, 32 byte acak)
       │
       ├── dibungkus untuk anggota A  ──► baris chat_room_keys (A)
       ├── dibungkus untuk anggota B  ──► baris chat_room_keys (B)
       └── ...
       │
       │ dipakai untuk enkripsi isi pesan
       ▼
chat_messages.ciphertext (base64) + iv (base64 12 byte)
```

Pembungkusan satu room key untuk satu penerima:

1. Pengirim membuat pasangan kunci **ephemeral** ECDH P-256.
2. Hitung shared secret dengan kunci publik penerima (ECDH).
3. Turunkan kunci AES-256 dari shared secret.
4. Enkripsi room key dengan AES-GCM dan IV acak 12 byte.
5. Simpan `ephemeral_public_key`, `iv`, `wrapped_key`, dan `recipient_key_id` (kunci publik penerima yang dipakai).

Implementasi browser: `wrapRoomKey` di `backend/src/main/resources/static/js/chat/chat-crypto.js:96-111`; pembukaan: `unwrapRoomKey` baris 113-128.

## 3. Pembuatan identitas dan cadangan (backup)

Kode: `backend/src/main/resources/static/js/chat/chat-crypto.js:34-75`.

Saat pengguna pertama kali membuka chat:

1. Browser membuat pasangan ECDH P-256 (`createIdentity`).
2. Kunci publik diekspor `raw` dan di-base64.
3. Kunci privat diekspor `pkcs8`, lalu **dienkripsi di browser** sebelum dikirim:
   - Kunci turunan: PBKDF2-SHA256, **310.000 iterasi**, salt acak 16 byte.
   - Enkripsi: AES-GCM-256, IV acak 12 byte.
   - `additionalData` (AAD): string `"gakbisa-e2ee-private-key-v1:" + publicKey` (`chat-crypto.js:6-8`). AAD mengikat cadangan ke kunci publik tertentu, sehingga cadangan tidak bisa dipakai untuk kunci lain.
4. Yang dikirim ke server: `publicKey`, `encryptedPrivateKey`, `backupSalt`, `backupIv`, `algorithm: "ECDH-P256"`.
5. Setelah dikirim, buffer kunci privat polos di memori di-nol-kan (`privatePkcs8.fill(0)`, baris 47).
6. Di browser, identitas (termasuk kunci privat hasil import) disimpan di **IndexedDB**, bukan localStorage (`chat.js:66-75`).

Konsekuensi:

- Server menyimpan cadangan terenkripsi. Tanpa frasa pemulihan, server tetap tidak bisa membukanya.
- Frasa pemulihan minimal 12 karakter (validasi UI, `chat.js:104-131`).
- Jika frasa hilang **dan** data browser terhapus, riwayat lama tidak dapat dibaca lagi. Ini disampaikan jujur di UI (`chat.js:201-204`).

## 4. Memulihkan kunci di perangkat lain

Alurnya di `chat.js:147-222`:

1. Browser baru tidak punya identitas lokal.
2. `GET /api/chat/keys/me` mengembalikan kunci aktif milik user (termasuk cadangan terenkripsi).
3. Jika ada cadangan → tampil panel "Pulihkan kunci chat", pengguna memasukkan frasa.
4. `restoreIdentity` menurunkan kunci dari frasa + salt, mendekripsi kunci privat, lalu melakukan **uji identitas**: membungkus room key acak untuk kunci publik tersebut dan langsung membukanya kembali (`chat-crypto.js:71-74`). Jika gagal, frasa salah.
5. Identitas disimpan ke IndexedDB, lalu aplikasi dimuat ulang (`boot()`).

Kasus khusus yang ditangani:

- Ada kunci lokal tetapi kunci publik server berbeda → aplikasi menolak lanjut dengan pesan agar tidak membuat kunci baru sebelum kunci lama dipulihkan (`chat.js:150-152`).
- Ada kunci di server tetapi tidak ada cadangan terenkripsi → UI menjelaskan bahwa kunci tidak tersedia di perangkat ini dan **tidak** membuat kunci baru otomatis, agar riwayat lama tidak hilang (`chat.js:166-173`).
- Partner belum pernah membuka chat → `makeRoomKeyEnvelopes` gagal dengan pesan agar partner membuka menu Chat dulu (`chat.js:224-236`).

## 5. Membuat ruang chat

### 5.1 Chat pribadi

`ChatService.createDirectRoom` (`backend/src/main/java/com/gakbisa/backend/service/ChatService.java:92-119`):

- Kedua pengguna harus `ACTIVE`; tidak boleh chat dengan diri sendiri.
- Kunci unik pasangan: dua UUID diurutkan lalu digabung `":"` (`ChatRoom.directKeyOf`). Unique index `direct_key` mencegah dua ruang pribadi untuk pasangan yang sama.
- Jika ruang sudah ada dan pemanggil anggotanya → kembalikan ruang itu (idempoten).
- Jika baru: simpan ruang + dua anggota (`OWNER` dan `MEMBER`), simpan amplop kunci versi 1, lalu kirim event SSE `room`.

### 5.2 Grup

`createGroupRoom` (`ChatService.java:121-154`):

- Jumlah anggota selain pembuat: 1 sampai 99 (konstanta `MAX_GROUP_MEMBERS = 100`, baris 22).
- Daftar anggota tidak boleh duplikat dan tidak boleh berisi pembuat.
- Semua anggota harus `ACTIVE`.
- Pembuat menjadi `OWNER`, sisanya `MEMBER`.
- Amplop kunci versi 1 harus disediakan untuk **setiap** anggota.

### 5.3 Kelola anggota dan rotasi kunci

- Hanya `OWNER`/`ADMIN` grup yang boleh menambah/mengeluarkan anggota (`requireGroupManager`, `ChatService.java:534-541`).
- Setiap perubahan keanggotaan **wajib** menyertakan amplop room key baru untuk seluruh anggota aktif, karena versi kunci naik (`rotateKeys`, baris 374-386).
- Anggota terakhir tidak boleh keluar dari grup (`ChatService.java:251-254`). Jika `OWNER` keluar, anggota tersisa pertama menjadi `OWNER` (baris 255-258).
- Admin tidak bisa mengeluarkan `OWNER`, dan admin tidak bisa mengeluarkan sesama admin (`ChatService.java:228-232`).
- Chat pribadi tidak bisa "ditinggalkan" (`ChatService.java:244-246`).

Mengapa rotasi? Karena anggota yang keluar tidak boleh lagi bisa membaca pesan baru. Dengan menaikkan versi kunci dan membagikan kunci baru hanya ke anggota aktif, mantan anggota tidak punya kunci versi terbaru.

## 6. Mengirim, mengubah, menghapus pesan

### 6.1 Validasi server sebelum menyimpan

`ChatService.validateMessagePayload` dan `canonicalIv` (`ChatService.java:565-596`):

| Aturan | Pesan error |
|--------|-------------|
| Ciphertext tidak kosong, maksimal 2.000.000 karakter | "Ciphertext pesan kosong atau terlalu besar" |
| Ciphertext harus Base64 valid dan setelah didekode ≥ 16 byte | "Ciphertext AES-GCM harus menyertakan authentication tag" |
| IV wajib Base64 dan setelah didekode tepat 12 byte | "IV AES-GCM harus berupa Base64 dari 12 byte" |
| `attachmentPath` harus kosong | "Lampiran chat harus dikirim sebagai ciphertext inline; path berkas tidak didukung" |
| `keyVersion` sama dengan versi kunci ruang saat ini | "Pesan harus memakai versi kunci ruang yang terbaru" |
| `keyVersion` tidak lebih kecil dari `minMessageKeyVersion` | "Ganti kunci ruang sebelum mengirim atau mengubah pesan" |

### 6.2 Nonce/IV tidak boleh berulang

`reserveNonce` (`ChatService.java:367-372`) mencatat setiap (room, keyVersion, IV) ke tabel `chat_message_nonces`. Jika IV pernah dipakai untuk versi kunci yang sama → ditolak.

Ini penting karena AES-GCM **hancur keamanannya** jika IV dipakai ulang dengan kunci yang sama. Database juga punya unique index `uq_chat_message_nonces_room_key_iv` sebagai pertahanan terakhir.

### 6.3 Alur kirim

`sendMessage` (`ChatService.java:263-290`):

1. Pengguna aktif + anggota ruang.
2. Validasi payload dan versi kunci.
3. Simpan pesan (ciphertext, IV kanonik, tipe, opsional `replyTo`).
4. Catat nonce.
5. Perbarui `updated_at` ruang.
6. Setelah transaksi **commit**, kirim SSE `message` ke semua anggota.

### 6.4 Ubah dan hapus

- Hanya pengirim yang boleh mengubah/menghapus (`ChatService.java:324-326`, `349-351`).
- Pesan terhapus tidak bisa diubah (baris 327-329).
- Mengubah pesan memakai versi kunci pesan itu, bukan versi ruang saat ini; tetap harus lolos `minMessageKeyVersion` dan nonce unik (baris 330-336).
- Menghapus pesan: `markDeleted()` mengosongkan ciphertext/IV (lihat entity), sehingga isi benar-benar hilang dari server, dan event SSE dikirim (baris 342-356).

## 7. Riwayat dan akses baca

- `GET /api/chat/rooms/{roomId}/messages?beforeAt=&beforeId=&limit=` mendukung pagination "sebelum" untuk memuat pesan lama.
- `beforeAt` dan `beforeId` harus dikirim bersamaan; `limit` 1–100 (default 50) (`ChatService.java:293-307`).
- `GET /api/chat/rooms` mengembalikan ringkasan ruang: versi kunci, pesan terakhir, dan jumlah belum dibaca berdasarkan `last_read_at` anggota (`ChatService.java:156-171`).
- `POST /api/chat/rooms/{roomId}/read` memperbarui `last_read_at` (`ChatService.java:309-315`).
- `RoomView.myKeys` hanya berisi amplop yang dibuat **setelah** anggota bergabung (`joinedAt`), sehingga anggota baru tidak menerima kunci versi lama yang tidak boleh ia baca (`ChatService.java:482-488`).

## 8. Notifikasi real-time (SSE)

Kelas: `backend/src/main/java/com/gakbisa/backend/service/ChatEventBroker.java`.

- `GET /api/chat/events` mendaftarkan `SseEmitter` untuk user yang login (`ChatController.java:29-32`).
- Batas langganan 25 menit, heartbeat komentar setiap 20 detik agar proxy tidak memutus koneksi diam (`ChatEventBroker.java:26-39`).
- Payload hanya penanda: `{"kind":"message|room","roomId":"...","message":{...}}`. Isi pesan yang disertakan tetap ciphertext yang sudah tersimpan, jadi E2EE tidak berubah (`ChatEventBroker.java:18-22`, `57-81`).
- Pengiriman dilakukan **setelah commit** (`publishAfterCommit`, `ChatService.java:388-405`). Jika transaksi gagal, tidak ada event yang dikirim.
- Emitter yang error/timeout otomatis dihapus dari daftar (`ChatEventBroker.java:95-105`).

Catatan arsitektur: broker ini in-memory. Kalau aplikasi dijalankan multi-instance, user yang terhubung ke instance A tidak akan menerima event yang dipublikasikan di instance B. Untuk skala besar perlu broker eksternal (Redis pub/sub, dsb.). Ini poin diskusi yang bagus.

## 9. Daftar endpoint chat

| Metode | Path | Fungsi |
|--------|------|--------|
| GET | `/api/chat/events` | SSE |
| POST | `/api/chat/keys` | Daftarkan kunci publik + cadangan terenkripsi |
| GET | `/api/chat/keys/me` | Kunci aktif sendiri (204 bila belum ada) |
| GET | `/api/chat/keys/users/{userId}` | Kunci publik pengguna lain |
| POST | `/api/chat/rooms/direct` | Buat/ambil ruang pribadi |
| POST | `/api/chat/rooms/group` | Buat grup |
| GET | `/api/chat/rooms` | Daftar ruang + unread |
| GET | `/api/chat/rooms/{roomId}` | Detail ruang + anggota + amplop kunci sendiri |
| PUT | `/api/chat/rooms/{roomId}/keys` | Rotasi kunci |
| POST | `/api/chat/rooms/{roomId}/members` | Tambah anggota (grup) |
| POST | `/api/chat/rooms/{roomId}/members/{userId}/remove` | Keluarkan anggota |
| POST | `/api/chat/rooms/{roomId}/leave` | Keluar grup |
| GET | `/api/chat/rooms/{roomId}/messages` | Riwayat (pagination) |
| POST | `/api/chat/rooms/{roomId}/messages` | Kirim pesan |
| PUT | `/api/chat/rooms/{roomId}/messages/{messageId}` | Ubah pesan |
| DELETE | `/api/chat/rooms/{roomId}/messages/{messageId}` | Hapus pesan |
| POST | `/api/chat/rooms/{roomId}/read` | Tandai sudah dibaca |

Sumber: `backend/src/main/java/com/gakbisa/backend/controller/ChatController.java:17-131`.

## 10. Batas kemampuan server (dan mengapa itu benar)

Server bisa:

- Mengetahui siapa mengirim kapan, ke ruang mana, ukuran ciphertext.
- Menolak pesan dengan IV berulang, versi kunci salah, atau payload tidak valid.
- Mengeluarkan anggota dari grup dan memaksa rotasi kunci.

Server **tidak** bisa:

- Membaca isi pesan (tidak punya room key).
- Membuka cadangan kunci privat (butuh frasa pemulihan yang tidak pernah dikirim).
- Memalsukan pesan sebagai pengguna lain tanpa kunci privat (tanda tangan tidak dipakai, tetapi untuk menulis pesan valid ia tetap butuh room key).

Keterbatasan yang jujur:

- Metadata (siapa, kapan, ruang) tidak dienkripsi.
- Keamanan bergantung pada kejujuran server saat mengirim kunci publik; tidak ada verifikasi sidik jari antar pengguna secara wajib. UI menyediakan `fingerprintPublicKey` (SHA-256, dikelompokkan 4 karakter) untuk verifikasi manual (`chat-crypto.js:81-84`).
- Kehilangan frasa + data browser = riwayat lama tidak bisa dipulihkan.

## 11. Pertanyaan belajar yang disarankan

1. Mengapa room key harus dibungkus per anggota, bukan disimpan sekali di server?
2. Apa akibatnya jika IV 12 byte dipakai ulang dengan kunci AES-GCM yang sama?
3. Mengapa `additionalData` pada cadangan memuat kunci publik?
4. Mengapa event SSE dikirim setelah commit, bukan sebelum?
5. Mengapa anggota yang keluar memaksa versi kunci naik?
6. Apa bedanya `currentKeyVersion` dan `minMessageKeyVersion`? Kapan masing-masing berubah?