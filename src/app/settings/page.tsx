import type { Metadata } from "next";
import { Settings } from "@/components/Settings";

export const metadata: Metadata = { title: "Pengaturan · EveryChess", description: "Atur papan, bidak, premove, suara, coach, dan kemampuan." };

export default function SettingsPage() {
  return <Settings />;
}
