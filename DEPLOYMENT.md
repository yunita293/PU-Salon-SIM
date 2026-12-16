# Deploy ke Cloudflare (Workers + D1) & Auto-Deploy dari GitHub

Panduan ini menghubungkan **website** (React + Vite) dan **API worker** ke Cloudflare,
memakai **Cloudflare D1** sebagai database, serta **Workers Builds** agar setiap
`git push` ke `main` otomatis build & deploy ulang.

> Arsitektur: satu Cloudflare Worker melayani aset statis (`dist/`) **dan** endpoint
> `/api/*`. Database memakai binding D1 bernama `DB`.

---

## 0. Prasyarat

- Akun Cloudflare (gratis cukup).
- Repo GitHub berisi project ini.
- **Akses Admin** ke repo untuk integrasi GitHub → Cloudflare.
- Node.js 18+ dan npm.

> ⚠️ **Penting soal kepemilikan repo.** Integrasi GitHub Cloudflare membutuhkan
> instalasi *Cloudflare GitHub App* pada akun/org pemilik repo, dan itu perlu hak
> **Admin**. Jika Anda hanya punya akses **Write** (mis. repo milik akun lain),
> lihat bagian [Opsi kepemilikan repo](#opsi-kepemilikan-repo).

---

## 1. Buat database D1

### Lewat CLI

```bash
npx wrangler login
npm run db:create
```

Perintah `db:create` mencetak `database_id`. Salin nilainya.

### Lewat Dashboard

1. Buka **Cloudflare Dashboard → Storage & Databases → D1 SQL Database**.
2. **Create database** → nama: `pu-salon-db`.
3. Buka database tersebut, salin **Database ID**.

### Pasang ID ke konfigurasi

Edit `wrangler.jsonc`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "pu-salon-db",
    "database_id": "GANTI_DENGAN_DATABASE_ID_ANDA",
    "migrations_dir": "migrations"
  }
]
```

Commit & push perubahan ini. Tanpa langkah ini, deploy akan gagal dengan pesan
`database not found` / `invalid database_id`.

> Tabel (`app_state`, `audit_logs`) juga dibuat otomatis oleh worker saat request
> pertama. Migrasi manual bersifat opsional tetapi disarankan (lihat langkah 4).

---

## 2. Hubungkan GitHub ke Cloudflare (auto-deploy)

1. Buka **Cloudflare Dashboard → Workers & Pages → Create**.
2. Pilih **Workers → Connect to Git** (Workers Builds).
3. Pilih akun GitHub dan repo project ini.
4. Atur build:
   - **Branch:** `main`
   - **Root directory:** `/` (default)
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Install command:** biarkan default (`npm ci` karena ada `package-lock.json`).
5. Simpan/hubungkan, lalu tunggu build pertama.

Setelah Worker bernama `pu-salon-sim` dibuat, setiap push ke `main` akan
menjalankan build + deploy otomatis. Pull request dapat menghasilkan preview
deployment (opsional, aktifkan di pengaturan build).

---

## 2B. Alternatif: GitHub Actions (auto-deploy tanpa Connect to Git)

Gunakan jalur ini jika Anda tidak ingin menghubungkan repo lewat dashboard
Cloudflare. Workflow sudah tersedia di `.github/workflows/deploy.yml` dan berjalan
setiap push ke `main` (atau manual).

**Sekali saja — buat API token Cloudflare:**

1. **Cloudflare Dashboard → My Profile → API Tokens → Create Token**.
2. Pilih **Create Custom Token**.
3. Permissions:
   - **Account → Workers Scripts → Edit** (wajib, untuk deploy)
   - **Account → D1 → Edit** (untuk binding/migrasi database)
   - *(opsional)* **Account → Account Settings → Read**
   - *(opsional)* **Zone → Workers Routes → Edit** jika memakai domain sendiri
4. **Account Resources:** pilih akun Anda.
5. **Create token**, lalu salin nilainya (hanya ditampilkan sekali).

**Sekali saja — simpan sebagai secret GitHub:**

1. Buka repo utama: `https://github.com/yunita293/PU-Salon-SIM-App`.
2. **Settings → Secrets and variables → Actions → New repository secret**.
3. Name: `CLOUDFLARE_API_TOKEN`, Value: token dari langkah di atas.
   *(Nama `CLOUDFLARE_API_TOKEN2` juga diterima oleh workflow — berguna jika nama
   pertama sudah terpakai.)*
