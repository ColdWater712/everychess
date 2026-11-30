import type { Metadata } from "next";
import { Suspense } from "react";
import { Play } from "@/components/Play";

export const metadata: Metadata = {
  title: "Main online · EveryChess",
  description: "Main catur online dengan kontrol waktu pilihan dan lawan dengan rating yang sebanding.",
};

export default function PlayPage() {
  return (
    <Suspense fallback={<main className="page" id="play" />}>
      <Play />
    </Suspense>
  );
}
