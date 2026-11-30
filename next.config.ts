import type { NextConfig } from "next";

// The browser only talks to this origin; /api is proxied to the FastAPI backend,
// so the session cookie stays first-party and no CORS is needed.
const backend = (process.env.BACKEND_URL ?? "http://localhost:8000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Lets the dev server load scripts when the app is opened as 127.0.0.1 (a second cookie jar for two-player testing)
  allowedDevOrigins: ["127.0.0.1"],
  partialPrefetching: true,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