4. *(opsional, jika punya >1 akun Cloudflare)* tambahkan secret
   `CLOUDFLARE_ACCOUNT_ID` dengan Account ID Anda.

**Jalankan:**

- Push ke `main` → workflow **Deploy ke Cloudflare** otomatis:
  `npm ci` → `npm run build` (termasuk security check) → `wrangler deploy`.
- Atau manual: **Actions → Deploy ke Cloudflare → Run workflow**.
- Jika Actions masih nonaktif di repo baru, buka tab **Actions** dan klik
  **I understand my workflows, go ahead and enable them**.

> Pada push pertama sebelum secret diset, workflow **tidak gagal**; ia menampilkan
> peringatan dan melewati deploy. Setelah secret ditambahkan, jalankan ulang
> workflow (atau push commit baru) untuk deploy.
>
> Secret `AUTH_SECRET` tetap tersimpan di Worker dan tidak terpengaruh deploy.

---

## 3. Set secret `AUTH_SECRET` (WAJIB)

Worker menandatangani token login dengan `AUTH_SECRET`. **Tanpa secret ini,
`/api/*` mengembalikan 500 dan aplikasi jatuh ke mode offline.**

### Lewat Dashboard (paling mudah)

1. **Workers & Pages → pu-salon-sim → Settings → Variables and Secrets**.
2. **Add** → Type: **Secret** → Name: `AUTH_SECRET`.
3. Value: string acak panjang. Contoh membuatnya:

   ```powershell
   # PowerShell
   [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
   ```

   ```bash
   # macOS/Linux
   openssl rand -hex 32
   ```
4. Simpan, lalu **Deploy ulang** (push commit baru atau tombol Retry deployment).

### Lewat CLI

```bash
npx wrangler secret put AUTH_SECRET
# tempel nilai acak saat diminta
```

> Secret tidak ikut terhapus saat deploy ulang. Jangan pernah menaruh nilainya di
> `wrangler.jsonc`, `.env` yang di-commit, atau frontend.

---

## 4. Terapkan migrasi database (wajib untuk auth)

```bash
npm run db:migrate          # remote (database Cloudflare)
npm run db:migrate:local    # untuk wrangler dev lokal
```

Migrasi yang harus ada:

| File | Isi |
| --- | --- |
| `0001_init.sql` | Tabel `app_state` & `audit_logs`. |
| `0002_auth.sql` | Tabel `users` (password ter-hash PBKDF2-SHA256), `login_attempts`, dan kolom `app_state.version` untuk deteksi konflik. |
| `0003_recovery.sql` | Kolom `users.recovery_hash` & `recovery_created_at` untuk opsi **Lupa Password**. Worker juga menambahkan kolom ini otomatis pada database lama. |

Jika belum login: `npm run cf:login`.

> Tanpa `0002_auth.sql`, worker tetap membuat tabel auth otomatis, tetapi
> menjalankan migrasi lebih aman dan idempoten.

---

## 5. Verifikasi

Contoh di bawah memakai subdomain workers.dev akun ini (`pusalon`).

```bash
# 1) Health check — publik
curl https://pu-salon-sim.pusalon.workers.dev/api/health
# => {"ok":true,"database":"pu-salon-db","keysCount":0}

# 2) Tanpa token harus 401
curl -i https://pu-salon-sim.pusalon.workers.dev/api/state
# => HTTP/1.1 401 Unauthorized
```

Lalu buka website:

1. **Kunjungan pertama:** layar akan menampilkan **“Buat Akun Owner”**. Isi nama,
   email, dan password (minimal 10 karakter, harus ada huruf + angka). Akun
   pertama otomatis menjadi Owner.
