import type { Metadata, Viewport } from "next";
import { Figtree, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { PREFS_BOOT } from "@/lib/prefsBoot";

const uiFont = Figtree({ variable: "--font-sans", subsets: ["latin"] });
const numFont = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin"] });

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://everychess.site";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "EveryChess · Analisis catur dengan Stockfish",
  description:
    "Analisis partai catur dengan Stockfish di browser: evaluasi tiap langkah, klasifikasi blunder dan kesalahan, impor dari PGN, Lichess, atau Chess.com.",
  openGraph: {
    title: "EveryChess",
    description: "Analisis partai catur dengan Stockfish, langsung di browser.",
    url: siteUrl,
    siteName: "EveryChess",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#141517" },
    { media: "(prefers-color-scheme: light)", color: "#f4f2ed" },
  ],
  colorScheme: "dark light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className={`${uiFont.variable} ${numFont.variable}`} suppressHydrationWarning>
      <head>
        {/* Restores the board look and a hidden sidebar before the first paint, so nothing jumps */}
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
