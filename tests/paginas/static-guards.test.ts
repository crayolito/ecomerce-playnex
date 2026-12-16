import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { isReservedSlug } from "../../src/lib/html/constants.ts";
import { sanitizePageHtml } from "../../src/lib/html/sanitize.ts";

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full.split(sep).join("/"));
  }
  return out;
}

test("U-23/AC-PG-06/22 estático: sink único, salida sin tags peligrosos y preview aislada", () => {
  const sinkHits = walk("src")
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    .filter((file) => readFileSync(file, "utf8").includes("dangerouslySetInnerHTML"));
  assert.deepEqual(sinkHits, ["src/features/content-pages/components/sanitized-html.tsx"]);

  const sanitized = sanitizePageHtml(
    `<p onclick="SENTINEL_ONCLICK">Hola</p><style>body{display:none}</style>` +
      `<iframe src="https://evil.example">SENTINEL_IFRAME</iframe>` +
      `<svg onload="SENTINEL_SVG"><circle/></svg><form><input name="x"></form>` +
      `<script>SENTINEL_SCRIPT</script>`,
  );
  assert.equal(sanitized.ok, true);
  if (!sanitized.ok) return;
  assert.match(sanitized.html, /Hola/);
  assert.doesNotMatch(sanitized.html, /<style|<iframe|<svg|<form|<script|SENTINEL|onclick=|onload=/i);

  const frame = readFileSync("src/features/admin/components/admin-content-page-preview.tsx", "utf8");
  assert.match(frame, /<iframe\b/);
  assert.match(frame, /sandbox=""/);
  assert.doesNotMatch(frame, /\ballow=|\ballowFullScreen\b|\bsrcDoc\b|dangerouslySetInnerHTML/);
  const previewPage = readFileSync("src/app/(preview)/admin-preview/[id]/page.tsx", "utf8");
  assert.doesNotMatch(previewPage, /<iframe\b|\ballow=|\bsrcDoc\b|dangerouslySetInnerHTML/);
});

test("U-23 estático: .cms-content usa tokens, sin hex/rgba y con responsive/max-width", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const start = css.indexOf(".cms-content {");
  assert.ok(start > 0);
  const block = css.slice(start);
  assert.equal(/rgba?\(/i.test(block), false, "sin rgba en .cms-content");
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(block), false, "sin hex en .cms-content");
  assert.match(block, /var\(--/);
  assert.match(block, /overflow-wrap:\s*anywhere/);
  assert.match(block, /max-width:\s*100%/);
  assert.match(block, /\.cms-content img/);
  assert.match(block, /\.cms-content table/);
  assert.match(block, /@media \(max-width:/);
});

test("U-23/AC-PG-22: isReservedSlug cubre rutas de primer nivel de src/app y public/", () => {
  const pages = walk("src/app").filter((file) => file.endsWith("/page.tsx"));
  assert.ok(pages.length > 0);
  for (const file of pages) {
    const rel = relative("src/app", file).split(sep).join("/");
    const segments = rel.split("/").slice(0, -1).filter((segment) => !/^\(.*\)$/.test(segment));
    if (segments.length !== 1) continue;
    const first = segments[0]!;
    if (first.startsWith("[") || first.startsWith("_")) continue;
    assert.equal(isReservedSlug(first), true, `ruta de primer nivel sin reservar: ${first} (${rel})`);
  }
  const assets = readdirSync("public");
  assert.ok(assets.length > 0);
  for (const asset of assets) {
    assert.equal(isReservedSlug(asset), true, `asset público sin reservar: ${asset}`);
  }
});

test("U-23/AC-PG-16/17/23 estático: nav, secreto acotado, schemas strict y next.config sin CSP ni SRI", () => {
  const sidebar = readFileSync("src/features/admin/components/admin-sidebar.tsx", "utf8");
  assert.match(sidebar, /id:\s*"paginas"/);
  assert.match(sidebar, /href:\s*"\/admin\/paginas"/);
  assert.match(sidebar, /icon:\s*<AdminPagesIcon/);
  assert.match(sidebar, /import[\s\S]*?AdminPagesIcon[\s\S]*?from "\.\/admin-nav-icons"/);
  const icons = readFileSync("src/features/admin/components/admin-nav-icons.tsx", "utf8");
  assert.match(icons, /export function AdminPagesIcon[\s\S]*?<svg[\s\S]*?<\/svg>/);

  const secretHits = walk("src")
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    .filter((file) => readFileSync(file, "utf8").includes("CLOUDINARY_API_SECRET"))
    .filter((file) => file !== "src/lib/cloudinary/sign-upload.ts");
  assert.deepEqual(secretHits, []);

  const contentSchemas = readFileSync("src/features/admin/data/content-pages-schemas.ts", "utf8");
  assert.equal((contentSchemas.match(/z\.strictObject\(/g) ?? []).length, 9);
  assert.equal(contentSchemas.includes("z.object("), false);
  const catalogSchemas = readFileSync("src/features/admin/data/catalog-schemas.ts", "utf8");
  assert.match(catalogSchemas, /z\.strictObject\(/);
  assert.equal(catalogSchemas.includes("z.object("), false);
  assert.match(catalogSchemas, /descriptionHtml: z\.string\(\)\.max\(PRODUCT_DESCRIPTION_HTML_MAX_BYTES\)\.nullable\(\)/);

  const nextConfig = readFileSync("next.config.ts", "utf8");
  assert.match(nextConfig, /staticSecurityHeaders\(process\.env\.NODE_ENV === "production"\)/);
  assert.doesNotMatch(
    nextConfig,
    /Content-Security-Policy|X-Frame-Options|allowedOrigins|experimental\.sri/,
  );
});
