import type { Metadata } from "next";
import { Profile } from "@/components/Profile";

export const metadata: Metadata = {
  title: "Profil · EveryChess",
  description: "Atur kemampuan, bahasa, dan akun EveryChess Anda.",
};

export default function ProfilePage() {
  return <Profile />;
}
