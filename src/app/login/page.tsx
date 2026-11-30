import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage } from "@/components/AuthPage";

export const metadata: Metadata = { title: "Masuk · EveryChess", description: "Masuk ke akun EveryChess Anda." };

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="page page-auth" id="auth" />}>
      <AuthPage mode="signin" />
    </Suspense>
  );
}
