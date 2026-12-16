# Kebijakan & Catatan Keamanan

Dokumen ini menjelaskan kontrol keamanan yang diterapkan pada **PU Salon & Barbershop ERP SIM**, batasannya, serta langkah yang wajib dilakukan sebelum dipakai dengan data pelanggan nyata.

---

## 1. Hasil audit singkat

- **API key / secret:** tidak ditemukan API key, private key, token, atau kredensial lain yang ter-hardcode di source maupun riwayat git.
- **Arsitektur:** frontend React (offline-first via `localStorage`) + Cloudflare Worker dengan database D1. Endpoint `/api/*` dilindungi token bertanda tangan dan otorisasi per-role **di server**.
- **Autentikasi:** akun disimpan di tabel `users` D1. Password ter-hash **PBKDF2-SHA256 + salt acak**, tidak pernah disimpan atau dikirim sebagai teks biasa.
- **Risiko tersisa:** data pelanggan masih disimpan plaintext di D1 (lihat bagian 3). Masking PII di server mencegah staf melihat data sensitif lewat API, tetapi pemilik database tetap dapat membacanya.

---

## 2. Kontrol yang sudah diterapkan

### 2.1 Manajemen secret

- `.gitignore` mengabaikan `.env`, `.env.*`, `.dev.vars`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.keystore`, dan folder `secrets/`.
- `.env.example` hanya berisi placeholder. **Hanya variabel `VITE_*` yang boleh ada di frontend**, karena semuanya ikut ter-bundle ke JavaScript publik.
- `npm run security:check` memindai source untuk pola API key (AWS, Google, Stripe, OpenAI, GitHub, Slack, private key, URL database) dan memastikan tidak ada file `.env` yang ter-track git.
- `AUTH_SECRET` disimpan sebagai **Cloudflare Secret** (`wrangler secret put AUTH_SECRET`) atau di `.dev.vars` lokal yang di-ignore. Nilainya tidak pernah masuk repo.

> Secret sungguhan (payment gateway, WhatsApp API, database) harus disimpan di backend/serverless function dan diakses melalui endpoint API, bukan di bundle frontend.

### 2.2 Sesi & autentikasi

- **Tidak ada kredensial hardcoded.** Sebelumnya tersedia akun demo `demo123`; akun tersebut sudah dihapus dari kode. User dibuat lewat setup awal atau menu **Akun & Staf**.
- Password di-hash **PBKDF2-SHA256** dengan salt 16 byte acak. Jumlah iterasi disimpan di dalam hash sehingga bisa dinaikkan tanpa memaksa reset semua password. Default 100.000; bisa diatur lewat variabel `PBKDF2_ITERATIONS`.
- Token login adalah **HMAC-SHA256** berisi `uid`, `role`, versi token, dan waktu kedaluwarsa (12 jam). Ditandatangani `AUTH_SECRET`.
- Setiap request memverifikasi ulang token ke D1: user nonaktif, role berubah, atau password direset **langsung mencabut akses** tanpa menunggu token kedaluwarsa.
- Status login, role, staf aktif, dan profil sesi disimpan di **`sessionStorage`**, bukan `localStorage`. Sesi hilang saat tab/browser ditutup.
- **Auto-logout setelah 30 menit tanpa aktivitas** (mouse, keyboard, sentuhan, scroll).
- **Rate limit login:** maksimal 8 kegagalan per email dan 40 kegagalan per IP dalam 15 menit (IP dipisah agar satu jaringan NAT tidak memblokir semua akun). Kegagalan dicatat di `login_attempts` dan dibersihkan otomatis setelah 1 hari.
- Endpoint setup (`/api/auth/setup`) otomatis mati setelah ada user pertama, sehingga tidak bisa dipakai untuk membuat Owner tambahan tanpa izin.
- **Opsi "Lupa Password" memakai kode pemulihan.** Saat Owner pertama dibuat, server membuat kode acak 16 karakter dan menampilkannya **sekali**; kode disimpan sebagai hash PBKDF2 (kolom `users.recovery_hash`). Owner dapat membuat/mengganti kode akun mana pun dari **Akun & Staf → Kode Pemulihan**.
- `POST /api/auth/recover` (publik) memverifikasi email + kode pemulihan, lalu mengganti password, menaikkan `token_version` (semua sesi lama berakhir), **merotasi kode pemulihan**, dan mencatat `RECOVER_PASSWORD` di audit log. Endpoint memakai batas percobaan yang sama dengan login (8 per email / 40 per IP per 15 menit). Kode lama otomatis tidak berlaku setelah dipakai.
- Jika Owner benar-benar kehilangan password **dan** kode pemulihan, pemulihan darurat dilakukan oleh operator dengan `node scripts/reset-owner-password.mjs` (mencetak perintah SQL berisi hash PBKDF2; tidak menyimpan kredensial apa pun di repo).

### 2.3 Data sensitif pelanggan (PII)

- **Masking dilakukan di server.** Saat role Staf meminta `/api/state`, field `phone`, `address`, `birthDate`, dan `notes` pada `customers` sudah tersamarkan. Data asli tidak pernah dikirim ke browser staf.
- Saat staf menyimpan `customers`, server mengembalikan PII milik pelanggan lama dari database sehingga nilai tersamarkan tidak menimpa data asli.
- **Mode Privasi aktif secara default** di UI. Tombol **Tampilkan Data** hanya tersedia untuk **Owner/Admin**.
- Staf tidak menerima key `finances` sama sekali dari API.
- Ekspor CSV (Keuangan & SCM) menetralkan **formula injection** (`=`, `+`, `-`, `@`) agar tidak dieksekusi saat dibuka di Excel/Google Sheets.
- Tautan eksternal memakai `rel="noopener noreferrer"`.

### 2.4 Header keamanan (Vercel & Cloudflare)

- **Cloudflare:** `public/_headers` (disalin Vite ke `dist/_headers`) mengirim header untuk semua aset statis.
- **Vercel:** `vercel.json` mengirim header yang sama untuk deployment Vercel.

Header yang dikirim:

- `Content-Security-Policy` (script hanya dari origin sendiri, frame dilarang, object dilarang).
- `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options: DENY`.
- `Referrer-Policy: no-referrer`, `Permissions-Policy` (kamera/mikrofon/lokasi/payment dimatikan).
- `Cross-Origin-Opener-Policy`, `X-Permitted-Cross-Domain-Policies`.

### 2.5 API D1 (Cloudflare Worker)

- `POST /api/auth/login` memverifikasi password terhadap hash di tabel `users`, lalu mengembalikan **bearer token HMAC-SHA256** (masa berlaku 12 jam).
- Endpoint publik hanya `/api/health`, `/api/auth/status`, `/api/auth/login`, `/api/auth/setup` (aktif hanya saat belum ada user), dan `/api/auth/recover` (wajib email + kode pemulihan yang sah).
- **Semua endpoint `/api/*` lain wajib token.** Tanpa token yang valid, `/api/state` mengembalikan **401 Unauthorized**.
- Matriks otorisasi:

  | Aksi | Owner | Admin | Staf |
  | --- | --- | --- | --- |
  | Baca semua state | ✅ | ✅ | ✅ kecuali `finances` |
  | Tulis semua state | ✅ | ✅ | hanya `appointments`, `transactions`, `customers` |
  | Lihat PII asli | ✅ | ✅ | ❌ (tersamarkan) |
  | Bulk write / reset state | ✅ | ✅ / ❌ | ❌ |
  | Kelola akun (buat, role, nonaktif, reset password, kode pemulihan) | ✅ | baca daftar saja | ❌ |

- **Audit log:** login, setup, setiap tulis/bulk/reset state, perubahan user, perubahan email, reset password, pembuatan kode pemulihan, pemulihan via kode (`RECOVER_PASSWORD`), dan penonaktifan dicatat di `audit_logs` (aktor, role, detail).
- **Kontrol konflik:** setiap key di `app_state` punya `version`. Client mengirim `baseVersion`; jika sudah berubah, server mengembalikan **409 `VERSION_CONFLICT`** beserta versi terbaru, bukan menimpa diam-diam.
- Owner terakhir yang aktif tidak bisa dinonaktifkan/dihapus, dan user tidak bisa menonaktifkan/menghapus akun sendiri.
- Token disimpan di `sessionStorage` dan dihapus saat logout/auto-logout. Frontend tetap bisa dipakai offline (tanpa worker) memakai `localStorage`.
- `role` dan `activeStaffId` **tidak** disinkronkan ke D1 karena bersifat sesi perangkat.

---

## 3. Batasan penting

- **Token bearer disimpan di `sessionStorage`** sehingga rentan jika terjadi XSS; CSP ketat membantu tetapi bukan jaminan. Alternatif yang lebih kuat adalah cookie `HttpOnly`, `Secure`, `SameSite=Strict`.
- **Data pelanggan disimpan plaintext di D1.** Masking mencegah staf melihat PII lewat API, tetapi siapa pun dengan akses ke dashboard Cloudflare atau file backup D1 dapat membacanya. Enkripsi at-rest/field-level belum diterapkan.
- **Belum ada MFA** untuk Owner/Admin.
- **Belum ada audit akses baca PII** (audit hanya mencatat mutasi dan login).
- **Mode offline** menyimpan salinan state di `localStorage` perangkat; perangkat bersama harus logout dan dibersihkan secara manual.
- Rate limit memakai D1, bukan storage terdistribusi; cukup untuk salon kecil, tetapi bukan pertahanan DDoS menyeluruh (Cloudflare tetap melindungi di edge).

---

## 4. Checklist sebelum produksi (yang sudah vs belum)

Sudah:

- [x] Autentikasi server-side dengan password ter-hash (PBKDF2-SHA256 + salt).
- [x] Otorisasi per-role di server + masking PII di server.
- [x] Audit log mutasi dan login.
- [x] Rate limit login dan pencabutan token saat reset/nonaktif.
- [x] Deteksi konflik tulis (optimistic concurrency).
- [x] Tidak ada kredensial demo di kode.
- [x] Security header & security check di build.

Belum / opsional:

- [ ] Cookie `HttpOnly` + MFA untuk Owner/Admin.
- [ ] Enkripsi at-rest untuk kolom PII dan audit akses baca PII.
- [ ] Persetujuan pelanggan (consent) dan mekanisme hapus data (right to erasure).
- [ ] Rotasi `AUTH_SECRET` berkala dan secret scanning (mis. gitleaks) di CI.
- [ ] Uji beban/CPU untuk iterasi PBKDF2 di paket Workers yang dipakai.

---

## 5. Melaporkan masalah keamanan

Jangan membuka issue publik untuk temuan sensitif. Hubungi pemilik repositori secara privat dan sertakan langkah reproduksi, dampak, serta saran perbaikan.
