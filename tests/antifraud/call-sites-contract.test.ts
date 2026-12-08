/**
 * Contrato de call-sites capa B (unidad C3 del cierre APPLY-B) — test de
 * ARQUITECTURA: pasa sin rutas (hoy Acceso no tiene backend) y falla cuando
 * aparezca una ruta de registro/login/checkout que no llame a los hooks.
 *
 * Detección deliberadamente estática y estable (sin AST, sin importar src/):
 *  - Recorre `src/app/**\/route.ts`.
 *  - Excluye superficies que NO son de acceso/compra: /internal/, /cron/,
 *    /webhooks/ (jobs y callbacks con contrato propio).
 *  - Un path con `register|signup|login|checkout` debe invocar el hook B
 *    correspondiente: assertRegistrationAllowed / assertLoginAllowed /
 *    assertCheckoutAllowed (specs/antifraude/spec.md §10–§13, tasks #26).
 *
 * Limitación declarada (no se inventa detección frágil): si la ruta de
 * checkout futuro no incluye "checkout" en su path, este test no la captura;
 * el cableado real es el diferido #3 (dueño Cuenta 0010 / Acceso backend).
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";

const ROOT = resolveRepoRoot();
const APP_DIR = join(ROOT, "src", "app");
const EXCLUDED_SEGMENTS = new Set(["internal", "cron", "webhooks"]);

function resolveRepoRoot(): string {
  let dir = import.meta.dirname;
  while (dir && !existsSync(join(dir, "package.json"))) {
    const parent = dir.split(sep).slice(0, -1).join(sep);
    if (parent === dir) break;
    dir = parent;
  }
  assert.ok(dir && existsSync(join(dir, "src", "app")), "no se halló la raíz del repo");
  return dir;
}

/** Todas las rutas route.ts bajo src/app, en formato POSIX relativo al repo. */
function listRouteFiles(dir: string = APP_DIR, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      listRouteFiles(full, acc);
    } else if (entry.name === "route.ts" || entry.name === "route.tsx") {
      acc.push(relative(ROOT, full).split(sep).join("/"));
    }
  }
  return acc;
}

/** True si el path de la ruta pertenece a una superficie con hook B obligatorio. */
function surfaceOf(routePath: string): string | null {
  const lower = routePath.toLowerCase();
  const segments = lower.split("/");
  if (segments.some((s) => EXCLUDED_SEGMENTS.has(s))) return null;
  if (lower.includes("register") || lower.includes("signup")) {
    return "assertRegistrationAllowed";
  }
  if (lower.includes("login")) return "assertLoginAllowed";
  if (lower.includes("checkout")) return "assertCheckoutAllowed";
  return null;
}

test("C3 toda ruta de registro/login/checkout bajo src/app llama su hook de borde B", () => {
  assert.ok(existsSync(APP_DIR), "src/app debe existir");
  const violations: string[] = [];
  for (const route of listRouteFiles()) {
    const hook = surfaceOf(route);
    if (!hook) continue;
    const source = readFileSync(join(ROOT, route), "utf8");
    const importsHook = source.includes(hook);
    const callsHook = new RegExp(`\\b${hook}\\s*\\(`).test(source);
    if (!importsHook || !callsHook) {
      violations.push(
        `${route}: exige ${hook} (import${importsHook ? "✔" : "✖"} / llamada${callsHook ? "✔" : "✖"})`,
      );
    }
  }
  assert.deepEqual(
    violations,
    [],
    `Rutas con borde B sin hook obligatorio:\n  ${violations.join("\n  ")}`,
  );
});

test("C3 hoy no existen rutas de registro/login/checkout (pasa en vacío con evidencia)", () => {
  const all = listRouteFiles();
  const surfaces = all.filter((r) => surfaceOf(r) !== null);
  // Evidencia del estado actual: solo jobs/webhooks/cron, cero superficies de acceso.
  assert.deepEqual(
    surfaces,
    [],
    `Si estas rutas son reales de acceso/compra, deben cablear su hook: ${surfaces.join(", ")}`,
  );
  assert.ok(all.length > 0, "deben existir route handlers para que el escaneo tenga sentido");
});
