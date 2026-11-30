import type { Metadata } from "next";
import { StudyDetail } from "@/components/StudyDetail";

export const metadata: Metadata = {
  title: "Study · EveryChess",
  description: "Pelajari dan sunting bab study catur di EveryChess.",
};

export default function StudyDetailPage() {
  return <StudyDetail />;
}
