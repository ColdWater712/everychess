# Dokumentasi EveryChess

Dokumen ini merangkum semua yang sudah dibahas dan dibangun untuk EveryChess: tujuan produk, keputusan yang diambil, cara kerja tiap fitur, cara menjalankan dan men-deploy, serta daftar pekerjaan yang belum selesai. Isinya sesuai keadaan repositori dan situs live pada 1 Desember 2026.

**Untuk sesi chat baru:** [CLAUDE.md](../CLAUDE.md) di akar proyek berisi ringkasan, aturan kerja, dan keadaan terkini. Berkas itu dibaca otomatis oleh Claude Code.

Dokumen terkait:

- [README.md](../README.md): ringkasan fitur per tahap dan struktur berkas.
- [DEPLOY.md](../DEPLOY.md): langkah deploy ke Neon, Railway, dan Vercel.
- [PRODUCT.md](../PRODUCT.md) dan [DESIGN.md](../DESIGN.md): konteks produk dan sistem desain.
- DPPL (Deskripsi Perancangan Perangkat Lunak) awal: [Claude Docs](https://claude.ai/artifact/8BBS4KcPfrmwtYu9pu6nt2). Beberapa keputusan di sana sudah berubah saat implementasi. Lihat bagian [Perbedaan dari DPPL](#perbedaan-dari-dppl).

---

## Daftar isi

1. [Ringkasan produk](#1-ringkasan-produk)
2. [Keputusan yang sudah diambil](#2-keputusan-yang-sudah-diambil)
3. [Arsitektur](#3-arsitektur)
4. [Fitur dan cara kerjanya](#4-fitur-dan-cara-kerjanya)
5. [Data dan lisensi](#5-data-dan-lisensi)
6. [Model data](#6-model-data)
7. [Daftar API](#7-daftar-api)
8. [Konfigurasi](#8-konfigurasi)
9. [Menjalankan di komputer sendiri](#9-menjalankan-di-komputer-sendiri)
10. [Pengujian](#10-pengujian)
11. [Deploy](#11-deploy)
12. [Keamanan dan privasi](#12-keamanan-dan-privasi)
13. [Yang belum dikerjakan](#13-yang-belum-dikerjakan)
14. [Riwayat pengerjaan](#14-riwayat-pengerjaan)
15. [Status produksi (everychess.site)](#15-status-produksi-everychesssite)

---

## 1. Ringkasan produk

EveryChess adalah platform catur berbasis web untuk pemain berbahasa Indonesia dan Inggris. Fitur utamanya:

- **Analisis partai** dengan Stockfish, beserta penilaian dan penjelasan tiap langkah. Penjelasan disusun dari fakta yang dihitung program, bukan dikarang AI.
- **Repertoire opening:** semua 3.865 variasi bernama, dengan penjelasan dan panduan cara memainkannya untuk Putih dan Hitam.
- **Database partai profesional:** partai over-the-board, pohon opening, partai terkenal, dan novelty.
- **Latihan:** puzzle, blindfold melawan engine, dan main melawan coach dengan gaya bermain berbeda.
- **Main online:** matchmaking per kontrol waktu dan kisaran rating.
- **Dashboard, profil, dan pengaturan:** papan, bidak, suara, premove, dan coach.

Pengguna dibagi menjadi tiga level, yaitu Pemula, Lanjutan, dan Master. Level ini menentukan kedalaman engine dan gaya penjelasan.

---

## 2. Keputusan yang sudah diambil

| Topik | Keputusan |
| --- | --- |
| Bahasa | Indonesia dan Inggris. Bahasa bisa diganti di menu atas. |
| Arah visual | "Standar kategori", setara Lichess dan Chess.com. Ada mode gelap (hitam pekat `#000` dengan kontras putih tegas) dan mode terang (nuansa perkamen hangat), yang bisa diganti di header. Papan kayu, font Figtree dan JetBrains Mono, dan glyph Informator (`?!`, `?`, `??`) sebagai ciri khas. |
| Skill desain | Setiap pekerjaan tampilan memakai empat skill: `modern-web-guidance`, `impeccable`, `design-taste-frontend`, dan `unslop` (tercatat di CLAUDE.md global). |
| Navigasi | Sidebar kiri yang dikelompokkan per kategori (Play, Learn & analyse, Train) dan bisa dimunculkan atau disembunyikan. Di ponsel ada navigasi bawah (Home, Play, Analysis, Study, Menu) dan menu hamburger. Home berada di `/`, Analysis di `/analysis`. |
| Header | Satu baris yang simetris: tombol menu dan logo di kiri, bahasa dan akun di kanan. Kontrol tidak boleh turun ke baris sendiri. |
| Pilihan level | Ada di halaman Pengaturan dan Profil, tidak di menu atas. |
| Hosting | Live di **https://everychess.site**. Frontend di Vercel, backend gratis di Render (satu container, `EC_EMBEDDED_WORKER=true`), database di Neon. Railway tetap didukung sebagai alternatif berbayar. |
| Penjelasan AI | Gemini tier gratis, dengan templat sebagai cadangan. Claude tetap didukung (berbayar). |
| Partai profesional | Importer PGN plus TWIC untuk pemakaian lokal. Situs publik perlu izin dari pengelola TWIC. |
| Kapasitas database | Pohon opening untuk semua partai, plus subset partai lengkap, supaya muat di paket gratis Neon (1 GB). |
| Puzzle | Sebagian database puzzle Lichess (CC0), sekitar 164 ribu puzzle. |
| Urutan pengerjaan tahap 4 | Opening, lalu blindfold, puzzle, dan partai profesional. |
| Halaman partai | Pencarian di atas. Kartu disusun per kategori dalam baris yang bergulir ke samping, bukan satu daftar memanjang ke bawah. |
| Dashboard | Ada di menu utama, bergaya beranda Chess.com, dengan berita dari ChessBase dan FIDE. Ringkasan akun ada di halaman Profil. |
| Coach | Tujuh kepribadian dan bisa diganti kapan saja. Opening memakai Master opening, Puzzle memakai Ahli taktik. |
| Akhir partai | Raja kalah jatuh dan pemenang mengibarkan bendera, lalu papan ditata seperti di turnamen, lalu kartu hasil muncul di samping papan. Animasinya tetap berjalan walau perangkat memakai reduced motion (bisa diubah di Pengaturan). |
| Git | Commit memakai identitas Git Anda sendiri, tanpa `--author`, tanpa Co-Authored-By, dan tanpa atribusi AI. |

### Perbedaan dari DPPL

- Antrean analisis memakai tabel `analyses` dengan `FOR UPDATE SKIP LOCKED`, bukan Redis.
- Kemajuan analisis dan partai online dikirim lewat polling atau long-polling, bukan WebSocket. Alasannya, proxy Vercel tidak meneruskan WebSocket.
- Penyedia AI bawaan adalah Gemini tier gratis. Claude tetap tersedia sebagai pilihan.

---

## 3. Arsitektur

```
Browser (Next.js, React)
  ├─ Stockfish 19 WASM di Web Worker  → analisis langsung, review, blindfold, coach
  └─ /api/* (rewrite Next.js)          → FastAPI
                                          ├─ PostgreSQL (akun, partai, analisis, penjelasan,
                                          │   puzzle, partai profesional, pohon opening,
                                          │   partai online, rating)
                                          ├─ Worker analisis (Stockfish native, python-chess)
                                          ├─ Penyedia AI (Gemini / Claude), opsional
                                          └─ Feed RSS ChessBase dan FIDE (berita)
```

| Lapisan | Teknologi |
| --- | --- |
| Frontend | Next.js 16 (App Router, `cacheComponents`, Turbopack), React 19, TypeScript, CSS biasa (`src/app/globals.css`), chess.js, lucide-react |
| Engine di browser | Stockfish 19 lite single-thread (WASM). Disalin ke `public/stockfish` oleh `scripts/copy-stockfish.mjs`. |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2 async dan asyncpg, Alembic, python-chess, argon2-cffi, pydantic-settings, google-genai, anthropic, zstandard, defusedxml |
| Database | PostgreSQL 17 |
| Engine server | Stockfish 17.1 (paket Debian) di image Docker |

Prinsip penting:

- **Cookie tetap first-party.** Browser hanya berbicara dengan origin Next.js. `/api/*` di-rewrite ke backend (`BACKEND_URL`), jadi tidak perlu CORS.
- **Data statis di-commit.** Daftar opening (`backend/data/openings.json`), evaluasi Stockfish untuk semua opening (`openings-eval.json`), dan partai terkenal (`famous-games.json`) ada di repositori, sehingga server tidak perlu menghitungnya ulang.
- **AI hanya merangkai fakta.** Program menghitung fakta dari posisi dan Stockfish. AI menulis ulang fakta itu, lalu hasilnya diverifikasi. Kalau ditolak, sistem mencoba sekali lagi, dan kalau masih gagal dipakai templat.

---

## 4. Fitur dan cara kerjanya

### 4.1 Papan analisis (`/analysis`)

- Papan buatan sendiri (`src/components/Board.tsx`) mendukung klik, drag, dan keyboard (grid dengan roving tabindex), pilihan promosi, panah engine, premove, suara, dan gaya bidak.
- Engine langsung berjalan di Web Worker (`src/lib/engine.ts`). Kedalaman dan jumlah variasi mengikuti level: Pemula 16/1, Lanjutan 20/3, Master 24/5.
- **Pohon langkah** (`src/lib/tree.ts`): variasi, promosi variasi, impor dan ekspor PGN dan FEN.
- **Impor** dari PGN atau FEN, akun Lichess, dan akun Chess.com (API publik).
- **Review partai di browser:** setiap posisi dievaluasi, lalu setiap langkah diberi klasifikasi berdasarkan berkurangnya peluang menang (rumus logistik Lichess):

  | Klasifikasi | Berkurangnya peluang menang |
  | --- | --- |
  | best | langkah pilihan engine |
  | excellent | kurang dari 2% |
  | good | kurang dari 5% |
  | inaccuracy | kurang dari 10% |
  | mistake | kurang dari 20% |
  | blunder | 20% atau lebih |

  Akurasi dihitung per langkah. Grafik evaluasi dan tabel ringkasan tampil di bawah papan.
- **Analisis di server** untuk akun: partai disimpan, lalu worker Stockfish menganalisis dengan kedalaman 16, 18, atau 22. Kemajuannya dipantau dengan polling setiap 1,5 detik.
- **Nama opening** tampil di atas daftar langkah, dengan tautan ke repertoire.
- **Panel coach:** coach pilihan menyarankan satu langkah dari variasi engine, beserta alasannya.

### 4.2 Penjelasan langkah (tahap 3)

1. **Fakta dari kode** (`backend/app/facts.py`): garpu, ikatan, skak tersingkap, mat baris belakang, buah tergantung, motif di lanjutan engine, mat yang terlewat atau dibiarkan, struktur bidak, hak rokade, dan ancaman lawan (pencarian dengan langkah kosong untuk langkah yang lemah).
2. **AI** (`backend/app/explainer.py`, `backend/app/llm.py`) menulis ringkasan, penjelasan, langkah yang lebih baik, dan pelajaran dalam format JSON schema. Persona coach ditambahkan ke prompt (`backend/app/coaches.py`).
3. **Verifikasi:** setiap langkah dan petak yang disebut harus ada di fakta, langkah yang lebih baik harus langkah pertama engine, dan motif yang disebut harus terdeteksi. Bila gagal, sistem mencoba sekali lagi dengan alasan penolakan. Bila tetap gagal, dipakai templat dari fakta yang sama.
4. **Cache** dipakai bersama semua pengguna, per posisi, langkah, bahasa, level, versi engine, versi prompt, model, dan coach. Ada kuota harian per akun (bawaan 100) dan tombol suka atau tidak suka.

### 4.3 Repertoire opening (`/openings`)

- Sumbernya [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0): 3.865 variasi bernama dari A00 sampai E99, dalam 149 keluarga.
- `python -m app.openings build` mengubah TSV menjadi `openings.json`, lengkap dengan slug, induk, dan EPD. `python -m app.openings analyse --depth 20` menghitung evaluasi Stockfish untuk semua posisi akhir (sudah selesai dan di-commit).
- Fitur di layar: mainkan langkah di papan atau cari nama atau kode ECO, jalur dari keluarga ke variasi, lanjutan bernama, evaluasi, panel "Partai master" (statistik dari database profesional), dan partai dalam variasi tersebut.
- **Penjelasan variasi** (`opening_explainer.py`) memakai fakta berupa langkah pembeda, cabang, gambit dan materi, struktur bidak, rokade, dan penilaian engine. Penjelasan selalu memakai coach **Dewi (Master opening)**.

### 4.4 Panduan opening (`/openings/guide`)

- Untuk tiap variasi, panduan berisi gambaran umum, lalu untuk Putih dan Hitam: rencana, menyerang, bertahan, pengembangan buah, struktur bidak, dan jalannya partai.
- **Fakta yang dipakai** (`opening_guide.py`):
  - Dari posisi: pusat terbuka atau tertutup, rantai bidak beserta dasarnya, kolom terbuka dan setengah terbuka, bidak terisolasi dan dobel, ruang, buah yang belum keluar, dan rokade.
  - Dari Stockfish: lanjutan alami tiap sisi.
  - Dari partai profesional, bila ada: petak favorit tiap buah 20 langkah kemudian, sisi rokade, terobosan bidak yang lazim, dan skor.
- Verifikasinya sama: langkah, petak, atau tahun yang tidak ada di fakta ditolak.

### 4.5 Database partai profesional (`/games`)

- **Importer** (`python -m app.progames import <pgn|zip|folder>`) hanya menyimpan partai yang memenuhi semua syarat berikut:
  - Partai over-the-board yang sudah selesai dan dimulai dari posisi awal.
  - Kedua pemain bergelar (GM, IM, WGM, WIM) atau sama-sama berating minimal 2300.
  - Bukan partai online. Lichess, Chess.com, situs bertanda `INT`, Titled Tuesday, dan bullet disaring.
- **Duplikat** dikenali dari hash pemain, tanggal, dan langkah.
- **Pohon opening:** setiap langkah sampai langkah ke-30 dihitung per posisi dengan hash Polyglot, sehingga transposisi ikut terhitung. `prune --min-games N` membuang posisi yang jarang dimainkan.
- **Novelty:** langkah baru di posisi yang sudah dimainkan minimal 5 kali, mulai langkah ke-8, dideteksi saat impor.
- **Halaman partai:** pencarian (pemain, turnamen, tahun) di atas, lalu tiga baris kartu yang bergulir ke samping, masing-masing dengan papan mini:
  - Partai terkenal: enam partai klasik di `famous-games.json`, setiap langkahnya divalidasi.
  - Novelty terbaru.
  - Partai terbaru.
- **Saat ini di database lokal:** TWIC 1672, yaitu 1.309 partai dan 103 novelty.

### 4.6 Puzzle (`/puzzles`)

- **Impor** (`python -m app.puzzles import`): berkas Lichess sebesar 310 MB dibaca sambil diunduh tanpa disimpan utuh. Diambil sekitar 7.000 puzzle per rentang 100 rating, hanya yang populer, sering dimainkan, dan ratingnya stabil. Hasilnya 164.015 puzzle (60 MB).
- **Penyajian:** puzzle muncul di sekitar rating pemain dan bisa disaring per tema. Puzzle yang sudah dicoba tidak muncul lagi. `?id=` membuka puzzle tertentu.
- **Rating:** Elo dengan K = 24, dan hanya percobaan pertama yang dihitung. Rating tersimpan di akun, atau di browser bila belum masuk.
- Penjelasan tema setelah puzzle selesai. Coach bagian ini adalah **Kilat (Ahli taktik)**.

### 4.7 Latihan blindfold (`/blindfold`)

- Melawan Stockfish dengan kekuatan sekitar 1000, 1320–2600 (lewat `UCI_Elo`), atau penuh.
- **Tampilan:** tanpa papan, papan kosong, atau dengan buah.
- **Input langkah:** notasi aljabar (huruf kecil juga diterima), `0-0`, atau koordinat seperti `g1f3`. Langkah ambigu dijelaskan.
- **Bantuan:** intip papan selama 4 detik atau tanyakan isi satu petak. Keduanya dihitung. Langkah engine bisa dibacakan dengan Web Speech API.

### 4.8 Main online (`/play`)

- **Kontrol waktu** dari 1+0 sampai 30+0. Kategori (bullet, blitz, rapid, klasik) mengikuti rumus Lichess: waktu dasar + 40 × inkremen.
- **Matchmaking:** kontrol waktu harus sama dan selisih rating harus masuk kisaran **kedua** pemain (±100, ±200, ±400, atau bebas). Antrean dikunci dengan `FOR UPDATE SKIP LOCKED`, dan pencarian yang tidak dipantau selama 20 detik diabaikan.
- **Jam di server:** sisa waktu dan inkremen dihitung saat langkah diterima, dan bendera jatuh diperiksa setiap kali partai dibaca.
  - Jam baru berjalan setelah kedua pemain melangkah. Sebelum itu partai bisa dibatalkan, dan batal otomatis setelah 30 detik.
  - Kehabisan waktu berarti remis kalau lawan tidak punya materi untuk skakmat.
- **Akhir partai:** skakmat, pat, materi tidak cukup, pengulangan tiga kali, aturan 50 langkah, menyerah, remis disepakati, atau waktu habis. Rating Elo (K = 32) dihitung per kategori.
- **Pembaruan** lewat long-polling 20 detik. Permintaan yang menunggu tidak memegang koneksi database.
- **Premove:** satu langkah bisa disiapkan saat giliran lawan, dan dimainkan otomatis bila masih legal.

### 4.9 Coach dan main lawan coach (`/play?mode=coach`)

- **Tujuh coach** (`src/lib/coaches.ts`):

  | Coach | Gaya |
  | --- | --- |
  | Rafa | Penyerang agresif |
  | Bima | Bertahan solid |
  | Sari | Master posisional |
  | Prof. Hadi | Ahli teori |
  | Dewi | Master opening |
  | Pak Tono | Master endgame |
  | Kilat | Ahli taktik |

- **Cara memilih langkah:**
  1. Stockfish memberi beberapa variasi terbaik.
  2. Hanya langkah yang selisihnya dari langkah terbaik masih dalam batas yang dipertimbangkan. Batas ini dari margin coach, ditambah kelonggaran sesuai kekuatan yang dipilih.
  3. Langkah dinilai dengan bobot gaya: skak, makan, dekat raja lawan, serbuan bidak (hanya bila raja lawan sudah rokade), keamanan raja, perkembangan, pusat, pertukaran, raja aktif, bidak bebas, dan langkah buku (dari repertoire, untuk ahli teori dan master opening).
- **Main lawan coach** (tanpa akun):
  - Pilih coach, kekuatan (sekitar 1000 sampai penuh), dan warna. Coach bisa diganti di tengah partai.
  - Setelah tiap langkah Anda, coach berkomentar: penilaian langkah, saran dengan gayanya, dan langkah terbaik bila langkah Anda kurang tepat.
  - Ada tombol "Minta saran" yang menampilkan panah di papan.
- **Penjelasan langkah** di papan analisis memakai suara coach pilihan. Opening selalu memakai Dewi, sedangkan Puzzle selalu memakai Kilat.

### 4.10 Akhir partai (online dan lawan coach)

`src/components/GameEnd.tsx`, berlangsung sekitar 2 detik:

1. Raja yang kalah jatuh (dengan kilau merah bila skakmat), dan raja pemenang terangkat sambil mengibarkan bendera hijau. Kalau remis, kedua raja membungkuk.
2. Semua 32 buah meluncur ke susunan hasil ala turnamen: semua buah di petak awal, dan kedua raja di tengah.

   | Hasil | Letak raja |
   | --- | --- |
   | Putih menang | petak putih e4 dan d5 |
   | Hitam menang | petak hitam d4 dan e5 |
   | Remis | satu di petak putih, satu di petak hitam (e4 dan e5) |

3. Kartu hasil muncul **di samping papan** (di bawah papan pada ponsel). Isinya rating dan perubahannya, komentar coach, rangkuman kualitas langkah, Tinjau partai, partai baru, dan main lagi.
4. Tombol × atau Esc mengembalikan papan ke posisi terakhir. "Lihat hasil" membuka kartu lagi.

Pengaturan "Animasi akhir partai" punya tiga pilihan: Selalu (bawaan), Ikuti perangkat, dan Mati.

### 4.11 Dashboard, profil, pengaturan, dan akun

- **Home** (`/`, sebelumnya `/dashboard`):
  - Sapaan sesuai jam di perangkat, disertai rating.
  - Aksi cepat, dengan Main online sebagai aksi utama.
  - Ubin papan mini: puzzle sesuai rating, opening hari ini, dan partai terakhir atau partai profesional terbaru.
  - **Berita catur** dari feed RSS ChessBase dan FIDE (judul, sumber, waktu, ringkasan pendek, thumbnail bila ada, dan tautan ke artikel asli). Feed di-cache 30 menit, dan bila satu sumber gagal, salinan terakhirnya tetap dipakai.
  - Novelty terbaru.
- **Profil** (`/profile`): ringkasan akun (partai, akurasi langkah, rating puzzle dan grafiknya, partai terakhir, penilaian langkah) dan pengaturan akun.
- **Pengaturan** (`/settings`, tersimpan di browser sebagai `ec:prefs`):
  - Lima warna papan dan dua gaya bidak.
  - Koordinat, sorotan langkah terakhir, titik langkah legal, dan panah engine.
  - Premove, promosi otomatis ke menteri, dan animasi akhir partai.
  - Suara (Web Audio, dengan volume), coach bawaan, dan kemampuan.
- **Masuk** (`/login`) dan **Daftar** (`/register`): pengalihan `?next=` hanya untuk alamat di situs ini. Formulir memakai POST, sehingga kredensial tidak pernah masuk URL. Label nama diganti menjadi **Username**. Saat daftar dan di profil, akun Lichess atau Chess.com bisa ditautkan dan partainya diimpor.
- **Header:** pencarian cepat (Ctrl+K, misalnya untuk opening atau lompat ke halaman), pengganti mode terang/gelap, pengganti bahasa, dan tombol akun.

### 4.12 Study (`/study`)

- Study publik atau privat berisi bab-bab interaktif (papan dan langkah per bab), dengan kategori Opening, Endgame, Tactics, Annotated games, dan General. Ada daftar study publik, "My studies", dan pencarian.
- Backend: `backend/app/routers/studies.py`, tabel `studies` dan `study_chapters` (migrasi `c3a7d812e4b1`). Frontend: `StudyHub.tsx` dan `StudyDetail.tsx`.

---

## 5. Data dan lisensi

| Data | Sumber | Lisensi | Status |
| --- | --- | --- | --- |
| Nama opening | lichess-org/chess-openings | CC0 | Di repositori |
| Evaluasi opening | Stockfish (dihitung sendiri) | – | Di repositori (kedalaman 20) |
| Puzzle | database.lichess.org | CC0 | Diimpor ke database lokal, belum ke produksi |
| Partai profesional | TWIC (theweekinchess.com) | Gratis hanya untuk pemakaian pribadi | Edisi 1672 di database lokal. **Situs publik perlu izin.** |
| Partai terkenal | Ditulis manual dan divalidasi | Skor partai adalah fakta | Di repositori |
| Berita | RSS ChessBase dan FIDE | Milik penerbit; hanya judul, ringkasan pendek, dan tautan yang ditampilkan | Diambil langsung |
| Bidak | `public/pieces` | Lisensi bidak bawaan proyek | Di repositori |

Lisensi proyek: GPL-3.0-or-later (karena memakai Stockfish).

---

## 6. Model data

Tabel PostgreSQL (lihat `backend/app/models.py` dan migrasi Alembic):

| Tabel | Isi |
| --- | --- |
| `users` | Akun: email, hash kata sandi (argon2), nama, level, bahasa, nama Lichess/Chess.com, rating puzzle |
| `sessions` | Sesi masuk (hash SHA-256 dari cookie) |
| `user_games` | Partai tersimpan (PGN) |
| `analyses`, `move_evals` | Antrean dan hasil analisis server per langkah, termasuk fakta |
| `explanations`, `explanation_feedback` | Cache penjelasan langkah, opening, dan panduan, beserta penilaian pengguna |
| `puzzles`, `puzzle_attempts` | Puzzle Lichess dan percobaan pengguna |
| `pro_games`, `explorer_moves` | Partai profesional dan pohon opening (hash Polyglot) |
| `online_games`, `seeks`, `play_ratings` | Partai online, antrean matchmaking, dan rating per kategori |
| `studies`, `study_chapters` | Study dan bab-babnya |

Migrasi berurutan: `52e248ff9e62` (awal), `7e54be528ea8` (penjelasan), `a9db042a095a` (puzzle), `40035e52b10f` (partai profesional), `f14426e28c10` (novelty), `9985a9593d63` (main online), dan `c3a7d812e4b1` (Study).

---

## 7. Daftar API

Semua endpoint berada di bawah `/api`. Penulisan data mewajibkan body JSON atau header `x-requested-with: everychess` sebagai perlindungan CSRF.

| Area | Endpoint |
| --- | --- |
| Akun | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET/PATCH/DELETE /auth/me` |
| Ringkasan akun | `GET /me/dashboard` |
| Partai tersimpan | `GET/POST /games`, `GET/PATCH/DELETE /games/{id}`, `POST /games/{id}/analyses`, `GET /analyses/{id}` |
| Penjelasan langkah | `POST /explanations` (dengan `coach`), `POST /explanations/{key}/feedback` |
| Opening | `GET/POST /openings/{slug}/explanation`, `GET/POST /openings/{slug}/guide` (GET publik, POST meminta AI dan perlu akun) |
| Partai profesional | `GET /pro-games` (`sort=strength\|recent\|novelty`, `boards`), `GET /pro-games/famous`, `GET /pro-games/{id}`, `GET /explorer?fen=` |
| Puzzle | `GET /puzzles/next`, `GET /puzzles/{id}`, `POST /puzzles/{id}/attempt` |
| Main online | `GET /play/options`, `POST /play/seek`, `GET/DELETE /play/seek/{id}`, `GET /play/games/{id}?after=`, `POST /play/games/{id}/move\|resign\|abort\|draw` |
| Berita | `GET /news?limit=` |
| Study | `GET/POST /studies`, `GET/PATCH/DELETE /studies/{id}`, `POST /studies/{id}/chapters`, `PATCH/DELETE /studies/{id}/chapters/{chapter_id}` |
| Dokumentasi API | `GET /docs` (Swagger), `GET /openapi.json` |
| Kesehatan | `GET /health` |

---

## 8. Konfigurasi

### Backend (awalan `EC_`, lihat `backend/.env.example`)

| Variabel | Bawaan | Keterangan |
| --- | --- | --- |
| `EC_DATABASE_URL` | lokal | URL Postgres. String dari Neon diterima apa adanya dan dinormalkan otomatis. |
| `EC_COOKIE_SECURE` | `false` | Isi `true` bila situs disajikan lewat HTTPS. |
| `EC_SESSION_DAYS` | 30 | Masa berlaku sesi |
| `EC_STOCKFISH_PATH` | `stockfish` | Lokasi Stockfish untuk worker |
| `EC_ANALYSIS_DEPTH`, `_THREADS`, `_HASH_MB` | 18 / 1 / 64 | Pengaturan worker analisis |
| `EC_DAILY_ANALYSIS_QUOTA` | 30 | Analisis server per akun per hari |
| `EC_MAX_GAMES_PER_USER`, `EC_MAX_PGN_CHARS` | 500 / 100.000 | Batas penyimpanan partai |
| `EC_EXPLAINER_PROVIDER` | `auto` | `auto`, `gemini`, `claude`, atau `template` |
| `EC_GEMINI_API_KEY`, `EC_GEMINI_MODEL`, `EC_GEMINI_THINKING` | –, `gemini-3.6-flash`, `low` | Penjelasan AI gratis |
| `EC_ANTHROPIC_API_KEY`, `EC_EXPLAINER_MODEL`, `EC_EXPLAINER_EFFORT` | –, `claude-opus-5-5`, `medium` | Alternatif berbayar |
| `EC_DAILY_EXPLANATION_QUOTA` | 100 | Penjelasan AI per akun per hari |
| `EC_THREAT_DEPTH` | 12 | Kedalaman pencarian ancaman lawan |
| `EC_CORS_ORIGINS` | kosong | Tidak diperlukan selama memakai proxy Next.js |
| `EC_EMBEDDED_WORKER` | `false` | `true` menjalankan worker analisis di dalam proses API. Stockfish hanya dinyalakan saat ada permintaan, sehingga cocok untuk satu container gratis seperti Render dan membiarkan Neon tetap bisa auto-suspend. |

### Frontend

| Variabel | Keterangan |
| --- | --- |
| `BACKEND_URL` | Alamat API untuk rewrite `/api/*`. Bawaannya `http://localhost:8000`, dan nilainya dibaca saat build. |

### Disimpan di browser

| Kunci | Isi |
| --- | --- |
| `ec:settings` | Bahasa, level, engine nyala/mati |
| `ec:prefs` | Tema terang/gelap, tampilan papan, premove, suara, coach, animasi akhir partai |
| `ec:sidebar` | Sidebar terbuka atau tertutup |
| `ec:pgn`, `ec:saved` | Partai terakhir di papan analisis |
| `ec:puzzle-rating` | Rating puzzle bila belum masuk |

---

## 9. Menjalankan di komputer sendiri

Kebutuhan: Node.js, Docker Desktop, dan Python 3.12 (untuk tes dan perintah data).

```bash
# 1. Database, API, dan worker
docker compose up -d --build

# 2. Frontend (http://localhost:3100 di lingkungan ini; port 3000 dipakai aplikasi lain)
npm install
npm run dev -- --port 3100
```

Data opsional:

```bash
cd backend
python -m app.puzzles import                                  # puzzle Lichess (unduhan 310 MB, disaring)
python -m app.progames import twic1672g.zip                   # partai profesional (pemakaian lokal)
python -m app.openings explain --lang id --lang en --limit 400   # penjelasan AI opening (butuh kunci)
python -m app.openings explain --guide --limit 400               # panduan AI opening
```

Untuk menguji main online dengan dua pemain di satu browser, buka satu pemain di `http://localhost:3100` dan satu lagi di `http://127.0.0.1:3100`. Cookie kedua alamat itu terpisah, dan `allowedDevOrigins` sudah mengizinkan `127.0.0.1`.

---

## 10. Pengujian

- **Backend:** 75 tes pytest di `backend/tests` mencakup akun, partai, analisis, fakta dan penjelasan, coach, opening dan panduan, puzzle, partai profesional dan novelty, main online (pairing, jam, hasil, rating), ringkasan akun, dan berita (termasuk penolakan XML berbahaya). Tes memakai database `everychess_test`.

  ```bash
  cd backend && .venv/Scripts/python -m pytest -q
  ```

- **Set evaluasi penjelasan:** `python -m eval.run` (8 posisi; target DPPL 200 posisi yang dinilai pemain kuat).
- **Frontend:** `npm run typecheck`, `npm run lint`, dan `npm run build`. Belum ada tes otomatis untuk frontend. Setiap fitur diperiksa manual di browser pada ukuran desktop, tablet, dan ponsel.

---

## 11. Deploy

Situs sudah live di **https://everychess.site**. Langkah lengkap ada di [DEPLOY.md](../DEPLOY.md), termasuk opsi gratis lewat Render. Ringkasnya:

1. **Neon:** buat project Postgres 17 di Singapura dan salin connection string-nya.
2. **Render (gratis):** satu Web Service dari `backend/Dockerfile` dengan `EC_EMBEDDED_WORKER=true`. Layanan tidur setelah 15 menit tanpa aktivitas, dan permintaan pertama setelahnya butuh sekitar 30–50 detik. Alternatif berbayar: Railway dengan layanan `api` dan `worker` terpisah.
3. **Vercel:** impor repositori, isi `BACKEND_URL` dengan domain backend, dan sambungkan domain everychess.site. Situs juga punya `robots.txt` dan `sitemap.xml`.
4. **Data:** jalankan impor puzzle (dan partai profesional, bila sudah ada izin) dari komputer Anda ke Neon.

Perkiraan biaya: Neon, Vercel, dan Render Free gratis. Railway butuh paket Hobby ($5 per bulan).

---

## 12. Keamanan dan privasi

- **Kata sandi** di-hash dengan argon2. **Sesi** berupa cookie `HttpOnly` dan `SameSite=Lax` (`Secure` di HTTPS), dan yang disimpan di database hanya hash-nya.
- **Perlindungan CSRF:** penulisan wajib memakai body JSON atau header khusus.
- **Rate limit** untuk masuk dan daftar: 10 kali per 10 menit per IP, disimpan di memori.
- **Formulir masuk dan daftar** memakai POST, sehingga kredensial tidak masuk URL meski JavaScript gagal dimuat.
- **Pengalihan setelah masuk** hanya ke alamat di situs ini.
- **Feed berita** diurai dengan `defusedxml`. Hanya tautan HTTPS yang ditampilkan, dan ukuran feed dibatasi 2 MB.
- **Data ke AI:** yang dikirim hanya fakta langkah atau opening, tidak ada data akun. Di tier gratis Gemini, Google memakai isi permintaan untuk memperbaiki produknya.

---

## 13. Yang belum dikerjakan

### Infrastruktur dan operasional

- [x] ~~Deploy~~: sudah live di everychess.site (1 Desember 2026).
- [ ] **Batch penjelasan AI belum dijalankan.** Kunci AI sudah terpasang di server (`can_generate: true`), tetapi semua penjelasan opening dan panduan masih templat. Jalankan `explain` dan `explain --guide` terhadap database produksi secara bertahap. Untuk 2 bahasa × 3.865 variasi, ini butuh beberapa hari di tier gratis.
- [ ] **Fitur yang butuh akun belum diuji di produksi:** daftar dan masuk, simpan partai, analisis server (worker tertanam di Render), penjelasan AI per langkah, rating puzzle di akun, Study pribadi, dan main online.
- [ ] **Perbaikan kecil:** judul tab Home masih "Analisis catur dengan Stockfish", `/favicon.ico` mengembalikan 404 (ikon SVG sudah ada), dan belum ada `og:image` untuk pratinjau tautan.
- [ ] **Render Free tidur** setelah 15 menit. Main online dan long-polling bisa terasa lambat pada permintaan pertama, sehingga untuk main online yang serius sebaiknya pakai host yang selalu menyala.
- [x] ~~Impor puzzle ke produksi~~: sudah (puzzle tersedia di everychess.site).
- [ ] **Partai profesional di produksi masih kosong**, sehingga novelty, partai terbaru, panel "Partai master", dan data partai di panduan opening masih kosong.
- [ ] **Izin TWIC** untuk menampilkan partainya di situs publik. Alternatifnya, cari sumber berlisensi terbuka.
- [ ] **Header rahasia** antara Vercel dan API, supaya `X-Forwarded-For` tidak bisa dipalsukan oleh orang yang memanggil domain Railway langsung.
- [ ] **Rate limiter dan cache berita** masih di memori proses, sehingga hanya akurat untuk satu replika. Untuk beberapa replika perlu Redis atau tabel database.
- [ ] **Pemantauan dan log produksi**, serta pencadangan database.

### Akun

- [ ] Lupa kata sandi dan verifikasi email.
- [ ] Pengaturan (`ec:prefs`) belum tersinkron ke akun.
- [ ] Masuk dengan akun Lichess atau Chess.com (OAuth).

### Analisis dan penjelasan

- [ ] Set evaluasi baru 8 dari 200 posisi target, dan ambang klasifikasi langkah belum dikalibrasi.
- [ ] Mutu penjelasan AI belum diukur dengan penilai manusia.
- [ ] Klasifikasi "great" atau "brilliant" (langkah tunggal yang sulit ditemukan) belum ada.

### Opening dan partai

- [ ] "Semua variasi" saat ini berarti 3.865 variasi bernama dari daftar Lichess, bukan setiap kemungkinan urutan langkah.
- [ ] Panduan opening yang memakai data partai profesional baru bermakna setelah database berisi banyak partai.
- [ ] Novelty dari satu edisi TWIC masih kasar. Mutunya membaik seiring bertambahnya edisi yang diimpor secara berurutan.
- [ ] Pencarian posisi (FEN) di database partai, dan halaman profil pemain.

### Main online

- [ ] Rematch, tantangan langsung ke teman, chat, dan menonton partai orang lain.
- [ ] Pilihan partai tanpa rating di antarmuka (backend sudah punya kolom `rated`).
- [ ] Penanganan koneksi putus. Saat ini jam tetap berjalan, seperti di Lichess.
- [ ] Deteksi kecurangan.
- [ ] Untuk jumlah pemain besar, long-polling perlu diganti dengan SSE atau WebSocket di host yang mendukungnya.

### Coach

- [ ] Gaya coach masih heuristik sederhana (bobot fitur langkah) dan belum diuji kekuatan Elo-nya.
- [ ] Suara coach di penjelasan baru benar-benar terasa bila AI aktif. Templat hanya menambah satu saran gaya.
- [ ] Avatar coach masih berupa inisial, belum ilustrasi.

### Tampilan dan perangkat

- [ ] Gaya bidak baru dua (klasik dan simbol). Set bidak lain butuh berkas gambar berlisensi.
- [ ] Laci navigasi di ponsel belum bisa ditutup dengan mengusap (swipe).
- [ ] Animasi akhir partai belum ada di blindfold dan papan analisis.
- [ ] Blindfold belum mendukung input suara.
- [ ] Belum ada tes otomatis untuk frontend.

---

## 14. Riwayat pengerjaan

| Commit | Isi |
| --- | --- |
| `8aeb8c6` | Tahap 1: papan analisis dengan Stockfish di browser |
| `035b9e3` | Tahap 2: akun, simpan partai, analisis di server |
| `1ee6c6c` | Persiapan deploy Neon, Railway, dan Vercel |
| `ef9968d` | Tahap 3: penjelasan tiap langkah |
| `ee0caaf` | Penjelasan dengan Gemini tier gratis |
| `ceae6d4` | Tahap 4a: repertoire opening |
| `f7bc310` | Tahap 4b: latihan blindfold |
| `4846ce2` | Tahap 4c dan 4d: puzzle dan database partai profesional |
| `e43e3b5` | Panduan opening, profil, halaman awal partai |
| `613dda4` | Kontrol header tetap sebaris dengan logo |
| `7a9f637` | Evaluasi Stockfish untuk semua opening; aturan novelty |
| `a39e4ce` | Halaman masuk, daftar, dan ringkasan akun |
| `4df0b74` | Halaman partai: pencarian di atas, kartu menyamping |
| `86f392e` | Dashboard baru dan berita catur |
| `88688ff` | Main online dan sapaan di dashboard |
| `bc9de77` | Navigasi sidebar |
| `2ee603b` | Pengaturan, coach, dan main lawan coach |
| `8a65a3c`, `eedd568` | Animasi akhir partai dan susunan ala turnamen |
| `50174cd` | Deploy gratis: worker tertanam, metadata domain, panduan Render, robots dan sitemap |
| `5ca362c` | Home di `/`, Analysis pindah ke `/analysis` |
| `045db6e` | Thumbnail berita, mode terang/gelap, tombol bahasa baru, pencarian cepat |
| `5db23bf`, `0a6dbfd`, `2d9f29d` | Palet terang dan gelap, ritme sidebar, navigasi bawah di ponsel |
| `127acb0`, `d9106c7` | Fitur Study publik/privat, sidebar per kategori |
| `cfe799f` | Favicon logo EveryChess, tombol menu seragam, "Dashboard" menjadi "Home" |
| `d2fdab2` | Label Username, tautkan dan impor partai Lichess/Chess.com saat daftar dan di profil |
| `f1a5435` | Perbaikan scroll Blindfold di ponsel |

---

## 15. Status produksi (everychess.site)

Diperiksa pada 1 Desember 2026, sebagai pengunjung yang belum masuk.

| Bagian | Hasil |
| --- | --- |
| Semua halaman (Home, Analysis, Opening, Panduan, Partai, Puzzle, Blindfold, Main, Study, Pengaturan, Profil, Masuk, Daftar) | 200, di bawah 2 detik |
| HTTPS | HSTS aktif. `http://` dan `www.` dialihkan ke `https://everychess.site` |
| Stockfish di browser | Berjalan sampai kedalaman 20, dengan panel coach |
| API publik (health, berita, puzzle, partai terkenal, opening, explorer) | Semua 200 |
| Main lawan coach | Berjalan (coach membalas dan berkomentar) |
| Tampilan ponsel | Header simetris dan navigasi bawah tampil |
| Konsol | Hanya 401 dari pengecekan sesi pengunjung, dan itu wajar |
| Belum diuji | Semua fitur yang butuh akun (lihat bagian 13) |

