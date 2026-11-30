import type { Metadata } from "next";
import { Suspense } from "react";
import { ProGamesPage } from "@/components/ProGames";

export const metadata: Metadata = {
  title: "Database partai profesional · EveryChess",
  description: "Cari partai over-the-board pemain profesional menurut pemain, turnamen, tahun, atau variasi opening.",
};

export default function GamesPage() {
  return (
    <Suspense fallback={<main className="page" id="games" />}>
      <ProGamesPage />
    </Suspense>
  );
}
