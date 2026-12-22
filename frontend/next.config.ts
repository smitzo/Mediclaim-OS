import type { NextConfig } from "next";

const apiOrigin = (() => {
  // "/" means the API is served from this site's own origin.
  try { return new URL(process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000").origin; } catch { return ""; }
})();
const development = process.env.NODE_ENV === "development";

// Next.js writes inline scripts into prerendered pages, so scripts allow 'unsafe-inline'.
// Claim PDFs are shown in a frame from a blob: URL that this page creates.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "media-src 'self'",
  `connect-src 'self' ${apiOrigin}${development ? " ws:" : ""}`.trim(),
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  typedRoutes: true,
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
      ],
    }];
  },
};

export default nextConfig;
