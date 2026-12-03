@AGENTS.md

# EveryChess: konteks untuk sesi baru

Baca berkas ini dulu, lalu [docs/DOKUMENTASI.md](docs/DOKUMENTASI.md) untuk detail cara kerja tiap fitur. Pemilik proyek berkomunikasi dalam **Bahasa Indonesia**, jadi jawab dalam bahasa itu.

## Proyek

- **Apa:** platform catur web dengan fitur analisis Stockfish dan penjelasan tiap langkah, repertoire dan panduan opening, database partai profesional, puzzle, blindfold, main online, main lawan coach, Study, dashboard, serta berita.
- **Live:** https://everychess.site (frontend di Vercel). Repo: https://github.com/ColdWater712/everychess (branch `main`).
- **Backend:** FastAPI di Render, satu container dengan worker tertanam (`EC_EMBEDDED_WORKER=true`). Lihat bagian Render di [DEPLOY.md](DEPLOY.md), dan tanyakan ke pemilik bila ragu host mana yang dipakai.
- **Database:** PostgreSQL di Neon (paket gratis 1 GB).
- **Stack:** Next.js 16.4 (App Router, `cacheComponents`), React 19, TypeScript, CSS biasa di `frontend/src/app/globals.css`, chess.js, Stockfish 19 WASM di browser. Backend: Python 3.12, FastAPI, SQLAlchemy async, Alembic, python-chess, Stockfish 17.1.
- Frontend memanggil backend lewat rewrite `/api/*` ke `BACKEND_URL`, sehingga cookie sesi tetap first-party.

## Aturan kerja (wajib)

- **Git:** commit dan push memakai identitas Git lokal pemilik (ColdWater712). **Jangan** memakai `--author`, jangan mengubah `git config user.*`, dan **jangan** menambahkan `Co-Authored-By` atau atribusi AI apa pun di commit maupun PR. Pesan commit dalam Bahasa Indonesia.
- **Tampilan:** setiap pekerjaan frontend atau UI memakai empat skill: `modern-web-guidance` (jalankan CLI dengan `DISABLE_TELEMETRY=1`), `impeccable`, `design-taste-frontend`, dan `unslop`. Ikuti [DESIGN.md](DESIGN.md).
- **Next.js 16** berbeda dari data latih. Baca panduannya di `node_modules/next/dist/docs/` sebelum menulis kode (lihat AGENTS.md).
- **Aturan desain yang diminta langsung oleh pemilik:**
  - Header selalu satu baris yang simetris: menu dan logo di kiri, kontrol di kanan. Kontrol tidak boleh turun ke baris sendiri.
  - Navigasi utama ada di sidebar yang bisa dimunculkan dan disembunyikan. Di ponsel ada navigasi bawah dan menu.
  - Kartu disusun per kategori dalam baris yang bergulir ke samping, bukan satu daftar panjang ke bawah. Pencarian selalu di atas.
  - Akhir partai: raja kalah jatuh dan pemenang mengibarkan bendera, buah menyusun setup turnamen (sekitar 2 detik), lalu kartu hasil muncul **di samping** papan, tidak menutupinya. Animasi ini tetap berjalan walau perangkat memakai reduced motion (pengaturan `endAnimation`, bawaan `always`).
  - Pilihan level ada di Pengaturan dan Profil, tidak di header.
- **Produksi:** jangan membuat akun, memposting, atau mengubah data di everychess.site tanpa izin eksplisit dari pemilik.
- **Data berlisensi:** partai TWIC hanya boleh untuk pemakaian pribadi. Jangan impor ke produksi tanpa izin dari pengelolanya.
- Setelah mengubah tampilan, periksa di browser pada ukuran desktop, tablet, dan ponsel. Laporkan apa yang sudah dan belum diuji.

## Peta halaman

| Rute | Isi |
| --- | --- |
| `/` | Home: sapaan, aksi cepat, ubin puzzle, opening hari ini, partai terakhir, berita, novelty |
| `/analysis` | Papan analisis, review, analisis server, penjelasan, panel coach |
| `/openings`, `/openings/guide` | Repertoire 3.865 variasi dan panduan opening (coach Dewi) |
| `/games` | Database partai profesional dan partai terkenal |
| `/puzzles` | Puzzle Lichess (coach Kilat), `?id=` untuk puzzle tertentu |
| `/blindfold` | Latihan blindfold |
| `/play`, `/play?mode=coach`, `/play?game=` | Main online, main lawan coach, partai berjalan |
| `/study`, `/study/[id]` | Study publik dan privat dengan bab |
| `/profile`, `/settings`, `/login`, `/register` | Akun dan pengaturan |

## Berkas penting

