# Opening names

`a.tsv` to `e.tsv` come unchanged from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings), released into the public domain under CC0-1.0. Columns: `eco`, `name`, `pgn`.

`../openings.json` is generated from them with `python -m app.openings build`; `../openings-eval.json` holds Stockfish's evaluation of each final position (`python -m app.openings analyse`).
