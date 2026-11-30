# 03 — Modul Domain dan Aturan Bisnis

Dokumen ini menguraikan fitur-fitur utama beserta aturan yang benar-benar ditegakkan kode. Chat E2EE dibahas terpisah di [04-chat-e2ee.md](04-chat-e2ee.md).

## 1. Profil, keahlian, dan media

### 1.1 Profil

- Hanya pemilik atau ADMIN yang boleh mengubah profil (`backend/src/main/java/com/gakbisa/backend/service/UserService.java:49-61`).
- Profil publik hanya tersedia untuk akun `ACTIVE`; akun ditangguhkan menghasilkan "tidak ditemukan" (`UserService.java:146-150`).
- Reputasi dihitung saat diminta, tidak disimpan sebagai kolom: rata-rata rating (dibulatkan 1 desimal), jumlah ulasan diterima, jumlah portofolio (`UserService.java:128-140`).

### 1.2 Keahlian pengguna

- Tipe: `OFFER` (diajarkan) atau `WANT` (ingin dipelajari); level: `BEGINNER`, `INTERMEDIATE`, `ADVANCED`.
- Kombinasi user + skill + tipe unik; duplikat ditolak dengan pesan jelas (`UserService.java:71-87`).
- Pengguna boleh memilih skill dari katalog **atau** mengetik nama baru. Nama baru otomatis dibuat di kategori "Lainnya" agar tidak memblokir pengguna; admin tetap bisa merapikan kategorinya (`UserService.java:89-116`).
- Menghapus keahlian hanya boleh oleh pemiliknya (`UserService.java:118-126`).

### 1.3 Foto profil dan banner (contoh PBO di proyek)

Tujuannya: menolak file yang menyamar sebagai gambar, dan memudahkan penambahan format baru.

Struktur kelas di `backend/src/main/java/com/gakbisa/backend/service/image/`:

```
ProfileImageFormat (interface)          → extension(), label(), matches(byte[])
        ▲
SignatureImageFormat (abstract)         → menyimpan extension/label, helper bytesAt()
        ▲
PngImageFormat | JpegImageFormat | WebpImageFormat   → masing-masing override matches()

ImageFormatRegistry                     → menyuntik List<ProfileImageFormat>,
                                          detect() mengembalikan format pertama yang cocok
```

- Interface kontrak: `ProfileImageFormat.java:4-11`.
- Abstract class berisi perilaku bersama dan pembacaan signature: `SignatureImageFormat.java:4-34`.
- Implementasi PNG: `PngImageFormat.java:7-16`.
- Registry memakai polimorfisme: menambah format = menambah satu subclass `@Component`, tanpa mengubah pemanggil (`ImageFormatRegistry.java:8-26`).
- Pemakaian di `ProfileMediaService`:
  - avatar maksimal 5 MB, banner maksimal 10 MB (`backend/src/main/java/com/gakbisa/backend/service/ProfileMediaService.java:21-22`).
  - file dibaca, lalu dideteksi dari isi (bukan ekstensi). Jika tidak cocok: "Hanya JPG, PNG, atau WEBP yang diperbolehkan" (`ProfileMediaService.java:60-68`).
  - disimpan ke `uploads/profile-media/<avatar|banner>/<userId>-<uuid>.<ext>` di bawah folder yang dikonfigurasi (`ProfileMediaService.java:70-83`).
  - URL lama dihapus saat mengganti, agar tidak menumpuk file yatim; penghapusan dibatasi ke dalam root media (`ProfileMediaService.java:77-98`).
  - URL publik berbentuk `/media/profile/<kind>/<file>`, dilayani sebagai resource statis (`ProfileMediaConfig`).

Catatan: portofolio memakai jalur berbeda (Supabase Storage + `MagicType`), bukan paket `image` ini. Jangan campur keduanya.

## 2. Katalog skill

- `SkillCategory` → banyak `Skill`. Katalog publik bisa dibaca tamu lewat `GET /api/skills` dan `/api/categories` (GET saja).
- Admin dapat menambah/mengubah/menghapus kategori dan skill lewat `/admin/categories` atau `/api/admin/categories|skills` (`AdminService`).
- Skill yang sudah dipakai `user_skills` tidak bisa dihapus sembarangan; aturan ini dijaga service/repository dan pesan errornya diteruskan ke admin (`AdminService.deleteSkill`, `backend/src/main/java/com/gakbisa/backend/service/AdminService.java:149`).

