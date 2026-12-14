import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../../src/components/admin/image-field", import.meta.url));
const files = readdirSync(dir).filter((name) => /\.(ts|tsx)$/.test(name));
const sources = new Map(
  files.map((name) => [name, readFileSync(new URL(`../../src/components/admin/image-field/${name}`, import.meta.url), "utf8")]),
);
const tsxSources = [...sources.entries()].filter(([name]) => name.endsWith(".tsx"));
const all = [...sources.values()].join("\n");
const allTsx = tsxSources.map(([, content]) => content).join("\n");
const component = sources.get("image-field.tsx") ?? "";
const controls = sources.get("image-field-controls.tsx") ?? "";
const hook = sources.get("use-image-field-state.ts") ?? "";
const barrel = sources.get("index.ts") ?? "";
const styles = sources.get("image-field-styles.ts") ?? "";
const validator = sources.get("validate-image.ts") ?? "";
const uploader = sources.get("upload-to-cloudinary.ts") ?? "";

test("AC-IF-01: barrel exporta API completa y el módulo no importa features/app", () => {
  const required = [
    "ImageField",
    "ImageFieldMode",
    "ImageFieldValue",
    "ImageFieldConstraints",
    "ImageFieldProps",
    "validateExternalImageUrl",
    "validateImageFileMetadata",
    "validateUploadedImage",
    "validateUploadSignature",
    "isValueAllowedForMode",
    "uploadToCloudinary",
    "validateAlt",
    "validateDimensions",
    "validateImageReference",
  ];
  for (const symbol of required) {
    assert.match(barrel, new RegExp(`\\b${symbol}\\b`), symbol);
  }
  assert.doesNotMatch(all, /from\s+["']@\/(?:features|app)\//);
  assert.doesNotMatch(all, /from\s+["'](?:\.\.\/)+features\//);
  assert.doesNotMatch(all, /from\s+["']next\//);
});

test("AC-IF-02: acciones presentes, todo botón type=button y disabled propaga", () => {
  for (const copy of ["Subir archivo", "Pegar URL", "Elegir imagen", "Reemplazar", "Quitar", "Cancelar"]) {
    assert.ok(allTsx.includes(copy), copy);
  }
  const buttons = allTsx.match(/<button\b[^>]*>/g) ?? [];
  assert.ok(buttons.length >= 6);
  for (const tag of buttons) {
    assert.match(tag, /type="button"/, tag);
  }
  assert.match(component, /<fieldset[\s\S]*?disabled=\{disabled\}/);
  const disabledControls = allTsx.match(/<(?:button|input|fieldset)\b[^>]*disabled=\{disabled/g) ?? [];
  assert.ok(disabledControls.length >= 7, `disabled controls: ${disabledControls.length}`);
  assert.match(controls, /peer-focus-visible:outline/);
});

test("AC-IF-05: cleanup de object URLs y abort al desmontar/quitar", () => {
  assert.match(hook, /URL\.createObjectURL\(file\)/);
  assert.match(hook, /URL\.revokeObjectURL\(/);
  assert.match(hook, /new AbortController\(\)/);
  assert.match(hook, /abortRef\.current\?\.abort\(\)/);
  assert.match(hook, /useEffect\(\s*\(\) => \(\) => \{[\s\S]*?abortRef\.current\?\.abort\(\)/);
  assert.match(hook, /onChange\(\{ value: null, alt: "" \}\)/);
});

test("AC-IF-07: preview img nativo seguro, sin next/image ni descarga server-side", () => {
  assert.match(controls, /<img\b/);
  assert.match(controls, /referrerPolicy="no-referrer"/);
  assert.match(controls, /decoding="async"/);
  assert.doesNotMatch(allTsx, /next\/image|<Image\b/);
  assert.doesNotMatch(all, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(all, /\bfetch\s*\(/);
  assert.doesNotMatch(hook, /XMLHttpRequest/);
  assert.match(uploader, /https:\/\/api\.cloudinary\.com\/v1_1\//);
  assert.doesNotMatch(uploader, /value\.url/);
  assert.match(hook, /isValueAllowedForMode\(value, mode\)/);
});

test("AC-IF-08: alt etiquetado, maxLength 160, controlado y limpiado al quitar", () => {
  assert.match(controls, /htmlFor=\{id\}/);
  assert.match(controls, /id=\{id\}/);
  assert.match(controls, /maxLength=\{160\}/);
  assert.match(controls, /aria-invalid=\{invalid \|\| undefined\}/);
  assert.match(controls, /aria-describedby=\{describedBy\}/);
  assert.match(hook, /validateAlt\(alt, \{ hasImage: hasValue, requireAlt \}\)/);
  assert.match(hook, /onChange\(\{ value: allowedValue, alt: next \}\)/);
  assert.match(component, /onAltChange=\{state\.onAltChange\}/);
});

test("AC-IF-09: semántica, labels, aria, progreso, foco y mobile-first", () => {
  assert.match(component, /<fieldset\b/);
  assert.match(component, /<legend\b/);
  assert.match(component, /aria-describedby=\{fieldsetDescribedBy\}/);
  assert.match(component, /describedBy=\{altDescribedBy\}/);
  assert.match(controls, /aria-describedby=\{describedBy\}/);
  assert.match(component, /role="status"\s+aria-live="polite"/);
  assert.match(component, /role="alert"/);
  assert.match(controls, /role="group"\s+aria-label="Origen de la imagen"/);
  assert.match(controls, /aria-pressed=\{source === "upload"\}/);
  assert.match(controls, /aria-pressed=\{source === "url"\}/);
  assert.match(controls, /role="progressbar"/);
  assert.match(controls, /aria-valuemin=\{0\}/);
  assert.match(controls, /aria-valuemax=\{100\}/);
  assert.match(controls, /aria-valuenow=\{progress \?\? undefined\}/);
  assert.match(controls, /<label\s+htmlFor=\{inputId\}/);
  assert.match(controls, /<label\s+htmlFor=\{id\}/);
  assert.match(styles, /min-h-11/);
  assert.match(styles, /focus-visible:outline/);
  assert.match(component, /className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4"/);
  assert.match(controls, /className="flex flex-col gap-2 sm:flex-row"/);
  assert.doesNotMatch(allTsx, /outline-none/);
});

test("AC-IF-10: sólo tokens, sin literales de color, motion acotado y style único", () => {
  for (const [name, source] of sources) {
    assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/, name);
    assert.doesNotMatch(source, /\b(?:rgba?|hsla?)\(/i, name);
    assert.doesNotMatch(source, /transition-all|transition:\s*all/, name);
    assert.doesNotMatch(source, /lucide|react-icons|heroicons|@tabler\/|iconify/i, name);
    assert.doesNotMatch(source, /\p{Extended_Pictographic}/u, name);
  }
  const styleUses = allTsx.match(/style=\{\{/g) ?? [];
  assert.equal(styleUses.length, 1);
  assert.match(controls, /style=\{\{ width: `\$\{progress \?\? 0\}%` \}\}/);
  assert.equal((component.match(/style=\{\{/g) ?? []).length, 0);
  assert.match(all, /duration-150 ease-out/);
  assert.match(all, /motion-reduce:/);
  for (const token of [
    "bg-bg",
    "bg-surface",
    "text-text",
    "text-muted",
    "bg-action",
    "border-surface",
    "border-action",
    "border-danger",
    "text-danger",
    "bg-danger/10",
    "bg-action/15",
    "outline-action",
    "rounded-lg",
    "rounded-xl",
    "elevate-interactive",
  ]) {
    assert.ok(all.includes(token), token);
  }
});

test("AC-IF-12: cloudinary-only oculta URL y no usa URL externa como src", () => {
  assert.match(hook, /const cloudinaryOnly = mode === "cloudinary-only"/);
  assert.match(hook, /const showUrl = !cloudinaryOnly && source === "url"/);
  assert.match(hook, /const allowedValue = hasValue && isValueAllowedForMode\(value, mode\) \? value : null/);
  assert.match(hook, /\{ code: "IMAGE_URL_NOT_ALLOWED" \}/);
  assert.match(component, /\{state\.cloudinaryOnly \? \(/);
  assert.match(component, /Solo se permite subir a Cloudinary\./);
  assert.match(component, /\{state\.showUrl \? \([\s\S]*?<UrlControls[\s\S]*?\) : \([\s\S]*?<UploadTrigger/);
  assert.match(component, /src=\{state\.displaySrc\}/);
  assert.doesNotMatch(component, /src=\{[^}]*\.url/);
});

test("AC-IF-11: validate-image isomorfo sin directivas/APIs DOM/Node", () => {
  assert.ok(validator.length > 0);
  assert.doesNotMatch(validator, /"use client"|'use client'/);
  assert.doesNotMatch(validator, /\b(?:window|document|XMLHttpRequest|fetch)\b/);
  assert.doesNotMatch(validator, /from\s+["']node:/);
});

test("AC-IF-16: sin logs, sin HTML crudo, errores por código y sin detail", () => {
  for (const [name, source] of sources) {
    assert.doesNotMatch(source, /\bconsole\./, name);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML|innerHTML|document\.write/, name);
    assert.doesNotMatch(source, /\.detail\b|error\.detail|displayedError\.detail/, name);
    assert.doesNotMatch(source, /eval\(|new Function\(/, name);
  }
  assert.match(component, /imageFieldErrorMessage\(displayedError\.code\)/);
  assert.match(component, /displayedError\.correlationId/);
  assert.match(component, /Código: \{displayedError\.code\}/);
});
