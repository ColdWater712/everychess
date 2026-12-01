import type { Metadata } from "next";
import { Analysis } from "@/components/Analysis";

export const metadata: Metadata = {
  title: "Analysis · EveryChess",
  description:
    "Analisis partai catur dengan Stockfish di browser: evaluasi tiap langkah, klasifikasi blunder dan kesalahan, impor dari PGN, Lichess, atau Chess.com.",
};

export default function AnalysisPage() {
  return <Analysis />;
}
