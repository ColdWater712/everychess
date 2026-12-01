import type { Metadata } from "next";
import { Suspense } from "react";
import { OpeningGuide } from "@/components/OpeningGuide";

export const metadata: Metadata = {
  title: "Panduan opening · EveryChess",
  description: "Cara memainkan tiap variasi opening untuk Putih dan Hitam: rencana, serangan, pertahanan, pengembangan buah, dan struktur bidak.",
};

export default function OpeningGuidePage() {
  return (
    <Suspense fallback={<main className="workspace" id="guide" />}>
      <OpeningGuide />
    </Suspense>
  );
}
