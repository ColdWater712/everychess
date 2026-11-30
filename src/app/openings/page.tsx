import type { Metadata } from "next";
import { Suspense } from "react";
import { Openings } from "@/components/Openings";

export const metadata: Metadata = {
  title: "Repertoire opening · EveryChess",
  description: "Semua variasi opening bernama dari A00 sampai E99, dengan evaluasi Stockfish dan penjelasan tiap variasi.",
};

export default function OpeningsPage() {
  return (
    <Suspense fallback={<main className="workspace" id="board" />}>
      <Openings />
    </Suspense>
  );
}
