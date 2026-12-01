import type { Metadata } from "next";
import { Blindfold } from "@/components/Blindfold";

export const metadata: Metadata = {
  title: "Latihan blindfold · EveryChess",
  description: "Main catur melawan Stockfish tanpa melihat buah: ketik langkah, intip papan bila perlu, lalu analisis partainya.",
};

export default function BlindfoldPage() {
  return <Blindfold />;
}
