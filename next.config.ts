import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  turbopack: {
    root: here,
  },
  outputFileTracingRoot: here,
  // topsail.live is a short alias; topsailtraffic.com is canonical.
  // Baseline hardening. No Content-Security-Policy on purpose: Next's inline
  // scripts, HLS blob playback, the DriveNC map iframe and Pulse would each
  // need an allowance, and a wrong one breaks the cams. The one exception is
  // /embed, the widget other sites frame: it alone drops X-Frame-Options (which
  // has no "allow everyone" value) and says so with frame-ancestors instead.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=()" },
        ],
      },
      {
        // Everything except exactly /embed (/embedded and /embed/x stay protected).
        source: "/((?!embed$).*)",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        source: "/embed",
        headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }],
      },
    ];
  },
  // Header sources ignore case, so /EMBED is frameable too. Serve it the widget:
  // its 404 page carries the site's own links, which would let a frame walk
  // into every other page.
  async rewrites() {
    return { beforeFiles: [], afterFiles: [], fallback: [{ source: "/embed", destination: "/embed" }] };
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "topsail.live" }],
        destination: "https://topsailtraffic.com/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
