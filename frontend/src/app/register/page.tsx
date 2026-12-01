import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage } from "@/components/AuthPage";

export const metadata: Metadata = { title: "Daftar · EveryChess", description: "Buat akun EveryChess untuk menyimpan partai, analisis server, dan rating puzzle." };

export default function RegisterPage() {
  return (
    <Suspense fallback={<main className="page page-auth" id="auth" />}>
      <AuthPage mode="signup" />
    </Suspense>
  );
}
