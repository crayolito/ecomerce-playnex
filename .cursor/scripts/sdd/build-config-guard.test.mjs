// node --test .cursor/scripts/sdd/*.test.mjs
// Guard determinista de B-5: `cacheComponents: true` es incompatible con los
// `export const runtime|dynamic` que ya usan las rutas. No requiere build ni BD.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** `cacheComponents: true` en el fuente del config (sin parsear TS). */
export function configEnablesCacheComponents(source) {
  return /\bcacheComponents\s*:\s*true\b/.test(source);
}

/** Exportes de segmento por archivo: `export const runtime|dynamic = ...`. */
export function findRouteSegmentExports(file, source) {
  const hits = [];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*export\s+const\s+(runtime|dynamic)\s*=/.exec(lines[i]);
    if (m) hits.push({ file, line: i + 1, kind: m[1] });
  }
  return hits;
}

/** Conflicto = flag encendido + al menos un export de segmento. */
export function checkBuildConfig({ configSource, segments }) {
  if (!configEnablesCacheComponents(configSource)) return { ok: true, conflicts: [] };
  return { ok: segments.length === 0, conflicts: segments };
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(?:ts|tsx|js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function realRepoEvidence() {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: here,
    encoding: "utf8",
  }).trim();
  const configFile = ["next.config.ts", "next.config.js", "next.config.mjs"]
    .map((name) => join(root, name))
    .find((path) => existsSync(path));
  assert.ok(configFile, "no se encontró next.config.{ts,js,mjs}");
  const appDir = join(root, "src", "app");
  assert.ok(statSync(appDir).isDirectory(), "no existe src/app");
  const segments = walk(appDir).flatMap((file) =>
    findRouteSegmentExports(file.slice(root.length + 1), readFileSync(file, "utf8")),
  );
  return { configSource: readFileSync(configFile, "utf8"), segments };
}

// Solo aplica a proyectos Next con src/app: en otro proyecto el kit no debe dar rojo por esto.
const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: here, encoding: "utf8" }).trim();
const esNext = ["next.config.ts", "next.config.js", "next.config.mjs"].some((n) => existsSync(join(repoRoot, n)))
  && existsSync(join(repoRoot, "src", "app"));

test("el repo real no mezcla cacheComponents con runtime/dynamic", { skip: esNext ? false : "no es proyecto Next con src/app" }, (t) => {
  const { configSource, segments } = realRepoEvidence();
  if (segments.length === 0) return t.skip("sin export const runtime|dynamic en src/app: nada que cruzar");
  assert.deepEqual(checkBuildConfig({ configSource, segments }), { ok: true, conflicts: [] });
});

test("fixture: flag ON + export de segmento => falla y lista archivo:línea", () => {
  const segments = [{ file: "src/app/page.tsx", line: 12, kind: "dynamic" }];
  const result = checkBuildConfig({ configSource: "cacheComponents: true", segments });
  assert.equal(result.ok, false);
  assert.deepEqual(result.conflicts, segments);
});

test("fixture: flag OFF + export de segmento => pasa", () => {
  const segments = [{ file: "src/app/page.tsx", line: 12, kind: "dynamic" }];
  const result = checkBuildConfig({ configSource: 'output: "standalone"', segments });
  assert.equal(result.ok, true);
});

test("fixture: flag ON sin exports => pasa", () => {
  const result = checkBuildConfig({ configSource: "cacheComponents: true", segments: [] });
  assert.equal(result.ok, true);
});

test("detecta el export en multilinea y reporta la línea correcta", () => {
  const source = ['import x from "y";', "", "export const runtime =", '  "nodejs";'].join("\n");
  assert.deepEqual(findRouteSegmentExports("a.ts", source), [
    { file: "a.ts", line: 3, kind: "runtime" },
  ]);
});

// `resolve` mantiene visible el root del repo en este archivo cuando corre desde otra cwd.
void resolve(here, ".");