2. Setelah masuk, buka **Akun & Staf** untuk menambah akun Admin/Staf. Setiap
   akun dibuat dengan password sendiri — tidak ada password demo.
3. Pastikan dashboard tampil dan data termuat.
4. **Simpan kode pemulihan** yang muncul setelah akun Owner dibuat (16 karakter,
   ditampilkan sekali). Kode ini dipakai lewat tombol **“Lupa password?”** di
   halaman masuk. Kode untuk akun lain bisa dibuat Owner di **Akun & Staf →
   Kode Pemulihan**.
5. Tambah/ubah data, refresh, pastikan tersimpan (tersinkron ke D1).
6. Cek header keamanan aktif:

   ```bash
   curl -I https://pu-salon-sim.pusalon.workers.dev/
   # Content-Security-Policy, Strict-Transport-Security, X-Frame-Options: DENY, ...
   ```

> Header diatur oleh `public/_headers` yang disalin Vite ke `dist/` dan dibaca
> Cloudflare Workers Assets.

### Pemulihan darurat (Owner lupa password & kode pemulihan)

```bash
node scripts/reset-owner-password.mjs owner@salonanda.com "PasswordBaru123"
# atau: node scripts/reset-owner-password.mjs owner@salonanda.com --random
```

Skrip mencetak satu perintah `npx wrangler d1 execute ... --remote` berisi hash
PBKDF2 (format sama dengan worker). Jalankan perintah tersebut, lalu login dengan
password baru. Semua sesi lama akun itu otomatis berakhir.

---

## 6. Alur update sehari-hari

```bash
git add .
git commit -m "feat: ..."
git push origin main
```

GitHub Actions otomatis: `npm ci` → `npm run build` → `wrangler deploy`.
Lihat log di tab **Actions** repo Anda.

---

## 6B. Domain kustom (opsional)

Cloudflare Workers **hanya bisa memakai domain yang zona DNS-nya ada di akun
Cloudflare yang sama** dengan Worker. Jadi urutannya:

### 1) Siapkan domain sebagai zone

- **Beli/daftarkan domain** (mis. `pu-salon.id`, `salon-anda.com`).
- Di **Cloudflare Dashboard → Add a site**, masukkan domain, pilih plan **Free**.
- Di registrar, ganti **nameserver** ke dua NS dari Cloudflare
  (bentuknya `xxx.ns.cloudflare.com`). Tunggu status zone menjadi **Active**
  (biasanya 5–30 menit, maksimal 24 jam).

### 2) Pasang ke Worker

**Cara A — dashboard (tanpa commit):**

1. **Workers & Pages → pu-salon-sim → Settings → Domains & Routes**.
2. **Add → Custom domain**, isi `salon.domainanda.com` (atau apex `domainanda.com`).
3. **Add domain** — Cloudflare membuat record DNS-nya otomatis.
4. Tunggu status **Active** dan sertifikat SSL terbit (otomatis, gratis).

**Cara B — lewat config (ikut auto-deploy):**

Tambahkan di `wrangler.jsonc`:

```jsonc
  "routes": [
    { "pattern": "salon.domainanda.com", "custom_domain": true }
  ],
```

lalu commit & push. GitHub Actions akan deploy dan domain terpasang otomatis.
Tambahkan satu entri per hostname (mis. apex dan `www`).

**Cara C — CLI lokal:**

```bash
npm run cf:deploy
```

Setelah `routes` di atas ada di `wrangler.jsonc`, perintah ini langsung
memasang domainnya.

### 3) Verifikasi

```bash
curl https://salon.domainanda.com/api/health
curl -I https://salon.domainanda.com/
```

Yang harus benar:

- `/api/health` → `{"ok":true,...}`
- `/api/state` tanpa token → **401**
- Header keamanan tetap ada (`Content-Security-Policy`, `HSTS`, `X-Frame-Options`)
- Login demo berjalan dan data tersinkron ke D1 yang sama

