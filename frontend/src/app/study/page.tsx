import type { Metadata } from "next";
import { StudyHub } from "@/components/StudyHub";

export const metadata: Metadata = {
  title: "Study · EveryChess",
  description: "Koleksi study catur publik dan privat dengan bab beranotasi dan papan interaktif.",
};

export default function StudyPage() {
  return <StudyHub />;
}
