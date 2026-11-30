import type { Metadata } from "next";
import { Dashboard } from "@/components/Dashboard";

export const metadata: Metadata = { title: "Dashboard · EveryChess", description: "Partai tersimpan, akurasi langkah, dan perkembangan rating puzzle Anda." };

export default function DashboardPage() {
  return <Dashboard />;
}
