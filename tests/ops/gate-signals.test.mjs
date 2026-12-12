/**
 * U16 — señal de gate para `app/api/internal` (AC-OPS33).
 * El glob nuevo tiene que existir, ser lo bastante específico (≥2 segmentos
 * literales) y matchear las rutas reales con la MISMA semántica del gate
 * (`.cursor/scripts/sdd/sdd-gate.mjs` → `globToRegex`).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const cfg = JSON.parse(
  readFileSync(join(root, ".cursor/sdd.paths.json"), "utf8"),
);

const NEW_GLOB = "**/app/api/internal/**";

// Copia de la semántica del gate (no se importa: el gate no la exporta).
function globToRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else {
          re += ".*";
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += c.replace(/[.+^${}()|[\]\\/]/g, "\\$&");
    }
  }
  return new RegExp(`^${re}$`);
}

const literalSegments = (glob) =>
  glob.split("/").filter((seg) => seg.length > 0 && !/[?*[\]{]/.test(seg));

test("AC-OPS33: el glob de app/api/internal está en specRequired.paths", () => {
  assert.ok(cfg.specRequired.paths.includes(NEW_GLOB));
  assert.ok(!cfg.ignore.some((glob) => globToRegex(glob).test("src/app/api/internal/jobs/purge-tick/route.ts")));
});

test("AC-OPS33: el glob tiene ≥2 segmentos literales (no es demasiado ancho)", () => {
  const segments = literalSegments(NEW_GLOB);
  assert.ok(segments.length >= 2, NEW_GLOB);
  assert.deepEqual(segments, ["app", "api", "internal"]);
});

test("AC-OPS33: matchea las 6 rutas internas y no una ruta pública", () => {
  const re = globToRegex(NEW_GLOB);
  for (const file of [
    "src/app/api/internal/jobs/email-tick/route.ts",
    "src/app/api/internal/jobs/fraud-tick/route.ts",
    "src/app/api/internal/jobs/fulfillment-tick/route.ts",
    "src/app/api/internal/jobs/purge-tick/route.ts",
    "src/app/api/internal/jobs/provider-sync/route.ts",
    "src/app/api/internal/jobs/provider-tick/route.ts",
  ]) {
    assert.ok(re.test(file), file);
  }
  assert.ok(!re.test("src/app/api/public/health/route.ts"));
});

test("AC-OPS33: ningún glob con `api` queda con menos de 2 segmentos literales", () => {
  for (const glob of cfg.specRequired.paths) {
    if (!glob.includes("api")) continue;
    assert.ok(literalSegments(glob).length >= 2, `glob demasiado ancho: ${glob}`);
  }
});
