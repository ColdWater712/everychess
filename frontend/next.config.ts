import type { NextConfig } from "next";

// The browser only talks to this origin; /api is proxied to the FastAPI backend,
// so the session cookie stays first-party and no CORS is needed.
const backend = (process.env.BACKEND_URL ?? "http://localhost:8000").replace(/\/$/, "");

const isDev = process.env.NODE_ENV === "development";

// Inline scripts stay allowed (Next's own bootstrap and the theme script in layout); nonces would make every page dynamic.
// Stockfish runs as WebAssembly in a same-origin worker; Lichess and Chess.com are read for account imports;
// news thumbnails come from the feeds' own https hosts.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data: https:",
  "font-src 'self' data:",
  `connect-src 'self' https://lichess.org https://api.chess.com${isDev ? " ws: http://localhost:*" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  cacheComponents: true,
  // Lets the dev server load scripts when the app is opened as 127.0.0.1 (a second cookie jar for two-player testing)
  allowedDevOrigins: ["127.0.0.1"],
  partialPrefetching: true,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
