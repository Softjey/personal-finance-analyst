import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  turbopack: {
    root: process.cwd(),
  },
  // The pages that grant access must not be framed (clickjacking).
  headers: async () =>
    ["/oauth/:path*", "/connect"].map((source) => ({
      source,
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        // "no-referrer" would make browsers send `Origin: null` with the consent form.
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    })),
};

export default nextConfig;
