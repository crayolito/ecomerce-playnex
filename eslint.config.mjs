import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // La ruta dinámica raíz `src/app/(shop)/[slug]/page.tsx` hace que
    // `@next/next/no-html-link-for-pages` trate cualquier URL de un segmento
    // como página y marque `<a>` legítimos de chrome/auth/cuenta (propiedad de
    // otras specs). Se desactiva solo en esos componentes existentes.
    files: [
      "src/features/auth-pages/components/login-form.tsx",
      "src/features/cuenta/components/password-form.tsx",
      "src/features/shop-home/components/products-section.tsx",
      "src/features/shop-home/components/store-header.tsx",
    ],
    rules: {
      "@next/next/no-html-link-for-pages": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Stryker sandboxes (gitignored) — no deben entrar al gate lint.
    ".stryker-tmp/**",
    "reports/**",
  ]),
]);

export default eslintConfig;
