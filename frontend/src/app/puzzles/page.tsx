import type { Metadata } from "next";
import { Puzzles } from "@/components/Puzzles";

export const metadata: Metadata = {
  title: "Puzzle catur · EveryChess",
  description: "Latihan taktik dengan puzzle dari database Lichess, disesuaikan dengan rating Anda dan bisa dipilih per tema.",
};

export default function PuzzlesPage() {
  return <Puzzles />;
}
