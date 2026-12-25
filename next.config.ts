import type { NextConfig } from "next";

const production = process.env.NODE_ENV === "production";
/** Set by scripts/build-cloudflare.ts. sharp is a native library, which Cloudflare cannot run. */
const cloudflare = process.env.CLOUDFLARE_BUILD === "yes";
const csp = [
  "default-src 'self'",
  // Next.js needs inline bootstrap scripts on static pages. Development also needs eval for fast refresh.
  `script-src 'self' 'unsafe-inline'${production ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self'${production ? "" : " ws:"}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  devIndicators: false,
  // Photos, garment pictures and saved Clothsy results are read from disk at run time, so the server bundle must carry them.
  outputFileTracingIncludes: {
    "/api/**": ["./assets/people/*.jpg", "./assets/garments/*.png", "./assets/plates/*", "./assets/replay/**"],
    "/audits/**": ["./assets/replay/**"],
  },
  ...(cloudflare ? { turbopack: { resolveAlias: { sharp: "./cloudflare/no-sharp.ts" } } } : { serverExternalPackages: ["sharp"] }),
  // Only public pictures may be resized and cached. A visitor's own photo or result (/api/live) never is.
  // Cloudflare's free plan has no resizer and its stand-in cannot find pictures under /api, so that build links to the originals.
  images: { unoptimized: cloudflare, localPatterns: ["/home/**", "/products/**", "/sample/**", "/api/images/**", "/api/people/**", "/api/shirt/**"].map((pathname) => ({ pathname, search: "" })) },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "content-security-policy", value: csp },
          { key: "x-content-type-options", value: "nosniff" },
          { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
          { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      ...["clothes", "home", "products"].map((folder) => ({ source: `/${folder}/:file*`, headers: [{ key: "cache-control", value: "public, max-age=604800" }] })),
      { source: "/sample/:file*", headers: [{ key: "cache-control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
};
export default config;
