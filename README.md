# EveryChess

Analisis partai catur dengan Stockfish, langsung di browser. Tahap 1 dari rencana di DPPL: papan analisis tanpa server.

## Fitur tahap 1

- Papan dengan validasi langkah legal: klik, seret, atau keyboard (panah untuk pindah petak, Enter untuk memilih).
- Impor PGN atau FEN, dan partai terakhir dari akun Lichess atau Chess.com (API publik, tanpa login).
- Stockfish 19 (versi lite, single-thread) berjalan di Web Worker: evaluasi, bar evaluasi, panah langkah terbaik, dan 1–5 variasi.
- Tinjauan seluruh partai: grafik peluang menang, klasifikasi tiap langkah (terbaik, sangat baik, baik, kurang akurat, kesalahan, blunder), dan akurasi per pemain.
- Level Pemula, Lanjutan, dan Master. Level bisa disarankan dari rating akun yang diimpor.
- Variasi: memainkan langkah lain membuat cabang yang bisa dijadikan jalur utama atau dihapus.
- Ekspor PGN (salin atau unduh) dan salin FEN.
- Antarmuka Bahasa Indonesia dan Inggris.

## Fitur tahap 2

- Akun dengan email dan kata sandi (Argon2), sesi lewat cookie HttpOnly.
- Level dan bahasa tersimpan di akun dan ikut ke perangkat lain.
- Simpan partai, daftar "Partai saya", buka lagi, hapus partai, dan hapus akun beserta semua datanya.
- Analisis di server dengan Stockfish asli (kedalaman 16/18/22 sesuai level). Hasilnya tersimpan dan muncul lagi saat partai dibuka.
- Kuota analisis server per hari dan batas jumlah partai per akun.

## Fitur tahap 3: penjelasan tiap langkah

Tombol **Jelaskan langkah ini** muncul di bawah penilaian langkah setelah partai dianalisis di server.

1. **Fakta dari kode** (`backend/app/facts.py`): worker mendeteksi garpu, ikatan, skak tersingkap, mat (termasuk mat baris belakang), mat yang terlewat atau dibiarkan, bidak tergantung, perubahan materi di lanjutan engine, bidak dobel/terisolasi, dan hilangnya hak rokade. Untuk langkah yang lemah, worker juga mencari ancaman lawan dengan menganalisis posisi seolah giliran dilewati.
2. **Penjelasan oleh AI** (`backend/app/explainer.py`, Gemini atau Claude): model hanya menerima fakta itu dan menjawab dalam JSON (ringkasan, penjelasan, langkah lebih baik, pelajaran) sesuai bahasa dan level.
3. **Verifikasi**: setiap langkah dan petak yang disebut harus ada di fakta, `better_move` harus langkah pertama engine, dan motif yang disebut (misalnya "garpu") harus terdeteksi. Gagal sekali: diminta ulang dengan alasan penolakan. Gagal dua kali: penjelasan templat dari fakta.
4. **Cache** per posisi, langkah, bahasa, level, versi engine, versi prompt, dan model, dipakai bersama semua pengguna. Ada kuota harian per akun dan tombol suka/tidak suka untuk menilai penjelasan.

Penyedia AI dipilih lewat `EC_EXPLAINER_PROVIDER` (bawaan `auto`):

