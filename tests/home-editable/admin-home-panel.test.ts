import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadComponent } from "./render-helper.mjs";

test("labels del editor: estados y cambios en español", () => {
  const labels = loadComponent("src/features/admin/components/admin-home-labels.ts");
  assert.equal(labels.VERSION_STATUS_LABELS.draft, "Borrador");
  assert.equal(labels.VERSION_STATUS_LABELS.published, "Publicado");
  assert.equal(labels.CHANGE_KIND_LABELS.save, "Guardado");
  assert.equal(labels.CHANGE_KIND_LABELS.publish, "Publicación");
  assert.equal(labels.CHANGE_KIND_LABELS.restore, "Restauración");
});

test("editor del home: 2 zonas, sin vista previa ni historial, con guard de cambios", () => {
  const source = readFileSync(
    "src/features/admin/components/admin-home-view.tsx",
    "utf8",
  );
  assert.equal(source.includes("/admin-preview/home"), false);
  assert.equal(source.includes("/admin/home/preview"), false);
  assert.equal(source.includes("AdminHomeHistory"), false);
  assert.equal(source.includes('Vista previa'), false);
  assert.equal(source.includes("Historial"), false);
  assert.match(source, /aria-label="Secciones del home"/);
  assert.match(source, /Sección a editar/);
  assert.match(source, /lg:grid-cols-\[13rem_minmax\(0,1fr\)\]/);
  assert.match(source, /useUnsavedChangesGuard/);
  assert.match(source, /AdminUnsavedChangesGuard/);
  // S1: un solo Publicar; sin borrador ni versión visible.
  assert.equal(source.includes("Guardar borrador"), false);
  assert.equal(source.includes("Publicado v"), false);
  assert.equal(source.includes("Borrador (revisión"), false);
  assert.equal(source.includes("versión actual del editor"), false);
  assert.equal(source.includes("Guardá el borrador antes de publicar"), false);
  assert.match(source, /Publicar/);
  assert.match(source, /saveHomeDraft/);
  assert.match(source, /publishHome/);
  // S1: si el guardado falló, editar el contenido limpia errores viejos y
  // Publicar puede reintentar. Sin esto el CTA queda trabado.
  assert.match(source, /const markEdited = \(\) => \{\s*setErrors\(\{\}\);/);
  assert.match(source, /markEdited\(\);\s*setContent/);
});

test("guard de cambios sin guardar: modal con Guardar / Descartar / Seguir editando", () => {
  const guardUi = readFileSync(
    "src/features/admin/components/admin-unsaved-changes-guard.tsx",
    "utf8",
  );
  assert.match(guardUi, /data-testid="admin-unsaved-changes-guard"/);
  assert.match(guardUi, /Cambios sin guardar/);
  assert.match(guardUi, /Guardar/);
  assert.match(guardUi, /Descartar/);
  assert.match(guardUi, /Seguir editando/);

  const hook = readFileSync(
    "src/features/admin/hooks/use-unsaved-changes-guard.ts",
    "utf8",
  );
  assert.match(hook, /beforeunload/);
  assert.match(hook, /requestLeave/);
  assert.match(hook, /dirty/);
});

test("componentes del editor: toggle switch accesible y sin glifos ↑/↓ como íconos", () => {
  const fields = readFileSync(
    "src/features/admin/components/admin-home-fields.tsx",
    "utf8",
  );
  assert.match(fields, /role="switch"/);
  assert.match(fields, /aria-checked=/);
  assert.equal(/[↑↓]/.test(fields), false);

  const footer = readFileSync(
    "src/features/admin/components/admin-home-footer-editor.tsx",
    "utf8",
  );
  assert.equal(/[↑↓]/.test(footer), false);
  assert.match(footer, /ReorderButtons/);

  const icons = readFileSync(
    "src/features/admin/components/admin-nav-icons.tsx",
    "utf8",
  );
  assert.match(icons, /AdminChevronUpIcon/);
  assert.match(icons, /AdminDesktopIcon/);
  assert.match(icons, /AdminMobileIcon/);
  assert.match(icons, /AdminUploadIcon/);
});