> Setelah domain aktif, `pu-salon-sim.pusalon.workers.dev` tetap bisa
> dipakai sebagai alamat cadangan. Session login memakai `sessionStorage`
> per-origin, jadi user perlu login ulang di domain baru.

---

## Opsi kepemilikan repo

Jika Anda **bukan Admin** pada repo (mis. `lucrra/PU-Salon-SIM`):

- **Opsi A — Minta pemilik repo** menginstal Cloudflare GitHub App dan
  menghubungkan repo. Paling rapi, tapi butuh akses ke akun pemilik.
- **Opsi B — Fork (disarankan jika tidak bisa Opsi A):**
  1. Fork repo ke akun GitHub Anda.
  2. Hubungkan **fork** tersebut ke Cloudflare Workers Builds.
  3. Untuk menarik update dari repo asli, gunakan tombol **Sync fork** di GitHub
     lalu push/merge ke fork Anda.
- **Opsi C — Deploy via CLI** dari komputer Anda (`npm run cf:deploy`). Tidak
  auto-deploy, tapi tidak butuh integrasi GitHub. Bisa dikombinasikan dengan
  GitHub Actions **hanya jika** Anda punya hak Admin untuk menambah repository
  secret (`CLOUDFLARE_API_TOKEN`).

---

## Troubleshooting

| Gejala | Penyebab & solusi |
| --- | --- |
| `database not found` / `invalid database_id` | `database_id` di `wrangler.jsonc` belum diganti dengan milik akun Anda. |
| Build gagal `wrangler: command not found` | Pastikan `wrangler` ada di `devDependencies` dan `npm ci` berjalan. Alternatif deploy command: `npx wrangler@4.170.0 deploy`. |
| `/api/*` balas `500 AUTH_SECRET belum dikonfigurasi` | Set secret `AUTH_SECRET` (langkah 3), lalu deploy ulang. |
| Login sukses tapi `/api/state` 401 | Token tidak diterbitkan / secret berubah. Logout lalu login ulang; pastikan `AUTH_SECRET` konsisten. |
| Website tampil tapi data tidak tersinkron | Cek DevTools → Network: apakah `/api/state` 200 setelah login? Jika 401/500, perbaiki secret. Aplikasi otomatis offline bila API gagal. |
| Halaman refresh 404 | Pastikan `assets.not_found_handling` = `single-page-application` (sudah diatur). |
| Tidak bisa menghubungkan repo | Butuh Admin repo. Lihat [Opsi kepemilikan repo](#opsi-kepemilikan-repo). |

---

## Perintah berguna

```bash
npm run cf:login         # login Cloudflare (OAuth browser)
npm run cf:whoami        # cek akun yang aktif
npm run cf:dev           # jalankan worker + assets lokal (butuh .dev.vars)
npm run cf:deploy        # build tidak otomatis; jalankan npm run build dulu jika perlu
npm run db:create        # buat D1
npm run db:migrate       # migrasi remote
npm run db:migrate:local # migrasi lokal
```

Untuk `cf:dev`, salin `.dev.vars.example` → `.dev.vars` lalu isi `AUTH_SECRET`
lokal (file `.dev.vars` sudah di-ignore).

---

## Catatan keamanan

- `AUTH_SECRET` hanya di Cloudflare Secret / `.dev.vars`, tidak pernah di repo.
- **Tidak ada akun demo.** Akun dibuat lewat layar setup pertama atau menu
  **Akun & Staf** oleh Owner. Password disimpan sebagai hash PBKDF2-SHA256 +
  salt di tabel `users` D1.
- Mutasi state dicatat di `audit_logs`; staf menerima PII pelanggan tersamarkan
  dan tidak bisa membaca `finances`.
- Opsional: set `PBKDF2_ITERATIONS` (mis. `100000`) sebagai variable Worker jika
  ingin menyesuaikan biaya hashing. Default `100000`.
- Detail kontrol & batasan ada di [`SECURITY.md`](SECURITY.md).
