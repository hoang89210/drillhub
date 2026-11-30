import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // All app pages read live (simulated or DB) data per request, so Cache Components is off.
  cacheComponents: false,
  serverExternalPackages: ["exceljs", "pg"],
  poweredByHeader: false,
  // Dev-only: allow Cloudflare quick tunnels to load Next dev assets/HMR.
  allowedDevOrigins: ["*.trycloudflare.com"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
};

export default nextConfig;
