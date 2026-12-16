import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const PREVIEW_PAGE = readFileSync(
  "src/app/(preview)/admin-preview/[id]/page.tsx",
  "utf8",
);
const PROXY = readFileSync("src/proxy.ts", "utf8");

test("U-18 preview page: authz admin, log de seguridad, validación id/versión y fail-closed", () => {
  assert.match(PREVIEW_PAGE, /export const dynamic = "force-dynamic"/);
  assert.match(PREVIEW_PAGE, /getSession\(\)/);
  assert.match(PREVIEW_PAGE, /session\.role !== "admin"/);
  assert.match(PREVIEW_PAGE, /consoleSecuritySink/);
  assert.match(PREVIEW_PAGE, /sanitizeIp\(/);
  assert.match(PREVIEW_PAGE, /"authn_missing"/);
  assert.match(PREVIEW_PAGE, /"authz_denied"/);
  assert.match(PREVIEW_PAGE, /notFound\(\)/);
  assert.match(PREVIEW_PAGE, /loadPreviewContent/);
  assert.match(PREVIEW_PAGE, /\/\^\[1-9\]\\d\*\$\//);
  assert.match(PREVIEW_PAGE, /Number\.isSafeInteger\(version\)/);
  assert.match(PREVIEW_PAGE, /catch[\s\S]*content\.preview\.render_error[\s\S]*notFound\(\)/);
  assert.match(PREVIEW_PAGE, /if \(!content\) notFound\(\)/);
});

test("U-18 preview page: banda, artículo cms-content y único sink SanitizedHtml", () => {
  assert.match(PREVIEW_PAGE, /Vista previa — no publicada/);
  assert.match(PREVIEW_PAGE, /<article className="cms-content /);
  assert.match(PREVIEW_PAGE, /<h1>\{content\.title\}<\/h1>/);
  assert.match(PREVIEW_PAGE, /<SanitizedHtml html=\{content\.html\} \/>/);
  assert.doesNotMatch(PREVIEW_PAGE, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(PREVIEW_PAGE, /StoreHeader|StoreFooter|AdminShell/);
});

test("U-18 proxy: preview headers antes de no-store y matcher literal", () => {
  assert.match(PROXY, /export function isPreviewPath/);
  assert.match(
    PROXY,
    /if \(isPreviewPath\(pathname\)\) \{[\s\S]*"Cache-Control", "no-store"[\s\S]*"Referrer-Policy", "no-referrer"[\s\S]*"X-Robots-Tag", "noindex"[\s\S]*return withDocumentCsp\(response, pathname, csp\);[\s\S]*\}/,
  );
  assert.match(PROXY, /frameAncestors: isPreviewPath\(pathname\) \? "'self'" : "'none'"/);
  assert.doesNotMatch(PROXY, /"Content-Security-Policy", "frame-ancestors 'self'"/);
  const previewIndex = PROXY.indexOf("isPreviewPath(pathname)");
  const noStoreIndex = PROXY.indexOf("isNoStorePath(pathname)");
  assert.equal(previewIndex > 0 && noStoreIndex > previewIndex, true);
});
