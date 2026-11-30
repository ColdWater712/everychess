// Writes public/data/openings.json from backend/data (the committed source of truth).
// Compact rows: [slug, eco, name, moves (SAN, space separated), parent index or -1, engine score or null]
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "backend", "data", "openings.json");
const evalSrc = join(root, "backend", "data", "openings-eval.json");
const out = join(root, "public", "data", "openings.json");

const newest = Math.max(statSync(src).mtimeMs, existsSync(evalSrc) ? statSync(evalSrc).mtimeMs : 0);
if (existsSync(out) && statSync(out).mtimeMs >= newest) process.exit(0);

const openings = JSON.parse(readFileSync(src, "utf8"));
const evals = existsSync(evalSrc) ? JSON.parse(readFileSync(evalSrc, "utf8")) : {};
const index = new Map(openings.map((o, i) => [o.slug, i]));
const rows = openings.map((o) => {
  const e = evals[o.slug];
  return [o.slug, o.eco, o.name, o.san.join(" "), o.parent ? index.get(o.parent) : -1, e ? `${e.score_type}:${e.score_value}` : null];
});
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ version: 1, rows }));
console.log(`openings: ${rows.length} variations -> public/data/openings.json`);
