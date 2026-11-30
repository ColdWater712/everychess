/** A small, static board drawn from a FEN. Decorative: the card around it names the game in text. */
export function MiniBoard({ fen, highlight, flip }: { fen: string; highlight?: string[]; flip?: boolean }) {
  const rows = fen.split(" ")[0].split("/");
  const cells: { sq: string; piece: string | null; dark: boolean }[] = [];
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) {
        for (let i = 0; i < Number(ch); i++, f++) cells.push({ sq: "abcdefgh"[f] + (8 - r), piece: null, dark: (r + f) % 2 === 1 });
      } else {
        const color = ch === ch.toUpperCase() ? "w" : "b";
        cells.push({ sq: "abcdefgh"[f] + (8 - r), piece: color + ch.toUpperCase(), dark: (r + f) % 2 === 1 });
        f++;
      }
    }
  });
  if (flip) cells.reverse();
  return (
    <div className="miniboard" aria-hidden="true">
      {cells.map((c) => (
        <span key={c.sq} className={`mini-sq${c.dark ? " mini-dark" : ""}${highlight?.includes(c.sq) ? " mini-hl" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {c.piece && <img src={`/pieces/${c.piece}.svg`} alt="" loading="lazy" decoding="async" />}
        </span>
      ))}
    </div>
  );
}
