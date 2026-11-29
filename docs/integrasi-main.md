# Catatan integrasi: `feature/backend-chat-e2ee` vs `main`

Diperbarui 2026-11-29. **Branch fitur sengaja tidak di-merge ke `main`.**
Dokumen ini bahan diskusi tim sebelum ada penggabungan.

## Kondisi saat ini

| | `feature/backend-chat-e2ee` | `main` |
| --- | --- | --- |
| Posisi | 8 commit di depan titik pisah | 5 commit di depan titik pisah |
| Ukuran perubahan sejak titik pisah | ~230 berkas | 169 berkas, +11.651 baris |
| Chat | SSE + `fetch` streaming, poll cadangan | WebSocket + moderasi chat + chat barter + chat grup belajar |
| CI GitHub Actions | ada (backend, Docker, crypto) | belum ada workflow |
| Deploy | Dockerfile, compose, `docs/deploy.md` | belum ada |
| Akun | lupa sandi + verifikasi email (V6 `auth_email`) | ada `MailConfig` + verifikasi kampus; alur lupa-sandi/reset belum ada |
| Panel admin | CRUD + verifikasi berskrip/tangkapan layar | ada fitur laporan/PRD lain (strike, eskalasi) |

Titik pisah: `26ee5fc`. Merge langsung menghasilkan **59 konflik**.

## Benturan terbesar

1. **Migrasi Flyway bentrok nomornya**, bukan cuma isinya:
   - Branch fitur: `V3__enforce_unique_chat_message_iv`, `V4__retain_chat_message_nonces`,
     `V5__profile_banner`, `V6__auth_email`.
   - `main`: `V3__skill_catalog`, `V4__barter_agreement_and_goals`, `V5__session_feedback`,
     `V6__disputes_and_verified_user`, `V7`–`V9` (grup belajar, umpan balik, follow-up).
   - `V2__chat_e2ee.sql` ada di kedua sisi; isinya perlu dibandingkan baris per baris
     sebelum menyimpulkan kompatibel.
2. **Dua implementasi chat hidup berdampingan**: `ChatController` bentrok total (add/add),
   `ChatService`, `User`, `UserDto`, `StartupInfo`, `README`, `.env.example` juga konflik.
   `main` membawa `WebSocketConfig`, `BarterChatController`, `ChatModerationController`,
   `StudyGroupChatController`; branch ini membawa `ChatEventBroker` (SSE).
3. `main` memakai folder `frontend/` + `tests/e2e/run.js`; branch ini memakai
   `legacy-spa/` + `legacy-thymeleaf/` dan halaman SSR penuh.

## Rekomendasi

Jangan merge seluruh branch sekaligus. Perlakukan branch ini sebagai **kumpulan
peningkatan terpisah** yang diport satu per satu di atas `main`:

1. **Keamanan & operasional (aman, tidak bergantung skema chat):**
   `ContentSecurityPolicy` + header di kedua security chain, `Dockerfile`,
   `docker-compose.yml`, `docs/deploy.md`, `.github/workflows/ci.yml`.
2. **Pemulihan akun:** `AccountSecurityController/Service`, `AuthToken*`, `MailService`,
   `V6__auth_email` → **renumber** (mis. `V10__auth_email`) setelah cek `main` belum punya.
3. **Perbaikan skema chat dari branch ini** (`V3` IV unik, `V4` nonce, `V5` banner profil):
   port ke `main` sebagai migrasi `V11`+ **setelah** memastikan `main` belum
   menegakkan aturan yang sama.
4. **Poles UX/a11y chat** (skeleton, `aria-live`, pratinjau lampiran, hapus pesan):
   port ke UI chat yang menang — perlu keputusan tim.

## Keputusan yang harus diambil tim

- Transport chat mana yang jadi acuan: **WebSocket (`main`)** atau **SSE (branch ini)**?
  Keduanya di atas basis E2EE yang sama; memelihara dua-duanya mahal.
- Siapa pemilik migrasi setelah nomor `V9` di `main` agar tidak bentrok lagi?
- Apakah `frontend/` (`main`) menggantikan `legacy-spa/` sepenuhnya?

## Hal yang sudah beres di branch ini dan tidak perlu diulang

CI hijau (backend Java 25, Docker image, unit crypto), regresi chat SSR/SSE lulus,
verifikasi CSP tanpa pelanggaran, panel admin terverifikasi desktop + mobile,
paket USB portabel (`jalankan-di-pc-lain/`) memakai jar terbaru.