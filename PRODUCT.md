# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (React, TypeScript), deployed on Vercel. Stage 1 runs fully in the browser: chess.js for rules, Stockfish compiled to WebAssembly in a Web Worker. A Python/FastAPI backend, PostgreSQL and an LLM explanation service follow in later stages (see the DPPL).

## Users

Chess players who want to understand their own games after playing them, usually online. Three levels the user picks, or that can be inferred from a linked Lichess or Chess.com rating:

- **Beginner** – learning tactics and basic principles; needs plain words and few numbers.
- **Advanced** – club players; want the engine's main alternatives and evaluations.
- **Master** – strong players; want deep, multi-line engine output with little hand-holding.

## Product Purpose

EveryChess analyses chess games with Stockfish and explains every move, so a player learns why a move was good or bad, not only that it was. Success: a player opens their last game, finds the turning point and understands what to do differently.

## Positioning

Engine analysis that comes with explanations grounded in the engine's own lines, in Indonesian and English, scaled to the player's level. Explanations (an LLM working only from facts the program extracts from Stockfish) arrive in stage 3; stage 1 delivers the analysis board.

## Operating Context

- Players paste PGN or FEN, or pull recent games from their Lichess or Chess.com account by username (public APIs, no login).
- Used on laptop and phone, typically right after a game.
- Analysis works in the browser without an account; an account adds saved games and server analysis.

## Capabilities and Constraints

- Stage 1: board with legal-move validation, PGN/FEN import and export, move list navigation, live Stockfish evaluation with several principal variations, whole-game analysis with an evaluation graph and move classification, game import from Lichess and Chess.com usernames, Beginner/Advanced/Master level, Indonesian and English UI.
- Stage 2: email accounts, saved games, server-side Stockfish analysis stored per game, daily analysis quota, account deletion.
- Stage 3: per-move explanations: facts extracted by code from Stockfish lines, phrased by Claude, verified against the facts, template fallback, shared cache, feedback.
- Later: professional game database, play against the engine, training from blunders.
- Stockfish is GPL v3; this repository is public and GPL v3 licensed.
- Move-classification thresholds are initial values to be calibrated.

## Brand Commitments

Name: EveryChess. No logo, colours or other assets exist yet. Visual direction: the category standard, alongside Lichess and Chess.com (chosen 2026-11-29).

## Evidence on Hand

None. No users, testimonials, ratings, or statistics exist; do not invent any.

## Product Principles

1. The engine is the source of truth; nothing shown contradicts its lines.
2. Explain, don't just score: every number should lead to a reason or a better move.
3. Meet players at their level instead of one interface for everyone.
4. Analysis works instantly in the browser, without an account.

## Accessibility & Inclusion

Move classifications are shown with symbols and words, never colour alone. The board must be operable by keyboard. Bilingual UI (Indonesian, English).