## 3. Matching (rule-based, maksimal 100 poin)

Kelas: `backend/src/main/java/com/gakbisa/backend/service/MatchingService.java`.

### 3.1 Bobot

| Komponen | Poin | Kapan diberikan |
|----------|------|-----------------|
| Kecocokan kebutuhan utama | 50 | Salah satu `WANT` kita ada di `OFFER` kandidat (dihitung sekali walau ada beberapa yang cocok) |
| Barter dua arah | 30 | Salah satu `WANT` kandidat ada di `OFFER` kita |
| Kesesuaian level | 10 | Level kandidat pada skill yang kita butuhkan ≥ level yang kita minta |
| Kelengkapan profil | 5 | Bio terisi (2) dan/atau punya portofolio (3 tambahan) |
| Reputasi | 5 | `round(5 × rata-rata/5)`; pengguna tanpa ulasan mendapat 3 (netral) |
| **Total maksimum** | **100** | Skor di-clamp ke 100 |

Konstanta: `MatchingService.java:35-40`; perhitungan: baris 76-143.

### 3.2 Aturan seleksi

- Diri sendiri dan akun `SUSPENDED` dilewati (`MatchingService.java:68-70`).
- Kandidat **tanpa satu pun irisan skill** tidak masuk hasil. Pengecekan berhenti sebelum query portofolio/ulasan agar tidak membuang kerja (`MatchingService.java:117-120`).
- Hasil diurutkan skor menurun, jumlah dibatasi 1–50 (input di-clamp), dashboard meminta 4, halaman matching meminta 20 (`MatchingService.java:65`; `WebController.java:241`, `WebController.java:250`).
- Alasan ditampilkan ke pengguna dalam bahasa Indonesia: "Menawarkan X", "Dua arah · X", "Level sesuai", "Ada portofolio"/"Bio terisi", "Pengguna baru"/"Rating x/5" (`MatchingService.java:94-140`).
- Pencarian di halaman `/matching` memfilter hasil berdasarkan nama, kampus, atau teks alasan (`WebController.java:247-258`).

### 3.3 Biaya komputasi

Algoritma memuat semua user (`users.findAll()`) dan untuk setiap kandidat memuat skill, lalu (jika relevan) menghitung portofolio dan rata-rata rating. Untuk data kecil ini sederhana dan mudah diaudit; untuk data besar perlu query agregat/batch. Ini contoh trade-off yang baik untuk didiskusikan saat presentasi.

## 4. Barter: state machine dan aturan pengiriman

### 4.1 Status dan transisi

`backend/src/main/java/com/gakbisa/backend/domain/BarterStatus.java:6-19`:

```
PENDING ──▶ ACCEPTED ──▶ COMPLETED
   │            │
   ├──▶ REJECTED └──▶ CANCELLED
   └──▶ CANCELLED
```

- Transisi hanya lewat `canTransitionTo`; status terminal (`REJECTED`, `CANCELLED`, `COMPLETED`) tidak punya tujuan keluar.
- `BarterService.transition` menolak transisi tidak sah dengan pesan yang menyebut status asal dan tujuan (`BarterService.java:145-151`).

### 4.2 Aturan saat mengirim permintaan

`BarterService.send` (`BarterService.java:48-86`):

1. Tidak boleh ke diri sendiri.
2. `offeredUserSkillId` harus milik pengirim dan bertipe `OFFER`.
3. `wantedUserSkillId` harus milik pengirim dan bertipe `WANT`.
4. Skill yang ingin dipelajari **harus benar-benar ada di daftar OFFER target**.
5. Tidak boleh ada permintaan `PENDING`/`ACCEPTED` yang sama (target + skill yang sama).
6. Simpan `PENDING`, lalu notifikasi ke target.

### 4.3 Respons, batal, selesai

- Hanya target yang boleh menerima/menolak (`BarterService.java:88-99`).
- Hanya pengirim yang boleh membatalkan; pembatalan juga membatalkan semua sesi `SCHEDULED`/`ONGOING` milik barter itu (`BarterService.java:101-114`).
- `complete` dipanggil otomatis oleh `SessionService` saat syaratnya terpenuhi, bukan oleh pengguna langsung (`BarterService.java:116-122`).
- Baris dikunci saat mengubah status (`findByIdForUpdate`) untuk menghindari dua aksi bersamaan menghasilkan status tidak konsisten (`BarterService.java:139-143`).
- Detail barter hanya untuk dua pihak (`BarterService.java:165-173`).

