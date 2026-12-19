import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateContrast } from "../../src/lib/theme/contrast.ts";
import { deriveActionText } from "../../src/lib/theme/derive-action-text.ts";
import { THEME_DEFAULTS } from "../../src/lib/theme/tokens.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const srcDir = join(root, "src");
const SOURCE_FILE_RE = /\.(?:tsx?|jsx?|mjs|cjs|css|svg)$/;

function listFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) listFiles(absolute, acc);
    else if (SOURCE_FILE_RE.test(entry.name)) acc.push(absolute);
  }
  return acc;
}

const rel = (absolute: string) => relative(root, absolute).replace(/\\/g, "/");
const read = (absolute: string) => readFileSync(absolute, "utf8").replace(/\r\n?/g, "\n");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

test("D3/AC-TEMA-7 y 26: no queda la utilidad text-action foreground en src/**", () => {
  const banned = /(?<![-\w])text-action(?![\w-])/;
  const hits: string[] = [];
  for (const file of listFiles(srcDir)) {
    read(file)
      .split("\n")
      .forEach((line, index) => {
        if (banned.test(line)) hits.push(`${rel(file)}:${index + 1}: ${line.trim()}`);
      });
  }
  assert.deepEqual(hits, [], `text-action foreground remanente:\n${hits.join("\n")}`);
});

test("D3/AC-TEMA-7: compuestos tintados corregidos usan pares validados", () => {
  const categoryNav = read(join(root, "src/features/shop-home/components/category-nav.tsx"));
  assert.equal(
    (categoryNav.match(/rounded-full bg-surface px-3 text-sm font-semibold text-action-text/g) ?? []).length,
    2,
  );
  assert.doesNotMatch(categoryNav, /bg-action\/20/);

  const variants = read(join(root, "src/features/admin/components/admin-product-variants.tsx"));
  assert.doesNotMatch(
    variants,
    /rounded-full border border-action bg-bg px-2 py-0\.5 text-xs font-medium text-action-text">Proveedor/,
  );
  assert.doesNotMatch(variants, /Ver en Proveedores/);
  assert.doesNotMatch(variants, /bg-action\/15/);

  const fxCard = read(join(root, "src/features/admin/components/admin-fx-card.tsx"));
  assert.match(fxCard, /fresh: "border border-action bg-bg text-action-text",/);
  assert.doesNotMatch(fxCard, /bg-action\/15/);

  for (const file of [
    "src/features/admin/components/admin-product-table.tsx",
    "src/features/admin/components/admin-customers-table.tsx",
  ]) {
    const source = read(join(root, file));
    assert.match(
      source,
      /status === "active" \? "border border-action bg-bg text-action-text" : "bg-bg text-muted"/,
      file,
    );
    assert.doesNotMatch(source, /bg-action\/15/, file);
  }

  const pagesView = read(join(root, "src/features/admin/components/admin-content-pages-view.tsx"));
  assert.match(
    pagesView,
    /if \(label === "Publicada"\) return "border border-action bg-bg text-action-text";/,
  );
  assert.doesNotMatch(pagesView, /bg-action\/15/);

  const sidebar = read(join(root, "src/features/admin/components/admin-sidebar.tsx"));
  assert.match(sidebar, /\? "bg-bg text-action-text"/);
});

test("D3/AC-TEMA-26: literales hex fuera de tokens/globals = 0 nuevos", () => {
  const hexRe = /#[0-9a-fA-F]{3,8}\b/g;
  const excluded = new Set(["src/lib/theme/tokens.ts", "src/app/globals.css"]);
  // Baseline existente: paleta aislada de correos (AC-TEMA-25) y fallback nativo de <input type="color">.
  const emailBrand = "src/lib/email/brand.ts";
  const editorFile = "src/features/admin/components/admin-theme-editor.tsx";
  const unexpected: string[] = [];

  for (const file of listFiles(srcDir)) {
    const path = rel(file);
    if (excluded.has(path)) continue;
    const found = [...stripComments(read(file)).matchAll(hexRe)].map((match) => match[0].toLowerCase());
    if (found.length === 0) continue;
    if (path === emailBrand) continue;
    if (path === editorFile && found.every((value) => value === "#000000")) continue;
    unexpected.push(`${path}: ${[...new Set(found)].join(", ")}`);
  }
  assert.deepEqual(unexpected, [], `literales hex nuevos fuera de tokens/globals:\n${unexpected.join("\n")}`);
});

test("D3/AC-TEMA-26: sin mutación de estilos globales desde JS", () => {
  const themeSurface = [
    ...listFiles(join(srcDir, "lib/theme")),
    join(srcDir, "app/layout.tsx"),
    join(srcDir, "app/(admin)/admin/layout.tsx"),
    join(srcDir, "features/admin/data/theme.ts"),
    join(srcDir, "features/admin/application/theme.ts"),
    join(srcDir, "features/admin/actions/theme.ts"),
    ...listFiles(join(srcDir, "features/admin/components")).filter((file) => /theme/i.test(file)),
  ];

  for (const file of listFiles(srcDir)) {
    const source = read(file);
    const tag = rel(file);
    assert.doesNotMatch(source, /documentElement\.style/, `${tag}: documentElement.style`);
    assert.doesNotMatch(source, /setProperty\(\s*["'`]--color/, `${tag}: setProperty(--color)`);
    // Los modales existentes bloquean el scroll con body.style.overflow; cualquier otro estilo inline se prohíbe.
    assert.doesNotMatch(source, /document\.body\.style(?!\.overflow)/, `${tag}: document.body.style`);
  }
  for (const file of themeSurface) {
    assert.doesNotMatch(read(file), /document\.body\.style/, `${rel(file)}: document.body.style`);
  }
});

test("D3/AC-TEMA-7: default sin cambios — action #2563EB, action-text #2782f1, 14/14 texto y 2/2 UI", () => {
  assert.equal(THEME_DEFAULTS.colors.action, "#2563EB");
  const actionText = deriveActionText(THEME_DEFAULTS.colors);
  assert.equal(actionText, "#2782f1");
  const evaluation = evaluateContrast(THEME_DEFAULTS.colors, actionText);
  assert.equal(evaluation.ok, true);
  assert.equal(evaluation.textPassed, 14);
  assert.equal(evaluation.textTotal, 14);
  assert.equal(evaluation.uiPassed, 2);
  assert.equal(evaluation.uiTotal, 2);
});