| Penyedia | Kunci | Biaya | Catatan |
| --- | --- | --- | --- |
| Gemini | `EC_GEMINI_API_KEY` dari [Google AI Studio](https://aistudio.google.com/apikey) | Gratis | Model bawaan `gemini-3.6-flash`, thinking `low` (`EC_GEMINI_MODEL`, `EC_GEMINI_THINKING`). Di tier gratis Google memakai isi permintaan untuk memperbaiki produknya; yang dikirim hanya fakta langkah (FEN, langkah, motif), bukan data akun. |
| Claude | `EC_ANTHROPIC_API_KEY` | Berbayar | Model bawaan `claude-opus-5-5`, effort `medium` (`EC_EXPLAINER_MODEL`, `EC_EXPLAINER_EFFORT`). |
| Templat | tidak perlu | Gratis | Dipakai bila tidak ada kunci. |

Dengan `auto`, Gemini dipakai bila kuncinya ada, lalu Claude, lalu templat. Bila AI gagal (kuota gratis habis, server sibuk, jawaban ditolak verifikasi), pengguna langsung mendapat templat dan hasil templat itu tidak di-cache, jadi permintaan berikutnya mencoba AI lagi.

Set evaluasi ada di `backend/eval/` (8 posisi awal; target DPPL 200 posisi yang dinilai pemain kuat):

```bash
docker compose run --rm --no-deps -v ./backend/eval:/app/eval worker python -m eval.run            # cek fakta
docker compose run --rm --no-deps -v ./backend/eval:/app/eval worker python -m eval.run --explain  # + penjelasan (berbayar)
```

## Fitur tahap 4a: repertoire opening

Halaman **Opening** (`/openings`) memuat semua 3.865 variasi bernama dari [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0), dari A00 sampai E99, dalam 149 keluarga.

- Mainkan langkah di papan atau cari nama atau kode ECO. Layar menampilkan nama variasi, jalur dari keluarga ke variasi, lanjutan bernama berikutnya, dan evaluasi Stockfish di posisi akhirnya.
- Tiap variasi punya penjelasan dengan alur yang sama seperti penjelasan langkah. Fakta diambil kode: langkah pembeda dari variasi induk, cabang lanjutan, gambit dan materi, struktur bidak, rokade, serta penilaian dan lanjutan Stockfish. AI hanya merangkai ulang fakta itu, lalu diverifikasi. Langkah dan petak yang disebut harus ada di fakta, dan tahun atau statistik yang dikarang ditolak. Tanpa AI, semua variasi tetap punya penjelasan templat.
- Papan analisis menampilkan nama opening dari posisi yang sedang dilihat, dengan tautan ke repertoire.

Data disiapkan sekali dan di-commit, jadi server tidak butuh Stockfish untuk menyajikannya:

```bash
cd backend
python -m app.openings build                                   # TSV -> data/openings.json
docker compose run --rm --no-deps --user root -v ./backend/data:/app/data worker python -m app.openings analyse --depth 20
docker compose run --rm --no-deps worker python -m app.openings explain --lang id --lang en --limit 400 --rpm 8
```

`explain` mengisi cache penjelasan AI untuk semua variasi dan bisa dilanjutkan kapan saja. Variasi yang sudah punya penjelasan dilewati. `--limit` membatasi jumlah panggilan per hari supaya tetap di dalam kuota gratis Gemini. Untuk 2 bahasa × 3.865 variasi dibutuhkan sekitar 7.700 panggilan, jadi beberapa hari dengan kuota gratis. Selama itu, variasi yang belum diproses tetap memakai templat. Pengguna yang masuk juga bisa meminta penjelasan AI untuk satu variasi dari halamannya.

## Fitur tahap 4b: latihan blindfold

Halaman **Blindfold** (`/blindfold`) untuk bermain melawan Stockfish di browser tanpa melihat buah.

- Pilih warna, kekuatan engine (sekitar 1000, lalu 1320 sampai 2600 lewat `UCI_Elo`, atau penuh), dan tampilan: tanpa papan, papan kosong, atau dengan buah sebagai pemanasan.
- Ketik langkah dalam notasi aljabar (`Nf3`, `exd5`, `O-O`, huruf kecil juga diterima) atau koordinat (`g1f3`). Langkah ilegal dan langkah ambigu dijelaskan.
- Bantuan bila lupa posisi: intip papan selama 4 detik, atau tanyakan isi satu petak. Keduanya dihitung, dan jumlahnya ditampilkan di akhir partai.
- Langkah engine bisa dibacakan dengan suara browser (Web Speech API).
- Setelah partai selesai, partai bisa dibuka di papan analisis dengan satu klik.

## Arsitektur

```
Browser ── Next.js (Vercel) ── /api/* diproksi ──> FastAPI ──> PostgreSQL <── worker (Stockfish)
```

- Browser hanya bicara ke origin Next.js. `next.config.ts` meneruskan `/api/*` ke `BACKEND_URL`, jadi cookie sesi tetap first-party dan tidak butuh CORS.
- Antrean analisis memakai tabel `analyses` di PostgreSQL (`FOR UPDATE SKIP LOCKED`), bukan Redis seperti di DPPL. Satu layanan lebih sedikit untuk di-hosting; Redis bisa ditambah nanti bila antrean ramai.
- Kemajuan analisis diambil dengan polling tiap 1,5 detik, bukan WebSocket, agar lewat proksi Next.js tanpa pengaturan khusus.
- Penulisan (POST, PATCH, DELETE) wajib JSON atau header `x-requested-with`, sebagai perlindungan CSRF untuk cookie sesi.

## Menjalankan

Butuh Node.js 20+, Docker, dan Python 3.12 (hanya untuk tes backend).

```bash
docker compose up -d --build   # PostgreSQL, API di :8000, dan worker
npm install                    # juga menyalin Stockfish ke public/stockfish
npm run dev                    # http://localhost:3000, /api diproksi ke :8000
```

Tanpa backend, analisis di browser tetap jalan; fitur akun menampilkan pesan bahwa server tidak tersedia.

Tes backend (memakai database `everychess_test` di container PostgreSQL):

```bash
cd backend
py -3.12 -m venv .venv
.venv/Scripts/pip install -r requirements.txt pytest pytest-asyncio httpx
.venv/Scripts/python -m pytest
```

Migrasi database: `alembic upgrade head` (dijalankan otomatis saat container API mulai). Skema baru: `alembic revision --autogenerate -m "..."`.

## Deploy

Panduan lengkap Neon + Railway + Vercel ada di [DEPLOY.md](DEPLOY.md). Ringkasnya:

- **Frontend (Vercel):** impor repositori, set `BACKEND_URL` ke alamat backend. `postinstall` menyalin Stockfish ke `public/stockfish`.
- **Backend:** image dari `backend/Dockerfile` di host yang mendukung container (Railway, Render, Fly.io, atau VPS). Jalankan dua proses dari image yang sama: API (perintah bawaan) dan worker (`python -m app.worker`). Set `EC_DATABASE_URL` dan `EC_COOKIE_SECURE=true`. Lihat `backend/.env.example`.
- **Database:** Neon. Connection string bawaan Neon (`postgresql://...?sslmode=require`) bisa ditempel langsung ke `EC_DATABASE_URL`.

## Struktur

| Path | Isi |
| --- | --- |
| `src/components/Analysis.tsx` | Layar analisis dan state utama |
| `src/components/Board.tsx` | Papan catur |
| `src/lib/engine.ts` | Klien UCI untuk Stockfish di Web Worker |
| `src/lib/tree.ts` | Pohon langkah, impor dan ekspor PGN |
| `src/lib/review.ts` | Peluang menang, klasifikasi, dan akurasi |
| `src/lib/accounts.ts` | Impor dari Lichess dan Chess.com |
| `src/lib/i18n.ts` | Teks Bahasa Indonesia dan Inggris |
| `src/lib/api.ts` | Klien API backend |
| `src/components/AccountDialog.tsx` | Masuk, daftar, partai saya |
| `backend/app/routers/` | Endpoint auth dan partai |
| `backend/app/worker.py` | Worker analisis Stockfish |
| `backend/app/review.py` | Klasifikasi langkah, sama dengan `src/lib/review.ts` |
| `backend/alembic/` | Migrasi database |
| `backend/app/facts.py` | Detektor motif dan fakta per langkah |
| `backend/app/explainer.py` | Prompt, verifikasi, dan templat penjelasan |
| `backend/app/llm.py` | Klien Gemini dan Claude |
| `backend/eval/` | Set evaluasi |
| `src/components/Explain.tsx` | Panel penjelasan |
| `src/components/Openings.tsx`, `src/lib/openings.ts` | Layar dan data repertoire opening |
| `src/components/Topbar.tsx`, `src/lib/settings.ts` | Navigasi dan pengaturan level/bahasa bersama |
| `backend/app/openings.py`, `backend/app/opening_explainer.py` | Data opening, analisis, dan penjelasan per variasi |
| `backend/data/` | Data opening (CC0) dan evaluasi Stockfish yang di-commit |
| `src/components/Blindfold.tsx` | Latihan blindfold melawan engine |
| `scripts/build-openings.mjs` | Menyalin data opening ke `public/data` saat dev/build |

Ambang klasifikasi langkah masih nilai awal dan perlu dikalibrasi.

## Lisensi

GPL-3.0-or-later, lihat [LICENSE](LICENSE).

- Stockfish dan [stockfish.js](https://github.com/nmrugg/stockfish.js): GPL v3.
- Bidak catur "cburnett" oleh Colin M.L. Burnett: GPLv2+, diambil dari [Lichess](https://github.com/lichess-org/lila).
- Rumus peluang menang dan akurasi mengikuti yang dipublikasikan Lichess.