## 5. Sesi belajar

Kelas: `backend/src/main/java/com/gakbisa/backend/service/SessionService.java`.

### 5.1 Menjadwalkan

- Hanya untuk barter `ACCEPTED` (`SessionService.java:52-55`).
- Hanya peserta barter (`requireParticipant`).
- Waktu harus di masa depan (`SessionService.java:57-59`).
- Durasi 15–240 menit divalidasi Bean Validation pada DTO (`backend/src/main/java/com/gakbisa/backend/dto/SessionCreateRequest.java:13-15`).
- Penyedia meeting:
  - `JITSI` (default): room `gakbisa-` + 20 karakter acak, URL `https://meet.jit.si/<room>` (`SessionService.java:30`, `71-76`).
  - `EXTERNAL_LINK`: room `ext-` + 16 karakter acak, URL dari pengguna. URL divalidasi hanya http/https, punya host, tanpa userinfo, maksimal 2048 karakter (`WebController.java:430-446`).

### 5.2 Status sesi

`SessionStatus`: `SCHEDULED → ONGOING → COMPLETED`, dengan `CANCELLED` sebagai jalan keluar.

Aturan di `SessionService.setStatus` (`SessionService.java:102-155`):

- `ONGOING` hanya dari `SCHEDULED`, dan hanya jika waktu sekarang berada dalam **±60 menit** dari jadwal.
- `COMPLETED` hanya dari `SCHEDULED` atau `ONGOING`; mengisi `completedAt`.
- `COMPLETED` tidak bisa dibatalkan.
- Saat selesai/batal, service memeriksa semua sesi milik barter: jika tidak ada lagi yang `SCHEDULED`/`ONGOING` dan minimal satu `COMPLETED`, barter otomatis menjadi `COMPLETED` (`SessionService.java:142-153`).
- Setiap perubahan status mengirim notifikasi ke pihak lain.

### 5.3 Penjadwalan ulang

Hanya sesi `SCHEDULED`, hanya peserta, hanya barter `ACCEPTED`, waktu baru harus di masa depan (`SessionService.java:86-100`).

### 5.4 Akses meeting

`JitsiMeetingService.accessFor` memastikan hanya peserta sesi yang mendapat akses; endpoint web mengembalikan `Cache-Control: no-store` agar URL meeting tidak tersimpan di cache browser/proxy (`WebDataController.java:52-56`).

## 6. Ulasan dan reputasi

Kelas: `backend/src/main/java/com/gakbisa/backend/service/ReviewService.java`.

- Hanya untuk sesi `COMPLETED` (`ReviewService.java:41-43`).
- Reviewer harus peserta sesi; reviewee otomatis pihak lain (`ReviewService.java:44-52`).
- Satu ulasan per reviewer per sesi. Dicek di service **dan** dijaga constraint unique di database; pelanggaran menghasilkan pesan "Ulasan duplikat" (`ReviewService.java:53-70`).
- Rating 1–5, komentar maksimal 2000 karakter (`ReviewRequest.java` / `backend/src/main/java/com/gakbisa/backend/dto/ReviewCreateRequest.java:12-13`).
- Setelah tersimpan, reviewee mendapat notifikasi bertipe `REVIEW`.
- Reputasi tidak disimpan; dihitung dari rata-rata rating saat profil dibuka (`UserService.reputation`).

## 7. Notifikasi

Kelas: `backend/src/main/java/com/gakbisa/backend/service/NotificationService.java`.

- Tipe: `BARTER`, `SESSION`, `REVIEW`, `MODERATION` (`NotificationService.java:17-20`).
- Inbox mengambil maksimal 50 terbaru (`NotificationService.java:38-41`).
- Hanya pemilik notifikasi yang boleh menandai dibaca (`NotificationService.java:43-52`).
- "Tandai semua dibaca" mengiterasi yang belum dibaca (`NotificationService.java:59-65`).
- Notifikasi dibuat di dalam transaksi aksi terkait, sehingga jika aksi gagal, notifikasi ikut batal.

## 8. Portofolio dan Supabase Storage

Kelas: `PortfolioService` dan `SupabaseStorageService`.

### 8.1 Unggah

Alur `PortfolioService.upload` (`backend/src/main/java/com/gakbisa/backend/service/PortfolioService.java:44-93`):

