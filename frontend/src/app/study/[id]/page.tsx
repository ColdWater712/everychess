import type { Metadata } from "next";
import { Suspense } from "react";
import { StudyDetail } from "@/components/StudyDetail";

export const metadata: Metadata = {
  title: "Study · EveryChess",
  description: "Pelajari dan sunting bab study catur di EveryChess.",
};

export default function StudyDetailPage() {
  return (
    <Suspense fallback={<main className="page page-wide" id="study-detail" />}>
      <StudyDetail />
    </Suspense>
  );
}
