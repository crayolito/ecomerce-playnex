import type { NextConfig } from "next";
import { assertPublicAppUrl } from "./src/lib/email/app-url";

// `NEXT_PUBLIC_APP_URL` se inlinea en build: sin la variable los links de los
// correos apuntarían a localhost. Next carga `.env*` antes de este archivo, así
// que el guard ve el mismo entorno que el build. En desarrollo devuelve el
// fallback documentado y no rompe `next dev`.
assertPublicAppUrl(process.env, { mode: "build" });

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