1. Judul wajib, file tidak kosong, ukuran ≤ 50 MB (`MAX_FILE_SIZE_BYTES`).
2. Tipe dideteksi dari **isi file** (`MagicType.detect`), bukan dari ekstensi atau `Content-Type` browser.
3. Jenis yang didukung: JPG, PNG, WEBP, PDF, MP4, WEBM (`backend/src/main/java/com/gakbisa/backend/service/MagicType.java:5-46`).
4. Tipe hasil deteksi harus ada di daftar `ALLOWED_MIME_TYPES`.
5. Jika browser mengirim `Content-Type`, kategorinya harus cocok dengan hasil deteksi (misalnya sama-sama `image/*`) (`PortfolioService.java:190-196`).
6. Metadata disimpan lebih dulu dengan path `pending`, file diunggah ke Supabase, lalu path final `userId/portfolioId/namaAman` disimpan.
7. Jika unggah gagal, baris metadata dihapus agar tidak ada data yatim (`PortfolioService.java:88-92`).

Nama file diamankan: hanya alfanumerik, titik, dash, underscore; maksimal 100 karakter (`PortfolioService.java:181-188`).

### 8.2 Akses file

- Portofolio `PUBLIC`: pemilik file path dikembalikan; penampil membentuk URL publik bucket.
- Portofolio `PRIVATE`: hanya pemilik/admin; penampil mendapat **signed URL 10 menit** (`PortfolioService.java:105-113`).
- Isi file dialirkan lewat backend (`/web/portfolios/{id}/content`) dengan `no-store`, sehingga aturan visibilitas tetap berlaku walau bucket tidak publik.
- Service key Supabase hanya ada di server, tidak pernah dikirim ke browser (`SupabaseStorageService.java:19-23`).
- Hapus portofolio: metadata dihapus lebih dulu; kegagalan hapus objek storage hanya dicatat agar alur utama tidak gagal (`PortfolioService.java:164-175`).

## 9. Admin dan moderasi

Kelas: `AdminService`.

- Laporan (`reports`) bertipe target `PORTFOLIO` atau `USER`, status `OPEN → REVIEWING → RESOLVED/DISMISSED`.
- Mahasiswa membuat laporan lewat `POST /reports` (form) atau `/api/reports`.
- Admin meninjau laporan: keputusan `RESOLVED`/`DISMISSED`, dengan opsi menyembunyikan portofolio dan/atau menangguhkan user (`AdminService.reviewReport`, `backend/src/main/java/com/gakbisa/backend/service/AdminService.java:227`).
- Admin dapat mencari user dengan filter role/status, membuat akun, mengubah data, menangguhkan/mengaktifkan, dan aksi massal. Aksi massal melaporkan jumlah diperbarui vs dilewati (akun yang dilindungi) (`WebController.java:839-851`).
- Dashboard admin meringkas jumlah user, portofolio, barter, sesi, dan laporan terbuka (`AdminService.dashboardSummary`, baris 471; `WebController.java:748-758`).
- Admin tidak boleh menangguhkan/menghapus dirinya sendiri atau akun yang dilindungi; aturan ini ada di `AdminService` dan pesan errornya diteruskan ke UI.

## 10. Dashboard pengguna

`WebController.dashboard` menghitung kelengkapan profil dengan bobot berikut (`WebController.java:224-233`):

| Bagian | Bobot |
|--------|-------|
| Bio terisi | 20 |
| Kampus terisi | 10 |
| Avatar ada | 10 |
| Minimal satu skill OFFER | 20 |
| Minimal satu skill WANT | 20 |
| Minimal satu portofolio | 20 |
| **Total** | **100** |

Dashboard juga menampilkan jumlah barter `PENDING`, sesi aktif (`SCHEDULED`/`ONGOING`), notifikasi belum dibaca, 4 kandidat match teratas, dan 3 notifikasi terbaru.

## 11. Pertanyaan belajar yang disarankan

1. Mengapa pengecekan "target benar-benar menawarkan skill yang diminta" diletakkan di service, bukan hanya di form?
2. Apa akibatnya jika `MatchingService` memberi 50 poin untuk setiap skill yang cocok, bukan sekali?
3. Mengapa pembatalan barter juga harus membatalkan sesi aktif?
4. Mengapa deteksi tipe file memakai magic bytes, dan apa risiko jika hanya memakai ekstensi?
5. Di mana tepatnya PBO (interface, abstract class, overriding, polimorfisme) terlihat pada paket `service/image`?
6. Mengapa reputasi dihitung on-demand, bukan disimpan di tabel `users`? Apa untung/ruginya?