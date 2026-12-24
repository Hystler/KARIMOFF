import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === "production";

function httpsMediaPattern(value) {
  if (!value) return null;

  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;

    return {
      hostname: url.hostname,
      pathname: `${url.pathname.replace(/\/+$/, "") || ""}/**`,
      port: url.port,
      protocol: "https"
    };
  } catch {
    return null;
  }
}

const cdnPattern = httpsMediaPattern(process.env.S3_CDN_BASE_URL);
const storagePattern = httpsMediaPattern(process.env.S3_PUBLIC_BASE_URL);
const telegramLoginOrigin = "https://oauth.telegram.org";
const telegramAuthDocumentRoutes = ["/login", "/register", "/profile"];
const mediaOrigins = [
  "https://s3.twcstorage.ru",
  storagePattern ? `https://${storagePattern.hostname}${storagePattern.port ? `:${storagePattern.port}` : ""}` : null,
  cdnPattern ? `https://${cdnPattern.hostname}${cdnPattern.port ? `:${cdnPattern.port}` : ""}` : null
].filter(Boolean);

function buildContentSecurityPolicy({ telegramLogin = false, maxMiniApp = false, deliveryMap = false } = {}) {
  const telegramOrigin = telegramLogin ? ` ${telegramLoginOrigin}` : "";
  const maxBridgeOrigin = maxMiniApp ? " https://st.max.ru" : "";
  const frameAncestors = maxMiniApp ? "https://max.ru https://*.max.ru" : "'none'";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}${telegramOrigin}${maxBridgeOrigin}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${mediaOrigins.join(" ")}${deliveryMap ? " https://tile.openstreetmap.org" : ""}`,
    "font-src 'self' data:",
    `connect-src 'self'${telegramOrigin}`,
    `media-src 'self' ${mediaOrigins.join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
    "upgrade-insecure-requests"
  ].join("; ");
}

const contentSecurityPolicy = buildContentSecurityPolicy();
const telegramLoginContentSecurityPolicy = buildContentSecurityPolicy({ telegramLogin: true });
const maxMiniAppContentSecurityPolicy = buildContentSecurityPolicy({ maxMiniApp: true });

/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  output: process.env.VERCEL ? undefined : "standalone",
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb"
    }
  },
  images: {
    formats: ["image/webp"],
    imageSizes: [128, 192, 256, 320, 384, 480, 512],
    minimumCacheTTL: 2678400,
    localPatterns: [
      { pathname: "/assets/bistro/*", search: "" },
      {
        pathname: "/assets/products/**",
        search: "?v=20260926"
      }
    ],
    remotePatterns: [
      {
        hostname: "s3.twcstorage.ru",
        protocol: "https"
      },
      ...(storagePattern ? [storagePattern] : []),
      ...(cdnPattern ? [cdnPattern] : [])
    ]
  },
  outputFileTracingRoot: __dirname,
  async headers() {
    const securityHeaders = [
      { key: "Content-Security-Policy", value: contentSecurityPolicy },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-DNS-Prefetch-Control", value: "off" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" }
    ];

    if (isProduction) {
      securityHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains"
      });
    }

    const routes = [
      {
        source: "/assets/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }]
      },
      { source: "/(.*)", headers: securityHeaders },
      // CSP and COOP are document policies; links into these routes must perform a full navigation.
      ...telegramAuthDocumentRoutes.map((source) => ({
        source,
        headers: [
          { key: "Content-Security-Policy", value: telegramLoginContentSecurityPolicy },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" }
        ]
      })),
      {
        source: "/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }
        ]
      },
      {
        source: "/admin/delivery-zone",
        headers: [{ key: "Content-Security-Policy", value: buildContentSecurityPolicy({ deliveryMap: true }) }]
      },
      {
        source: "/integrations/max/app",
        headers: [
          { key: "Content-Security-Policy", value: maxMiniAppContentSecurityPolicy },
          { key: "Cross-Origin-Opener-Policy", value: "unsafe-none" }
        ]
      }
    ];

    // WebKit also upgrades loopback form submissions to HTTPS. Keep every
    // document-specific policy, removing just that directive for local hosts.
    const loopbackPolicies = routes.flatMap(({ source, headers }) => {
      const csp = headers.find(({ key }) => key === "Content-Security-Policy");
      if (!csp) return [];
      return [{
        source,
        has: [{ type: "host", value: "(?:localhost|127\\.0\\.0\\.1)" }],
        headers: [{ key: csp.key, value: csp.value.replace(/; upgrade-insecure-requests$/, "") }]
      }];
    });
    return [...routes, ...loopbackPolicies];
  }
};

export default nextConfig;
