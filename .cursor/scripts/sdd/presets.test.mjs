// Presets del kit: JSON válido, regex compilables y configs de capas cargables.
// Un preset roto no falla en el kit: falla en el proyecto que lo copia, el día que alguien lo necesita.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const KIT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const pathsFiles = ["sdd.paths.json", ...readdirSync(join(KIT, "templates")).filter((f) => /^sdd\.paths\..+\.json$/.test(f)).map((f) => `templates/${f}`)];
const cruiserFiles = ["dependency-cruiser.cjs", ...readdirSync(join(KIT, "templates")).filter((f) => /^dependency-cruiser\..+\.cjs$/.test(f)).map((f) => `templates/${f}`)];

for (const f of pathsFiles) {
  test(`preset de señales válido: ${f}`, () => {
    const cfg = JSON.parse(readFileSync(join(KIT, f), "utf8"));
    assert.ok(Array.isArray(cfg.specRequired?.paths) && cfg.specRequired.paths.length > 0, "specRequired.paths vacío");
    for (const p of cfg.specRequired.diffPatterns ?? []) {
      assert.ok(p.reason, `diffPattern sin reason: ${p.regex}`);
      assert.doesNotThrow(() => new RegExp(p.regex), `regex inválida: ${p.regex}`);
    }
  });
}

for (const f of cruiserFiles) {
  test(`config de capas cargable: ${f}`, () => {
    const cfg = require(join(KIT, f));
    assert.ok(cfg.forbidden?.length > 0, "sin reglas forbidden");
    for (const r of cfg.forbidden) {
      assert.ok(r.name, "regla sin name");
      for (const side of ["from", "to"]) {
        const p = r[side]?.path;
        if (p) assert.doesNotThrow(() => new RegExp(p.replace(/\$\d/g, "x")), `${r.name}.${side}: regex inválida`);
      }
    }
  });
}
