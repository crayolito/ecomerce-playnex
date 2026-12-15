import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { referenceOf } from "../../src/lib/errors/error-reference.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const FALLBACK = read("src/components/error-fallback.tsx");
const PROVIDER_BOUNDARY = read("src/app/(admin)/admin/proveedores/[provider]/error.tsx");
const BOUNDARIES = [
  "src/app/error.tsx",
  "src/app/global-error.tsx",
  "src/app/(shop)/error.tsx",
  "src/app/(admin)/error.tsx",
  "src/app/(auth)/error.tsx",
  "src/app/(cuenta)/error.tsx",
] as const;

test("AC-OBS-14: boundaries existen, son Client Components y usan fallback compartido", () => {
  for (const path of BOUNDARIES) {
    const source = read(path);
    assert.match(source, /^"use client";/m, `${path} debe ser Client Component`);
    assert.match(source, /ErrorFallback/, `${path} debe usar ErrorFallback`);
    assert.match(source, /error,\s*retry/, `${path} debe recibir { error, retry }`);
    assert.match(source, /retry=\{retry\}/, `${path} debe delegar retry`);
    assert.doesNotMatch(source, /error\.message/, `${path} no renderiza error.message`);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, `${path} no inyecta HTML`);
    assert.doesNotMatch(source, /\.stack\b/, `${path} no expone stack`);
  }
});

test("AC-OBS-14: global-error provee html/body propios sin providers del layout raíz", () => {
  const source = read("src/app/global-error.tsx");
  assert.match(source, /<html\b/);
  assert.match(source, /<body\b/);
  assert.match(source, /<ErrorFallback/);
  assert.doesNotMatch(source, /ToastProviderShell|getActiveThemeSafe|ThemeProvider/);
});

test("AC-OBS-14: ErrorFallback muestra copy genérico y botón Reintentar con retry()", () => {
  assert.match(FALLBACK, /role="alert"/);
  assert.match(FALLBACK, /onClick=\{\(\) => retry\(\)\}/);
  assert.match(FALLBACK, />\s*Reintentar\s*</);
  assert.match(FALLBACK, /referenceOf\(error\)/);
  assert.doesNotMatch(FALLBACK, /error\.message|dangerouslySetInnerHTML|\.stack\b/);
  assert.doesNotMatch(FALLBACK, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
});

test("AC-OBS-14: referenceOf solo devuelve digest string no vacío, nunca el mensaje", () => {
  assert.equal(referenceOf({ digest: "abc123" }), "abc123");
  assert.equal(referenceOf({ digest: "  abc123  " }), "abc123");
  assert.equal(referenceOf({ digest: "" }), null);
  assert.equal(referenceOf({ digest: "   " }), null);
  assert.equal(referenceOf({ message: "secreto interno" }), null);
  assert.equal(referenceOf({ digest: 123 }), null);
  assert.equal(referenceOf(new Error("secreto interno")), null);
  assert.equal(referenceOf(null), null);
  assert.equal(referenceOf("texto"), null);
});

test("AC-OBS-15: boundaries por segmento y provider existente conservan su cobertura", () => {
  for (const path of [
    "src/app/(shop)/error.tsx",
    "src/app/(admin)/error.tsx",
    "src/app/(auth)/error.tsx",
    "src/app/(cuenta)/error.tsx",
  ] as const) {
    const source = read(path);
    assert.match(source, /export default function \w+Error\b/, `${path} export default`);
  }
  assert.match(PROVIDER_BOUNDARY, /data-testid="provider-detail-error"/);
  assert.match(PROVIDER_BOUNDARY, /role="alert"/);
  assert.match(PROVIDER_BOUNDARY, /^"use client";/m);
});

test("AC-OBS-15: estilos de fallback usan tokens del sistema y accesibilidad", () => {
  assert.match(FALLBACK, /\bbg-bg\b/);
  assert.match(FALLBACK, /\btext-text\b/);
  assert.match(FALLBACK, /\bborder-surface\b/);
  assert.match(FALLBACK, /\btext-danger\b/);
  assert.match(FALLBACK, /\btabular-nums\b|select-all/);
  assert.match(FALLBACK, /type="button"/);
});
