import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const PAGE = readFileSync("src/app/(admin)/admin/paginas/[id]/page.tsx", "utf8");
const EDITOR = readFileSync("src/features/admin/components/admin-content-page-editor.tsx", "utf8");
const HISTORY = readFileSync("src/features/admin/components/admin-content-page-history.tsx", "utf8");
const PREVIEW = readFileSync("src/features/admin/components/admin-content-page-preview.tsx", "utf8");

test("U-18 página RSC: dynamic, authz, lecturas reales y notFound", () => {
  assert.match(PAGE, /export const dynamic = "force-dynamic"/);
  assert.match(PAGE, /getSession/);
  assert.match(PAGE, /redirect\("\/login"\)/);
  assert.match(PAGE, /session\.role !== "admin"/);
  assert.match(PAGE, /readContentPageAction\(\{ id \}\)/);
  assert.match(PAGE, /readContentPageHistoryAction\(\{ id, page: 1 \}\)/);
  assert.match(PAGE, /pageResult\.error\.code === "PAGE_NOT_FOUND"\) notFound\(\)/);
  assert.match(PAGE, /defaultTitleForCode\(error\.code\)/);
  assert.match(PAGE, /<AdminContentPageEditor/);
});

test("U-18 editor: acciones con expectedVersion, 409 con Recargar, 422 inline y sin data layer", () => {
  assert.match(EDITOR, /^"use client";/);
  for (const action of [
    "saveContentPageDraftAction",
    "publishContentPageAction",
    "unpublishContentPageAction",
    "restoreContentPageVersionAction",
    "readContentPageAction",
    "readContentPageHistoryAction",
  ]) {
    assert.equal(EDITOR.includes(action), true, action);
  }
  assert.equal((EDITOR.match(/expectedVersion:/g) ?? []).length >= 4, true);
  assert.match(EDITOR, /expectedVersion: page\.version/);
  assert.match(EDITOR, /expectedVersion: current\.version/);
  assert.match(EDITOR, /La página cambió en otra sesión/);
  assert.match(EDITOR, /Recargar/);
  assert.match(EDITOR, /Sin cambios para publicar/);
  assert.match(EDITOR, /maxBytes=\{PAGE_HTML_MAX_BYTES\}/);
  assert.match(EDITOR, /restoredFromVersion: meta/);
  assert.match(EDITOR, /setRestoredFromVersion\(null\)/);
  assert.match(EDITOR, /setRestoredFromVersion\(result\.data\.restoredFromVersion\)/);
  assert.match(EDITOR, /error\?\.fields/);
  assert.match(EDITOR, /formatErrorLine\(error\)/);
  assert.match(EDITOR, /correlationId/);
  assert.match(EDITOR, /applyError\(result\.error\)/);
  assert.match(EDITOR, /Guardar borrador/);
  assert.match(EDITOR, /Vista previa/);
  assert.match(EDITOR, /Publicar/);
  assert.match(EDITOR, /Despublicar/);
  assert.match(EDITOR, /Historial/);
  assert.match(EDITOR, /AlertModal/);
  assert.doesNotMatch(EDITOR, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(EDITOR, /server-only/);
  assert.doesNotMatch(EDITOR, /from "\.\.\/data\//);
  assert.doesNotMatch(HISTORY, /from "\.\.\/data\//);
  assert.doesNotMatch(HISTORY, /dangerouslySetInnerHTML/);
});

test("U-18 preview iframe aislado y Ver snapshot sin guardar borrador", () => {
  assert.match(PREVIEW, /sandbox=""/);
  assert.match(PREVIEW, /title="Vista previa"/);
  assert.match(PREVIEW, /referrerPolicy="no-referrer"/);
  assert.match(PREVIEW, /className="h-\[70vh\] w-full /);
  assert.doesNotMatch(PREVIEW, /srcDoc/);
  assert.doesNotMatch(PREVIEW, /allow-[a-z]/);
  assert.doesNotMatch(PREVIEW, /dangerouslySetInnerHTML/);
  const viewFn = EDITOR.match(/const viewSnapshot = \(version: number\) => \{[\s\S]*?\n  \};/);
  assert.ok(viewFn);
  assert.match(viewFn[0], /`\/admin-preview\/\$\{page\.id\}\?version=\$\{version\}`/);
  assert.doesNotMatch(viewFn[0], /saveContentPageDraftAction/);
});

test("U-18 historial: lista sin HTML, Ver y Restaurar con confirmación en el padre", () => {
  assert.match(HISTORY, /^"use client";/);
  assert.match(HISTORY, /Historial/);
  assert.match(HISTORY, />\s*Ver\s*<\/button>/);
  assert.match(HISTORY, />\s*Restaurar\s*<\/button>/);
  assert.match(HISTORY, /onRequestRestore\(item\.version\)/);
  assert.match(HISTORY, /onView\(item\.version\)/);
  assert.match(HISTORY, /restoredFromVersion/);
  assert.match(HISTORY, /item\.bytes/);
  assert.doesNotMatch(HISTORY, /item\.html|dangerouslySetInnerHTML/);
  assert.match(EDITOR, /title="Restaurar versión"/);
  assert.match(EDITOR, /title="Despublicar página"/);
  assert.match(EDITOR, /restoreContentPageVersionAction/);
});
