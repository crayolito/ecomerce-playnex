import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { slugifyTitle } from "../../src/features/admin/lib/content-page-slug.ts";

const PAGE = readFileSync("src/app/(admin)/admin/paginas/page.tsx", "utf8");
const VIEW = readFileSync("src/features/admin/components/admin-content-pages-view.tsx", "utf8");
const SIDEBAR = readFileSync("src/features/admin/components/admin-sidebar.tsx", "utf8");
const ICONS = readFileSync("src/features/admin/components/admin-nav-icons.tsx", "utf8");

test("U-16 slugifyTitle translitera, recorta y limita a 80", () => {
  assert.equal(slugifyTitle("Términos y Condiciones"), "terminos-y-condiciones");
  assert.equal(slugifyTitle("  ¡Hola, Mundo!  "), "hola-mundo");
  assert.equal(slugifyTitle("Año / Niño --- 2026"), "ano-nino-2026");
  assert.equal(slugifyTitle("---"), "");
  assert.equal(slugifyTitle("á".repeat(100)).length, 80);
  assert.equal(slugifyTitle("a".repeat(79) + " b"), "a".repeat(79));
  assert.equal(slugifyTitle("abc", 3), "abc");
});

test("U-16 page RSC: force-dynamic, authz de rol y action con error correlacionado", () => {
  assert.match(PAGE, /export const dynamic = "force-dynamic"/);
  assert.match(PAGE, /getSession/);
  assert.match(PAGE, /if \(!session\) redirect\("\/login"\)/);
  assert.match(PAGE, /session\.role !== "admin"/);
  assert.match(PAGE, /listContentPagesAction\(\{ page \}\)/);
  assert.match(PAGE, /defaultTitleForCode\(result\.error\.code\)/);
  assert.match(PAGE, /result\.error\.correlationId/);
  assert.match(PAGE, /<AdminContentPagesView initial=\{result\.data\} \/>/);
  assert.doesNotMatch(PAGE, /dangerouslySetInnerHTML/);
});

test("U-16 vista cliente: alta, slug sugerido, acciones y sin capa servidor", () => {
  assert.match(VIEW, /^"use client";/);
  assert.match(VIEW, /createContentPageAction/);
  assert.doesNotMatch(VIEW, /server-only/);
  assert.doesNotMatch(VIEW, /features\/admin\/data\/content-pages["']/);
  assert.doesNotMatch(VIEW, /dangerouslySetInnerHTML/);
  for (const text of ["Nueva página", "Generar desde el título", "Crear borrador", "Editar", "Ver", "Anterior", "Siguiente"]) {
    assert.equal(VIEW.includes(text), true, text);
  }
  assert.match(VIEW, /router\.push\(`\/admin\/paginas\/\$\{result\.data\.id\}`\)/);
  assert.match(VIEW, /slugifyTitle\(title\)/);
  assert.match(VIEW, /type="button"/);
  assert.match(VIEW, /aria-expanded=\{showForm\}/);
  assert.match(VIEW, /aria-label=\{`Editar \$\{item\.title\}`\}/);
  assert.match(VIEW, /aria-label=\{`Ver \$\{item\.title\}`\}/);
  assert.match(VIEW, /<th[^>]*>Estado<\/th>/);
  assert.match(VIEW, /statusLabel/);
  assert.match(VIEW, /result\.error\.fields/);
});

test("U-16 sidebar y AdminPagesIcon: nav Páginas con SVG sin emoji", () => {
  assert.match(SIDEBAR, /id: "paginas"/);
  assert.match(SIDEBAR, /label: "Páginas"/);
  assert.match(SIDEBAR, /href: "\/admin\/paginas"/);
  assert.match(SIDEBAR, /<AdminPagesIcon/);
  assert.match(SIDEBAR, /AdminPagesIcon,/);
  const icon = ICONS.match(/export function AdminPagesIcon[\s\S]*?\n}/);
  assert.ok(icon);
  assert.match(icon[0], /<svg \{\.\.\.base\(className\)\}>/);
  assert.match(icon[0], /<path /);
  assert.doesNotMatch(icon[0], /\p{Extended_Pictographic}/u);
});
