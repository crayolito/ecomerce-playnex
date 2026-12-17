import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { HomeEditorVersion } from "../../src/features/admin/data/home-read";
import { loadComponent, renderToHtml, React } from "./render-helper.mjs";

const { AdminHomeHistory } = loadComponent(
  "src/features/admin/components/admin-home-history.tsx",
);

function version(overrides: Partial<HomeEditorVersion> = {}): HomeEditorVersion {
  return {
    id: "version-1",
    version: 1,
    status: "published",
    revision: 1,
    changeKind: "publish",
    restoredFromVersion: null,
    createdBy: { id: "u1", email: "admin@playnex.test", name: "Admin" },
    createdAt: "2026-12-16T12:00:00.000Z",
    publishedAt: "2026-12-16T12:00:00.000Z",
    contentHash: "hash",
    sections: ["hero"],
    ...overrides,
  };
}

test("historial admin home: sin Ver vN, enums en español, empty state y cards responsive", () => {
  const empty = renderToHtml(
    React.createElement(AdminHomeHistory, {
      versions: [],
      pending: false,
      onRestore: () => {},
    }),
  );
  assert.equal(empty.includes("<table"), false);
  assert.match(empty, /Todavía no hay versiones guardadas/);

  const html = renderToHtml(
    React.createElement(AdminHomeHistory, {
      versions: [
        version({ id: "v2", version: 2, status: "draft", changeKind: "save", revision: 4 }),
        version({ id: "v1", version: 1, status: "published", changeKind: "publish" }),
      ],
      pending: false,
      onRestore: () => {},
    }),
  );
  assert.equal(/Ver v\d/.test(html), false);
  assert.equal(html.includes("min-w-[720px]"), false);
  assert.equal(html.includes("<table"), false);
  assert.match(html, /Borrador/);
  assert.match(html, /Publicado/);
  assert.match(html, /Guardado/);
  assert.match(html, /Publicación/);
  assert.match(html, /revisión 4/);
  assert.match(html, /Restaurar v2/);
  const source = readFileSync(
    "src/features/admin/components/admin-home-history.tsx",
    "utf8",
  );
  assert.match(source, /AlertModal/);
  assert.match(source, /Confirmar restaurar v\$\{/);
});

test("labels del editor: estados y cambios en español", () => {
  const labels = loadComponent("src/features/admin/components/admin-home-labels.ts");
  assert.equal(labels.VERSION_STATUS_LABELS.draft, "Borrador");
  assert.equal(labels.VERSION_STATUS_LABELS.published, "Publicado");
  assert.equal(labels.CHANGE_KIND_LABELS.save, "Guardado");
  assert.equal(labels.CHANGE_KIND_LABELS.publish, "Publicación");
  assert.equal(labels.CHANGE_KIND_LABELS.restore, "Restauración");
});

test("editor del home: 3 zonas, preview embebida, selector móvil y sin acciones de edición en historial", () => {
  const source = readFileSync(
    "src/features/admin/components/admin-home-view.tsx",
    "utf8",
  );
  assert.match(source, /\/admin-preview\/home/);
  assert.match(source, /title="Vista previa del home"/);
  assert.match(source, /aria-label="Secciones del home"/);
  assert.match(source, /Sección a editar/);
  assert.match(source, /xl:grid-cols-\[/);
  assert.match(source, /Escritorio/);
  assert.match(source, /Móvil/);
  assert.match(source, /view === "editor" \?/);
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