- Frontend ada di folder `frontend/` (Root Directory di Vercel), backend di `backend/`.
- `frontend/src/components/`:
  - Satu komponen per layar: `Dashboard`, `Analysis`, `Openings`, `OpeningGuide`, `ProGames`, `Puzzles`, `Blindfold`, `Play`, `VsCoach`, `StudyHub`, `StudyDetail`, `Profile`, `Settings`, `AuthPage`.
  - Komponen bersama: `Board`, `MiniBoard`, `GameEnd`, `Topbar` (header, sidebar, dan navigasi ponsel), `CoachPanel`, dan `CoachPicker`.
- `frontend/src/lib/`:
  - `engine.ts` (Stockfish worker), `tree.ts`, `review.ts`, `openings.ts`.
  - `coaches.ts` (7 coach dan pemilihan langkah per gaya), `prefs.ts` dan `prefsBoot.ts` (pengaturan di browser), `settings.ts` (bahasa dan level), `user.ts` (sesi bersama).
  - `api.ts` dan `i18n.ts` (semua teks id/en).
- `backend/app/`:
  - Fakta dan penjelasan: `facts.py`, `explainer.py`, `llm.py` (Gemini dan Claude), `coaches.py`.
  - Opening: `openings.py`, `opening_explainer.py`, `opening_guide.py`.
  - Data dan permainan: `puzzles.py`, `progames.py`, `play.py`, `news.py`, `worker.py`.
  - `routers/*.py`, `models.py`, `config.py` (variabel `EC_*`).
- `backend/data/`: daftar opening (CC0), evaluasi Stockfish semua opening, dan partai terkenal. Semuanya di-commit.

## Perintah

```bash
# Lokal: database, API, worker (Docker Desktop harus jalan)
docker compose up -d --build
npm --prefix frontend run dev -- --port 3100   # port 3000 dipakai aplikasi lain di mesin ini

# Pemeriksaan
cd backend && .venv/Scripts/python -m pytest -q   # tes backend
cd frontend && npm run typecheck && npm run lint && npm run build

# Data (dijalankan terhadap database di EC_DATABASE_URL)
python -m app.puzzles import
python -m app.progames import <pgn|zip|folder>
python -m app.openings explain --lang id --lang en --limit 400      # penjelasan AI opening
python -m app.openings explain --guide --limit 400                  # panduan AI opening
```

## Jebakan yang sudah ditemui

- `backend/.env` berisi kredensial **produksi** (Neon, kunci AI, cookie secure). Untuk tes dan skrip lokal, set `EC_DATABASE_URL` ke database Docker dan `EC_COOKIE_SECURE=false EC_GEMINI_API_KEY= EC_ANTHROPIC_API_KEY=`.

- `npm run build` menimpa `.next` milik server dev yang sedang jalan. Restart server dev setelah build.
- Untuk menguji dua pemain di satu browser, buka `localhost:3100` dan `127.0.0.1:3100`. Cookie keduanya terpisah, dan `allowedDevOrigins` sudah mengizinkan `127.0.0.1`.
- Pane browser uji dan perangkat pemilik memakai `prefers-reduced-motion: reduce`.
- Heredoc Bash bisa merusak `\n` di dalam skrip Python. Tulis skrip ke berkas di folder scratchpad lalu jalankan.
- Docker Desktop ada di `C:\Users\farre\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe`. Ruang disk C: pernah habis. Cek sisa ruang sebelum build besar.
- Validator email menolak domain `.test`. Untuk akun uji lokal, pakai `@example.com`.

## Keadaan per 1 Desember 2026

- **Situs live sudah dicek untuk pengunjung yang belum masuk:** semua halaman, Stockfish di browser, berita, opening, puzzle, dan main lawan coach berjalan.
- **Belum diuji di produksi** karena butuh akun dan izin pemilik: daftar dan masuk, simpan partai, analisis server, penjelasan AI per langkah, rating puzzle, Study pribadi, dan main online.
- **Kunci AI sudah terpasang di server,** tetapi batch penjelasan dan panduan opening belum dijalankan, jadi semua penjelasan masih templat.
- **Database partai profesional** diisi otomatis saat API mulai: 14 partai seed (`backend/data/seed-games.pgn`), lalu siaran OTB Lichess (CC BY-SA 4.0) untuk `EC_BROADCAST_MONTHS` bulan terakhir (bawaan 6, sekali per bulan, dicatat di tabel `data_imports`). Manual: `python -m app.progames broadcast 2026-11`.
- **Perbaikan kecil yang tertunda:** judul tab Home masih "Analisis catur dengan Stockfish", `/favicon.ico` 404 (ikon SVG sudah ada), dan belum ada `og:image`.
- Daftar lengkap pekerjaan yang belum selesai ada di bagian 13 [docs/DOKUMENTASI.md](docs/DOKUMENTASI.md).
