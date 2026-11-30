import type { Metadata, Viewport } from "next";
import { Figtree, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const uiFont = Figtree({ variable: "--font-sans", subsets: ["latin"] });
const numFont = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "EveryChess · Analisis catur dengan Stockfish",
  description:
    "Analisis partai catur dengan Stockfish di browser: evaluasi tiap langkah, klasifikasi blunder dan kesalahan, impor dari PGN, Lichess, atau Chess.com.",
  openGraph: {
    title: "EveryChess",
    description: "Analisis partai catur dengan Stockfish, langsung di browser.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#141517",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className={`${uiFont.variable} ${numFont.variable}`} suppressHydrationWarning>
      <head>
        {/* Restores a hidden sidebar before the first paint, so the page does not jump */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('ec:sidebar')==='closed')document.documentElement.dataset.sidebar='closed'}catch(e){}" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
