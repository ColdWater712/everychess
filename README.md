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

Penjelasan alasan tiap langkah oleh AI direncanakan untuk tahap 3.

## Menjalankan

Butuh Node.js 20 atau lebih baru.

```bash
npm install      # juga menyalin Stockfish ke public/stockfish
npm run dev      # http://localhost:3000
npm run build    # build produksi
```

## Deploy ke Vercel

Impor repositori ini di Vercel tanpa pengaturan tambahan. `npm install` menjalankan `postinstall` yang menyalin file Stockfish ke `public/stockfish`. Versi single-thread tidak membutuhkan header cross-origin isolation.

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

Ambang klasifikasi langkah masih nilai awal dan perlu dikalibrasi.

## Lisensi

GPL-3.0-or-later, lihat [LICENSE](LICENSE).

- Stockfish dan [stockfish.js](https://github.com/nmrugg/stockfish.js): GPL v3.
- Bidak catur "cburnett" oleh Colin M.L. Burnett: GPLv2+, diambil dari [Lichess](https://github.com/lichess-org/lila).
- Rumus peluang menang dan akurasi mengikuti yang dipublikasikan Lichess.
