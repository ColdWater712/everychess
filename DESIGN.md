# Design

Direction: the category standard for chess analysis (Lichess and Chess.com are the craft bar), chosen by the product owner on 2026-11-29. Tokens live in `src/app/globals.css`.

## Colour

- Graphite neutral ramp, dark by default (players review games after playing, often in the evening, for long sessions): `--bg #141517`, `--surface-1 #1b1c1f`, `--surface-2 #232428`, `--surface-3 #2d2f34`, hairlines at 8% and 16% of the text colour.
- Text roles: `--text #ebe9e4`, `--text-2 #b4b1aa`, `--text-3 #8c8981`.
- One accent, blue `#6aa6e6`, for the primary action, selection, the current move and engine arrows. Dark ink `#0d1a28` on it.
- Board: light `#ead9bb`, dark `#b38a5e`; last move tinted yellow, selection tinted with the accent.
- Move quality colours only carry meaning and always come with a word or a glyph: best `#74b360`, excellent `#93c27e`, inaccuracy `#e2b84d`, mistake `#e78d3e`, blunder `#e45e52`.

## Type

- UI: Figtree. Figures, scores, ratings and move numbers: JetBrains Mono with tabular figures.
- Sizes 11 to 22px; weights 400, 500, 600. Sentence case everywhere.

## Signature

Informator glyphs (`?!`, `?`, `??`) on solid colour chips mark weak moves in the move list, the verdict panel and the summary table. Good moves carry no glyph, so the weak ones stand out.

## Components

- Radii: 6 controls inside panels, 8 buttons and inputs, 12 panels.
- Buttons: primary (accent fill), quiet (surface fill with hairline), icon buttons 40px (44px on phones).
- Segmented controls for level and language are radio groups.
- Panels: surface-1 with a hairline border, no shadows; the board alone carries a soft shadow.
- Dialog: native `<dialog>` with light dismiss.
- Top bar: one row everywhere. Menu toggle and brand on the left, language, page actions and account on the right; controls never drop to a row of their own.
- Navigation lives in a sidebar (icon + label per section, current page marked with an accent edge). Wide screens (1080px and up) show it beside the page; the toggle hides or shows it and the choice is remembered (`ec:sidebar`, restored before first paint). Narrower screens open it as a drawer: a manual popover made modal (rest of the page inert, Escape or a tap outside closes, focus returns to the toggle).
- Sub-sections (Openings: Repertoire, Opening guide) are a tab row under the top bar; the current tab is underlined in the accent.
- Card collections are grouped by category, one horizontal row per category (native scrolling with snap, Previous and Next buttons beside the heading), never one long vertical list. Search stays at the top of the page, with its results directly under it.
- Dashboard: a play panel beside three mini-board tiles (puzzle, opening of the day, last game). The panel stacks online clocks, a coach card with a few stacked faces, and a compact two-column grid of the main areas (analysis, puzzles, openings, games, study, blindfold), sized so the panel ends level with the tiles with no empty space in either; under a wide screen it moves above the tiles. Then latest novelties as a horizontal card row and chess news as a grid of cards. Account statistics live on the profile page, not the dashboard.
- Game cards: a 96px static mini board beside players, result and event; the whole card is one button that opens the game.
- The playing-strength choice lives on the profile page as three radio cards, not in the top bar.
- Generic side panel `.panel` with a small `.panel-label` heading; rows (`.opening-row`) are full-width buttons with a surface-2 hover. ECO codes sit in a mono `.eco-chip`.

## Layout

Board column on the left with a vertical eval bar, side column (engine, verdict, move list) on the right, game review under the board. The openings screen reuses this grid: search, position, explanation and continuations in the side column, the family index under the board. Under 1080px everything stacks; under 720px the eval bar turns horizontal above the board.

## Motion

Game end (online and against a coach), about two seconds: the losing king topples and the winning king rises and waves a green flag (draw: both kings bow), then every piece glides to the tournament arrangement: all pieces on their starting squares, kings in the centre (both on light squares e4/d5 when White wins, both on dark squares d4/e5 when Black wins, e4 and e5 for a draw), each king marked with a crown, a flag or ½. The result card appears beside the board (below it on phones) so the arrangement stays in view; closing it shows the final position again. The setting "End-of-game animation" (always, follow the device, off) defaults to always, so it plays even with reduced motion on; the other animations still follow the device.


One easing curve, 120 to 400ms, colour and transform only. No entrance animations. Reduced motion removes transitions.
