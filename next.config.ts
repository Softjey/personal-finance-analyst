import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

/**
 * Next inlines scripts into its pages, so without per-request nonces (which would make every page
 * dynamic and need a proxy) 'unsafe-inline' stays; everything else is limited to this site.
 * There is no form-action: it also applies to redirects, and MCP consent redirects to the client.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Not "no-referrer": browsers would then send `Origin: null` with our own forms.
  { key: "Referrer-Policy", value: "same-origin" },
  // Browsers ignore it over plain http.
  ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  poweredByHeader: false,
  // The Docker image runs the self-contained server; `npm start` needs the ordinary output.
  output: process.env.BUILD_STANDALONE === "1" ? "standalone" : undefined,
  // No next/image here, so the image needs no sharp (and none of its LGPL libvips binaries).
  images: { unoptimized: true },
  outputFileTracingExcludes: { "/*": ["node_modules/sharp/**", "node_modules/@img/**"] },
  turbopack: {
    root: process.cwd(),
  },
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
};

export default nextConfig;
