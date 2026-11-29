// Copies the single-threaded lite Stockfish build from node_modules into public/,
// so it is served as a static file and runs in a Web Worker without cross-origin isolation.
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "stockfish", "bin");
const out = join(root, "public", "stockfish");
const files = ["stockfish-19-lite-single.js", "stockfish-19-lite-single.wasm"];

if (!existsSync(src)) {
  console.warn("copy-stockfish: node_modules/stockfish/bin not found, skipped");
  process.exit(0);
}
mkdirSync(out, { recursive: true });
for (const f of files) copyFileSync(join(src, f), join(out, f));
console.log(`copy-stockfish: ${files.length} files copied to public/stockfish`);
