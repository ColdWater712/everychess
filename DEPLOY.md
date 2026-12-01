# Deploy EveryChess: Neon + Railway + Vercel

```
Browser ── Vercel (Next.js) ── /api/* ──> Railway "api" (FastAPI) ──> Neon (PostgreSQL)
                                          Railway "worker" (Stockfish) ──┘
```

Urutannya: Neon dulu (butuh alamat database), lalu Railway (butuh alamat database, menghasilkan alamat API), lalu Vercel (butuh alamat API). Semua langkah dilakukan di dashboard masing-masing, sekitar 20–30 menit.

Pilih wilayah Singapura di ketiganya supaya dekat dengan pengguna di Indonesia.

## 1. Neon (database)

1. Daftar di [neon.com](https://neon.com) (bisa memakai akun GitHub).
2. Buat project: nama `everychess`, Postgres 17, region **AWS Asia Pacific (Singapore)**.
3. Di halaman project, klik **Connect**. Matikan **Connection pooling**, lalu salin connection string. Bentuknya:
   ```
   postgresql://neondb_owner:xxxx@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require
   ```
   Tempel apa adanya; backend mengubah sendiri formatnya untuk asyncpg. String dengan pooling (`-pooler` di host) juga didukung, tetapi koneksi langsung lebih sederhana untuk aplikasi sekecil ini.
4. Simpan string ini sebagai rahasia. Jangan di-commit ke repositori.

Paket gratis Neon: 100 CU-jam per bulan, penyimpanan 1 GB, database tidur setelah 5 menit tanpa aktivitas (permintaan pertama setelahnya sedikit lebih lambat).

## 2. Railway (API dan worker)

Kedua layanan dibangun dari `backend/Dockerfile` yang sama. Bedanya hanya perintah start.

### 2a. Layanan `api`

1. Daftar di [railway.com](https://railway.com) dengan akun GitHub.
2. **New Project → Deploy from GitHub repo → ColdWater712/everychess.** Izinkan aplikasi Railway membaca repositori bila diminta.
3. Buka layanan yang terbentuk, ganti namanya menjadi `api`, lalu di **Settings**:
   - **Root Directory:** `/backend`
   - **Watch Paths:** `/backend/**` (supaya perubahan frontend tidak membangun ulang backend)
   - **Region:** Southeast Asia (Singapore)
   - **Healthcheck Path:** `/api/health`
   - Start Command dibiarkan kosong. Dockerfile sudah menjalankan migrasi lalu API.
4. Di **Variables**, tambahkan:
   | Nama | Nilai |
   | --- | --- |
   | `EC_DATABASE_URL` | connection string dari Neon |
   | `EC_COOKIE_SECURE` | `true` |
   | `PORT` | `8000` |
   | `EC_GEMINI_API_KEY` | API key gratis dari [Google AI Studio](https://aistudio.google.com/apikey), opsional. Tanpa ini penjelasan memakai templat. |
5. Deploy. Setelah berhasil, buka **Settings → Networking → Generate Domain** (port 8000). Hasilnya seperti `everychess-api-production.up.railway.app`.
6. Cek di browser: `https://<domain-api>/api/health` harus menampilkan `{"status":"ok"}`.

### 2b. Layanan `worker`

1. Di project yang sama: **+ New → GitHub Repo → ColdWater712/everychess.** Ganti namanya menjadi `worker`.
2. **Settings:**
   - **Root Directory:** `/backend`
   - **Watch Paths:** `/backend/**`
   - **Region:** Southeast Asia (Singapore)
   - **Custom Start Command:** `python -m app.worker`
   - Tanpa domain publik dan tanpa healthcheck.
3. **Variables:** `EC_DATABASE_URL` = `${{api.EC_DATABASE_URL}}` (merujuk variabel layanan `api`, jadi cukup diubah di satu tempat).
4. Deploy. Di **Logs** harus muncul `worker ready: Stockfish 17.1`.

### Biaya Railway

Paket Free hanya memberi $1 per bulan, dan Trial memberi $5 sekali. Dua layanan yang menyala terus kemungkinan butuh paket **Hobby ($5/bulan, termasuk $5 pemakaian)**. Perkiraan saya, API dan worker yang sebagian besar diam memakai sekitar $3–5 per bulan; angka ini belum diukur, jadi pantau di **Usage** pada minggu pertama.

### Alternatif 100% gratis: Render (Free Web Service)

Jika tidak ingin berlangganan Railway Hobby ($5/bulan), backend bisa dijalankan **gratis** di [render.com](https://render.com) dalam **satu container Docker** (API + worker digabung dengan `EC_EMBEDDED_WORKER=true`):

1. Daftar di [render.com](https://render.com) dengan GitHub → **New + → Web Service**.
2. Pilih repositori `ColdWater712/everychess`, lalu atur:
   - **Language / Runtime:** Docker
   - **Root Directory:** `backend`
   - **Region:** Singapore
   - **Instance Type:** Free (512 MB RAM)
   - **Health Check Path:** `/api/health`
3. Di **Environment Variables**, tambahkan:
   | Nama | Nilai |
   | --- | --- |
   | `EC_DATABASE_URL` | connection string dari Neon |
   | `EC_COOKIE_SECURE` | `true` |
   | `EC_EMBEDDED_WORKER` | `true` |
   | `EC_ANALYSIS_HASH_MB` | `32` |
   | `EC_GEMINI_API_KEY` | opsional (gratis dari Google AI Studio) |
4. Deploy dan salin URL Render (`https://<nama-service>.onrender.com`) untuk diisi ke `BACKEND_URL` di Vercel.

Mode `EC_EMBEDDED_WORKER=true` hanya menyalakan Stockfish saat ada permintaan analisis dan tidak melakukan polling database saat idle, sehingga Neon Free tetap bisa auto-suspend dan pemakaian RAM tetap hemat. Catatan: Render Free akan tidur setelah 15 menit tanpa aktivitas (permintaan pertama setelahnya butuh ±30–50 detik).

## 3. Vercel (frontend)

1. Di [vercel.com](https://vercel.com): **Add New → Project → Import** `ColdWater712/everychess`. Framework terdeteksi sebagai Next.js; atur **Root Directory** menjadi **`frontend`**.
2. **Environment Variables:**
   - `BACKEND_URL` = `https://<domain-api>` (URL Railway atau Render, tanpa garis miring di akhir).
   - `NEXT_PUBLIC_SITE_URL` = `https://everychess.site` (opsional; bawaannya sudah `https://everychess.site`).
3. Deploy. Bila `BACKEND_URL` ditambah atau diubah setelah deploy, lakukan **Redeploy** karena nilainya dibaca saat build.
4. **Sambungkan domain `everychess.site`:** di Vercel buka **Settings → Domains**, tambahkan `everychess.site` (dan `www.everychess.site` redirect ke `everychess.site`), lalu salin DNS record (`A` / `CNAME`) yang diberikan Vercel ke dashboard registrar domain Anda. SSL/HTTPS otomatis aktif.

## 4. Uji setelah deploy

1. Buka situs Vercel, klik **Masuk → Daftar**, buat akun.
2. Impor sebuah partai, klik **Simpan partai**, lalu **Analisis di server**.
3. Status berubah dari antrean ke kemajuan per langkah, lalu muncul "Hasil server · Stockfish 17.1".
4. Muat ulang halaman, buka **Partai saya**, buka partai tadi: hasil analisis harus ikut tampil.

## 5. Data opening, puzzle, dan partai

- **Opening**: sudah ada di repositori (`backend/data`), tidak perlu langkah tambahan.
- **Puzzle**: jalankan sekali dari komputer Anda, dengan `EC_DATABASE_URL` mengarah ke Neon:
  ```bash
  cd backend
  EC_DATABASE_URL="<connection string Neon>" python -m app.puzzles import --per-band 5000
  ```
  Sekitar 120 ribu puzzle memakan ±45 MB. Bawaannya `--per-band 7000` (±164 ribu puzzle, 60 MB).
- **Partai profesional**: impor dengan `python -m app.progames import ...` dengan cara yang sama. Periksa dulu lisensi sumber PGN-nya (lihat README) dan sisa kuota 1 GB Neon.
- **Penjelasan opening dengan AI**: `python -m app.openings explain --limit 400` sekali sehari sampai semua variasi terisi.

## Masalah umum

| Gejala | Penyebab dan perbaikan |
| --- | --- |
| Tombol akun menampilkan "Server EveryChess sedang tidak tersedia" | `BACKEND_URL` kosong atau salah di Vercel, atau layanan `api` mati. Cek `/api/health` di domain Railway, lalu redeploy Vercel. |
| Deploy `api` gagal saat `alembic upgrade head` | `EC_DATABASE_URL` salah. Salin ulang dari Neon, termasuk `?sslmode=require`. |
| Analisis tetap "Dalam antrean" | Layanan `worker` tidak jalan. Cek log-nya dan pastikan Start Command `python -m app.worker`. |
| Selalu keluar sendiri setelah masuk | `EC_COOKIE_SECURE=true` tetapi situs dibuka lewat `http://`. Buka lewat `https://`. |

## Main online

Partai online memakai long-polling selama 20 detik lewat proxy `/api` di Vercel. Jalankan layanan `api` sebagai satu replika dulu. Antrean dan jam tersimpan di PostgreSQL, jadi beberapa replika juga aman, hanya saja setiap pemain yang menunggu akan memeriksa database sekitar 2–3 kali per detik.

## Catatan keamanan

- Pembatasan percobaan masuk memakai alamat IP dari header `X-Forwarded-For`. Lewat Vercel nilainya dapat dipercaya, tetapi orang yang memanggil domain Railway langsung bisa memalsukannya. Perbaikannya (header rahasia antara Vercel dan API) belum dibuat.
- Pembatasan itu disimpan di memori proses `api`, jadi hanya akurat selama `api` berjalan sebagai satu replika.
