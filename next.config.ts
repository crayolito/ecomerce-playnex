import type { NextConfig } from "next";
import { assertPublicAppUrl } from "./src/lib/email/app-url";
import { staticSecurityHeaders } from "./src/lib/security/security-headers";

// `NEXT_PUBLIC_APP_URL` se inlinea en build: sin la variable los links de los
// correos apuntarían a localhost. Next carga `.env*` antes de este archivo, así
// que el guard ve el mismo entorno que el build. En desarrollo devuelve el
// fallback documentado y no rompe `next dev`.
assertPublicAppUrl(process.env, { mode: "build" });

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  serverExternalPackages: ["geoip-lite"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  headers() {
    return [
      {
        source: "/:path*",
        headers: staticSecurityHeaders(process.env.NODE_ENV === "production"),
      },
    ];
  },
};

export default nextConfig;
