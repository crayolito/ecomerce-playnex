/**
 * Contrato CFG-7 (AC-CFG-7): toda columna editable de `fraud_settings` tiene
 * descriptor; los rangos declarados son los CHECK reales; ningún knob sale por env.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import {
  FRAUD_SETTINGS_FIELDS,
  type FraudSettingsField,
} from "../../src/features/admin/lib/fraud-settings-fields.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

/** ¿La definición del CHECK incluye el bound pedido (`>= n` o `> n-1`)? */
function hasMin(def: string, min: number): boolean {
  if (new RegExp(`>=\\s*\\(?\\s*${min}\\b`).test(def)) return true;
  return min > 0 && new RegExp(`>\\s*\\(?\\s*${min - 1}\\b`).test(def);
}

function hasMax(def: string, max: number): boolean {
  if (new RegExp(`<=\\s*\\(?\\s*${max}\\b`).test(def)) return true;
  return new RegExp(`<\\s*\\(?\\s*${max + 1}\\b`).test(def);
}

function expectsBounds(field: FraudSettingsField): boolean {
  return field.min !== undefined || field.max !== undefined;
}

test("las 25 columnas editables coinciden con los descriptores", { skip: !available }, async () => {
  const pool = await testPool();
  const result = await pool.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'fraud_settings'
        AND column_name NOT IN (
          'id', 'updated_by', 'updated_at',
          -- catalogo-pedidos-base-usd: umbrales BOB conservados como legado sin edicion.
          'high_value_threshold_bob', 'manual_review_threshold_bob'
        )
      ORDER BY column_name`,
  );
  const columns = result.rows.map((row) => row.column_name);
  const described = FRAUD_SETTINGS_FIELDS.map((field) => field.column).sort();

  assert.equal(columns.length, 25, "fraud_settings debe tener 25 columnas editables");
  assert.deepEqual(described, columns, "descriptor por columna editable (ni falta ni sobra)");
  assert.equal(
    new Set(FRAUD_SETTINGS_FIELDS.map((field) => field.key)).size,
    25,
    "una key de DTO por columna",
  );
});

test("los bounds declarados aparecen en el CHECK real y los switches no inventan rango", { skip: !available }, async () => {
  const pool = await testPool();
  const result = await pool.query<{ conname: string; def: string }>(
    `SELECT conname, pg_get_constraintdef(oid) AS def
       FROM pg_constraint
      WHERE conrelid = 'public.fraud_settings'::regclass AND contype = 'c'`,
  );
  const checks = new Map(result.rows.map((row) => [row.conname, row.def]));

  for (const field of FRAUD_SETTINGS_FIELDS) {
    if (field.kind === "switch") {
      assert.equal(expectsBounds(field), false, `${field.column}: switch sin rango`);
      continue;
    }
    const def = checks.get(`fraud_settings_${field.column}_check`);
    assert.ok(def, `falta CHECK de ${field.column}`);
    if (field.min !== undefined) {
      assert.ok(hasMin(def, field.min), `${field.column}: el CHECK no declara min ${field.min}`);
    }
    if (field.max !== undefined) {
      assert.ok(hasMax(def, field.max), `${field.column}: el CHECK no declara max ${field.max}`);
    } else {
      assert.doesNotMatch(def, /<\s*\d/, `${field.column}: el descriptor/CHECK no debe inventar tope`);
    }
  }
});

test("antifraude no lee ningún knob FRAUD desde env", () => {
  const root = new URL("../../src/features/antifraud/", import.meta.url).pathname;
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".ts")) files.push(path);
    }
  };
  walk(root);

  const offenders = files.filter((file) =>
    /process\.env\.[A-Za-z0-9_]*FRAUD/.test(readFileSync(file, "utf8")),
  );
  assert.deepEqual(offenders, [], "ningún FRAUD_* por env");
});
