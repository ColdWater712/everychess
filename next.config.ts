import type { NextConfig } from "next";

// The browser only talks to this origin; /api is proxied to the FastAPI backend,
// so the session cookie stays first-party and no CORS is needed.
const backend = (process.env.BACKEND_URL ?? "http://localhost:8000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
