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

## Fitur tahap 4c: puzzle

Halaman **Puzzle** (`/puzzles`) memakai [database puzzle Lichess](https://database.lichess.org/#puzzles) (CC0).

- Impor mengambil sekitar 7.000 puzzle per rentang 100 rating. Yang diambil hanya puzzle yang populer, sering dimainkan, dan ratingnya sudah stabil. Berkas Lichess (310 MB) dibaca sambil diunduh dan tidak pernah disimpan utuh di disk.
- Puzzle disajikan di sekitar rating puzzle pemain, bisa disaring per tema (garpu, ikatan, mat dalam 2, akhir benteng, dan lainnya). Puzzle yang sudah dicoba tidak muncul lagi untuk akun yang sama.
- Rating puzzle memakai rumus Elo (K = 24) dan hanya percobaan pertama yang dihitung. Pemain yang masuk menyimpannya di akun, sedangkan yang belum masuk menyimpannya di browser.
- Setelah puzzle selesai, tema taktisnya dijelaskan, dan posisinya bisa dibuka di papan analisis.

```bash
cd backend
python -m app.puzzles import                 # ke database di EC_DATABASE_URL
python -m app.puzzles import --per-band 3000 # lebih sedikit, misalnya untuk paket gratis
```

## Fitur tahap 4d: database partai profesional

Halaman **Partai** (`/games`) mencari partai menurut pemain, turnamen, dan tahun. Halaman opening menampilkan dua hal tambahan: statistik langkah master dari posisi yang sedang dilihat (jumlah partai dan skor putih/remis/hitam), dan partai terkuat dalam variasi itu.

- Importer PGN (`backend/app/progames.py`) hanya menyimpan partai over-the-board yang selesai dan dimulai dari posisi awal. Kedua pemain harus bergelar (GM, IM, WGM, WIM) atau sama-sama punya rating minimal `--min-elo` (bawaan 2300). Partai online (Lichess, Chess.com, situs bertanda INT, Titled Tuesday, bullet) disaring.
- Pohon opening menghitung setiap langkah sampai langkah ke-30 (`--max-ply`) memakai hash posisi Polyglot, jadi transposisi ikut terhitung. `prune --min-games N` membuang posisi yang jarang dimainkan supaya database tetap kecil.
- Partai yang sama dari dua sumber hanya disimpan sekali, karena tiap partai dikenali dari hash pemain, tanggal, dan langkahnya.

```bash
cd backend
python -m app.progames import twic1672g.zip twic1671g.zip   # berkas .pgn atau .zip, atau satu folder
python -m app.progames prune --min-games 2
```

**Lisensi data.** Database ini tidak berisi partai bawaan. Sumber gratis terbesar adalah [TWIC](https://theweekinchess.com/twic), dengan lebih dari 4 juta partai sejak 1994. TWIC gratis hanya untuk pemakaian pribadi ("all rights reserved"), jadi impor TWIC ke situs publik perlu izin dari pengelolanya. Kapasitas juga perlu diperhitungkan: paket gratis Neon hanya 1 GB, sedangkan satu juta partai memakan sekitar 500 MB ditambah pohon opening. Untuk paket gratis, impor subset dengan `--min-elo 2500` dan jalankan `prune`.

## Fitur tahap 4e: panduan opening, profil, dan halaman partai

- **Panduan opening** (`/openings/guide`, sub-bab dari Opening): untuk tiap variasi, panduan bagi Putih dan Hitam tentang rencana, menyerang, bertahan, pengembangan buah, struktur bidak, dan jalannya partai.
  - Faktanya dihitung kode dari posisi: pusat terbuka atau tertutup, rantai bidak beserta dasarnya, kolom terbuka dan setengah terbuka, bidak terisolasi dan dobel, ruang, buah yang belum keluar, dan rokade.
  - Fakta lain berasal dari lanjutan Stockfish dan, bila database berisi, dari partai profesional: petak favorit tiap buah 20 langkah setelah variasi, sisi rokade, terobosan bidak yang lazim, dan skor.
  - Teks AI diverifikasi seperti penjelasan langkah. Tanpa AI tersedia panduan templat dari fakta yang sama.
  - `python -m app.openings explain --guide` mengisi panduan AI untuk semua variasi.
- **Profil** (`/profile`): pilihan kemampuan (Pemula, Lanjutan, Master) dipindah dari menu atas ke sini, bersama bahasa, nama, akun Lichess dan Chess.com, rating puzzle, dan partai tersimpan.
- **Halaman Partai**: kartu dengan papan mini, pemain, hasil, dan turnamen untuk tiga bagian.
  - Partai terkenal: enam partai klasik di `backend/data/famous-games.json`, setiap langkahnya divalidasi.
  - Novelty terbaru: langkah baru di posisi yang sudah ada di database, dideteksi saat impor mulai langkah ke-8. Papan mini menampilkan posisi sebelum novelty.
  - Partai terbaru.

## Fitur tahap 4f: profil, halaman masuk, dan halaman daftar

- **Masuk** (`/login`) dan **Daftar** (`/register`) adalah halaman tersendiri, memakai formulir yang sama dengan dialog di papan analisis. `?next=/path` membawa pengguna kembali ke halaman asal, dan hanya alamat di situs ini yang diterima. Pengguna yang sudah masuk langsung diteruskan.
- Tombol akun di kanan atas mengikuti status masuk. Bila belum masuk, isinya "Masuk". Bila sudah masuk, isinya nama pengguna dan menuju Profil.
- **Profil** (`/profile`) berisi ringkasan akun (satu panggilan `GET /api/me/dashboard`), lalu pengaturan level, bahasa, dan akun:
  - Jumlah partai tersimpan dan yang sudah dianalisis.
  - Akurasi langkah Anda dan penilaian langkahnya. Warna yang Anda mainkan dikenali dari nama Lichess, Chess.com, atau nama tampilan.
  - Rating puzzle beserta grafik riwayatnya.
  - Pemakaian penjelasan AI hari ini.
  - Partai terakhir dan tombol keluar.

## Fitur tahap 4g: dashboard dan berita catur

**Dashboard** (`/dashboard`) ada di menu utama, sejajar dengan Analysis dan lainnya. Isinya ringkasan singkat semua fitur:
- Kolom aksi cepat: analisis partai, puzzle, blindfold, repertoire, database partai, dan impor.
- Tiga ubin dengan papan mini:
  - Puzzle sesuai rating Anda, langsung membuka puzzle yang sama lewat `/puzzles?id=`.
  - Opening hari ini, sama untuk semua pemain, dengan tautan ke panduannya.
  - Partai terakhir Anda, atau partai profesional terbaru bila Anda belum menyimpan partai.
- **Berita catur** dari feed RSS resmi [ChessBase](https://en.chessbase.com/feed) dan [FIDE](https://www.fide.com/feed) (`GET /api/news`).
  - Hanya judul, sumber, waktu, dan ringkasan pendek yang ditampilkan, dengan tautan ke artikel aslinya.
  - Feed diambil paling sering 30 menit sekali dan diurai dengan `defusedxml`. Bila satu sumber gagal, salinan terakhirnya tetap dipakai.
- Novelty terbaru dari database partai.

## Fitur tahap 4h: main online dan sapaan di dashboard

**Main online** (`/play`, perlu akun):
- **Kontrol waktu:** 1+0, 2+1, 3+0, 3+2, 5+0, 5+3, 10+0, 10+5, 15+10, dan 30+0. Kategori (bullet, blitz, rapid, klasik) mengikuti perkiraan durasi Lichess: waktu dasar + 40 × inkremen.
- **Matchmaking:** pemain memilih kisaran rating lawan (±100, ±200, ±400, atau bebas). Lawan dicari dengan kontrol waktu yang sama dan selisih rating dalam kisaran *kedua* pemain. Antrean dikunci dengan `FOR UPDATE SKIP LOCKED`, sehingga satu pencarian hanya dipasangkan sekali. Pencarian yang tidak dipantau selama 20 detik diabaikan.
- **Jam dihitung di server:** sisa waktu dan inkremen dihitung saat langkah diterima, dan bendera jatuh diperiksa setiap kali partai dibaca. Jam baru berjalan setelah kedua pemain melangkah. Sebelum itu partai bisa dibatalkan, dan partai yang tidak dimulai dalam 30 detik batal otomatis. Pemain yang kehabisan waktu menang remis bila lawannya tidak punya materi untuk mat.
- **Akhir partai:** skakmat, pat, materi tidak cukup, pengulangan tiga kali, aturan 50 langkah, menyerah, remis disepakati, atau waktu habis.
- **Rating:** Elo (K = 32) per kategori, dimulai dari 1500.
- **Pembaruan:** dikirim dengan long-polling (permintaan ditahan sampai ada perubahan, paling lama 20 detik), jadi tetap berjalan lewat proxy `/api` Next.js dan Vercel tanpa WebSocket. Permintaan yang menunggu tidak memegang koneksi database.

**Dashboard** kini dibuka dengan sapaan sesuai jam di perangkat ("Selamat sore, nama"), diikuti rating bullet, blitz, rapid, dan puzzle. Main online menjadi aksi utama di kolom aksi cepat.

## Fitur tahap 4i: pengaturan, coach, dan main lawan coach

- **Sidebar:** logo EveryChess, dengan **Pengaturan** dan **Profil** di bagian bawah.
- **Pengaturan** (`/settings`, disimpan di browser sebagai `ec:prefs`):
  - Warna papan (kayu, hijau, biru, batu, marmer) dan gaya bidak (klasik atau simbol).
  - Koordinat, sorotan langkah terakhir, titik langkah legal, dan panah engine.
  - Premove, promosi otomatis ke menteri, suara langkah dengan volume (dibuat dengan Web Audio, tanpa berkas suara), coach bawaan, dan kemampuan.
  - Tampilan papan diterapkan sebelum halaman pertama kali digambar.
- **Coach** (`src/lib/coaches.ts`, `backend/app/coaches.py`): Rafa (penyerang agresif), Bima (bertahan solid), Sari (master posisional), Prof. Hadi (ahli teori), Dewi (master opening), Pak Tono (master endgame), dan Kilat (ahli taktik).
  - Coach tidak pernah memainkan langkah yang jauh lebih buruk dari pilihan terbaik Stockfish. Dari kandidat yang masih dalam batas, ia memilih yang paling sesuai gayanya: skak dan serangan ke raja, keamanan raja, perkembangan dan pusat, teori dari repertoire, aktivitas raja dan bidak bebas di endgame, atau langkah paksa.
  - Di papan analisis, coach pilihan (bisa diganti kapan saja) menyarankan langkah beserta alasannya, dan penjelasan langkah memakai suaranya: persona ditambahkan ke prompt AI, dan templatnya memberi saran gaya coach.
  - Halaman Opening dan Panduan opening selalu memakai Dewi (master opening), sedangkan Puzzle memakai Kilat (ahli taktik).
- **Main lawan coach** (`/play?mode=coach`, tanpa akun): pilih coach, kekuatan (sekitar 1000 sampai penuh), dan warna. Coach bermain dengan gayanya, berkomentar setelah tiap langkah Anda (penilaian langkah, saran gaya, dan langkah terbaik bila langkah Anda kurang tepat), memberi saran bila diminta, dan partainya bisa dibuka di papan analisis.
- **Akhir partai** (online dan lawan coach): raja yang kalah tumbang, raja pemenang diberi mahkota, lalu papan ditata ulang seperti di turnamen resmi. Semua buah kembali ke petak awal, dan kedua raja ditempatkan di tengah: petak putih bila Putih menang, petak hitam bila Hitam menang, satu di masing-masing bila remis. Setelah itu muncul kartu hasil berisi rating, komentar coach, rangkuman kualitas langkah, Tinjau partai, partai baru, dan main lagi. Menutup kartu menampilkan kembali posisi terakhir.
- **Premove di partai online:** siapkan satu langkah saat giliran lawan. Langkah itu dimainkan otomatis bila masih legal.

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
| `src/components/Puzzles.tsx`, `src/lib/puzzleThemes.ts` | Layar puzzle dan label tema |
| `backend/app/puzzles.py`, `backend/app/routers/puzzles.py` | Impor dan API puzzle |
| `src/components/ProGames.tsx` | Halaman partai, panel partai master, daftar partai |
| `backend/app/progames.py`, `backend/app/routers/progames.py` | Importer PGN, pohon opening, dan API partai |
| `src/components/OpeningGuide.tsx`, `backend/app/opening_guide.py` | Panduan opening: layar, fakta, dan penulis |
| `src/components/Play.tsx`, `backend/app/play.py`, `backend/app/routers/play.py` | Main online: lobi, matchmaking, partai, jam, rating |
| `src/components/Dashboard.tsx`, `backend/app/news.py` | Dashboard dan berita catur |
| `src/components/AccountOverview.tsx`, `backend/app/routers/dashboard.py` | Ringkasan akun di halaman profil |
| `src/components/AuthPage.tsx`, `src/lib/user.ts` | Halaman masuk/daftar dan status masuk bersama |
| `src/components/Profile.tsx` | Profil dan pengaturan |
| `src/components/MiniBoard.tsx` | Papan mini statis untuk kartu partai |
| `src/components/Blindfold.tsx` | Latihan blindfold melawan engine |
| `scripts/build-openings.mjs` | Menyalin data opening ke `public/data` saat dev/build |

Ambang klasifikasi langkah masih nilai awal dan perlu dikalibrasi.

## Lisensi

GPL-3.0-or-later, lihat [LICENSE](LICENSE).

- Stockfish dan [stockfish.js](https://github.com/nmrugg/stockfish.js): GPL v3.
- Bidak catur "cburnett" oleh Colin M.L. Burnett: GPLv2+, diambil dari [Lichess](https://github.com/lichess-org/lila).
- Rumus peluang menang dan akurasi mengikuti yang dipublikasikan Lichess.
