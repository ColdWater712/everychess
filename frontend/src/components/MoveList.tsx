"use client";

import { Fragment, useEffect, useRef } from "react";
import { noveltyId, type GameNode, type GameTree } from "@/lib/tree";
import { GLYPH, type MoveReview } from "@/lib/review";
import type { Dict } from "@/lib/i18n";

type Props = {
  tree: GameTree;
  currentId: string;
  reviews: Record<string, MoveReview>;
  onSelect: (id: string) => void;
  t: Dict;
};

function MoveButton({
  node,
  current,
  review,
  novelty,
  onSelect,
  t,
}: {
  node: GameNode;
  current: boolean;
  review?: MoveReview;
  novelty?: boolean;
  onSelect: (id: string) => void;
  t: Dict;
}) {
  const c = review?.classification;
  return (
    <button
      type="button"
      className="move"
      data-current={current || undefined}
      data-class={c}
      data-novelty={novelty || undefined}
      aria-current={current ? "step" : undefined}
      onClick={() => onSelect(node.id)}
    >
      <span className="move-san">{node.san}</span>
      <span className="move-marks">
        {novelty && (
          <span className="glyph glyph-novelty" title={t.noveltyMark}>
            N<span className="sr-only"> {t.noveltyMark}</span>
          </span>
        )}
        {c && GLYPH[c] && (
          <span className="glyph" data-class={c} title={t.classes[c]}>
            {GLYPH[c]}
            <span className="sr-only"> {t.classes[c]}</span>
          </span>
        )}
      </span>
    </button>
  );
}

/** A side line written out inline, with its own nested side lines in brackets. */
function Variation({ tree, startId, currentId, onSelect, t }: { tree: GameTree; startId: string; currentId: string; onSelect: (id: string) => void; t: Dict }) {
  const out: React.ReactNode[] = [];
  let node: GameNode | undefined = tree.nodes[startId];
  let first = true;
  while (node) {
    const before = node.ply - 1;
    const num = Math.floor(before / 2) + 1;
    const white = before % 2 === 0;
    out.push(
      <Fragment key={node.id}>
        {(white || first) && <span className="var-num">{white ? `${num}.` : `${num}...`}</span>}
        <MoveButton node={node} current={node.id === currentId} onSelect={onSelect} t={t} />
      </Fragment>,
    );
    const parent: GameNode = node;
    for (const side of parent.children.slice(1)) {
      out.push(
        <span key={`v${side}`} className="var-nested">
          (<Variation tree={tree} startId={side} currentId={currentId} onSelect={onSelect} t={t} />)
        </span>,
      );
    }
    first = parent.children.length > 1;
    node = parent.children[0] ? tree.nodes[parent.children[0]] : undefined;
  }
  return <>{out}</>;
}

export function MoveList({ tree, currentId, reviews, onSelect, t }: Props) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[aria-current="step"]');
    el?.scrollIntoView({ block: "nearest", inline: "nearest", container: "nearest" } as ScrollIntoViewOptions);
  }, [currentId]);

  const root = tree.nodes[tree.rootId];
  const novelty = noveltyId(tree);
  const result = tree.headers.Result;
  const finished = result === "1-0" || result === "0-1" || result === "1/2-1/2";
  if (!root.children.length) {
    return (
      <div className="moves-empty">
        <p className="moves-empty-title">{t.noMoves}</p>
        <p className="moves-empty-hint">{t.noMovesHint}</p>
      </div>
    );
  }

  // Rows of the main line: [number, white move, black move], with side lines between rows.
  type Row = { num: number; white?: GameNode; black?: GameNode; variations: string[] };
  const rows: Row[] = [];
  let parent: GameNode = root;
  while (parent.children[0]) {
    const node = tree.nodes[parent.children[0]];
    const before = node.ply - 1;
    const num = Math.floor(before / 2) + 1;
    const isWhite = before % 2 === 0;
    let row = rows[rows.length - 1];
    if (isWhite || !row || row.num !== num || row.variations.length) {
      row = { num, variations: [] };
      rows.push(row);
    }
    if (isWhite) row.white = node;
    else row.black = node;
    const sides = parent.children.slice(1);
    if (sides.length) {
      row.variations.push(...sides);
    }
    parent = node;
  }

  return (
    <ol className="moves" ref={listRef} aria-label={t.moves}>
      {rows.map((r, i) => (
        <li key={i} className="moves-row">
          <span className="moves-num">{r.num}</span>
          {r.white ? (
            <MoveButton node={r.white} current={r.white.id === currentId} review={reviews[r.white.id]} novelty={r.white.id === novelty} onSelect={onSelect} t={t} />
          ) : (
            <span className="move move-empty">…</span>
          )}
          {r.black ? (
            <MoveButton node={r.black} current={r.black.id === currentId} review={reviews[r.black.id]} novelty={r.black.id === novelty} onSelect={onSelect} t={t} />
          ) : (
            <span className="move move-empty" />
          )}
          {r.variations.length > 0 && (
            <div className="variations">
              {r.variations.map((v) => (
                <p key={v} className="variation">
                  <Variation tree={tree} startId={v} currentId={currentId} onSelect={onSelect} t={t} />
                </p>
              ))}
            </div>
          )}
        </li>
      ))}
      {finished && (
        <li className="moves-result">
          <span className="moves-result-score">{result === "1/2-1/2" ? "½–½" : result.replace("-", "–")}</span>
          <span className="moves-result-text">{result === "1-0" ? t.resultWhite : result === "0-1" ? t.resultBlack : t.resultDraw}</span>
        </li>
      )}
    </ol>
  );
}
