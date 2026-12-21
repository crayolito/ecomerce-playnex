/**
 * S10 — configuración antifraude legible: los 25 campos tienen nombre y ayuda
 * claros, sin nombres técnicos ni columnas crudas, agrupados por bloques y con
 * la introducción del motor visible en la vista de Configuración.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FRAUD_SETTINGS_FIELDS } from "../../src/features/admin/lib/fraud-settings-fields.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const VIEW = read("src/features/admin/components/admin-config-view.tsx");
const CARDS = read("src/features/admin/components/admin-config-cards.tsx");

const EXPECTED_COLUMNS = [
  "block_disposable_email_enabled",
  "block_ip_enabled",
  "burst_count",
  "burst_window_minutes",
  "delay_minutes",
  "enabled",
  "fingerprint_enabled",
  "high_value_threshold_bob",
  "manual_review_threshold_bob",
  "max_accounts_per_fingerprint",
  "max_accounts_per_ip_24h",
  "multi_account_enabled",
  "multi_account_window_hours",
  "new_account_max_hours",
  "points_burst",
  "points_crypto",
  "points_disposable_email",
  "points_first_purchase",
  "points_high_value",
  "points_ip_blocked",
  "points_manual_review",
  "points_multi_account",
  "points_new_account",
  "score_delay_at",
  "score_hold_at",
];

const EXPECTED_GROUPS = [
  "Activación del motor",
  "Umbrales de monto y decisión",
  "Puntajes por señal",
  "Ventanas y tiempos",
  "Controles de cuenta y dispositivo",
];

test("los 25 campos conservan exactamente sus columnas, keys y tipos", () => {
  assert.equal(FRAUD_SETTINGS_FIELDS.length, 25);
  assert.deepEqual(
    FRAUD_SETTINGS_FIELDS.map((field) => field.column).sort(),
    EXPECTED_COLUMNS,
    "las 25 columnas siguen presentes sin sobrar ni faltar",
  );
  assert.equal(new Set(FRAUD_SETTINGS_FIELDS.map((field) => field.key)).size, 25);
  assert.equal(FRAUD_SETTINGS_FIELDS.filter((field) => field.kind === "switch").length, 5);
  assert.equal(FRAUD_SETTINGS_FIELDS.filter((field) => field.kind === "money").length, 2);
  assert.equal(FRAUD_SETTINGS_FIELDS.filter((field) => field.kind === "int").length, 18);
});

test("cada campo explica qué hace, rango/estado y ejemplo en español legible", () => {
  for (const field of FRAUD_SETTINGS_FIELDS) {
    const label = field.label.trim();
    const help = field.help.trim();
    assert.ok(label.length >= 5 && label.length <= 80, `${field.key}: label vacío o demasiado largo (${label})`);
    assert.ok(help.length >= 60 && help.length <= 600, `${field.key}: ayuda demasiado corta o larga`);

    const lowerLabel = label.toLowerCase();
    const lowerHelp = help.toLowerCase();
    for (const column of EXPECTED_COLUMNS) {
      assert.equal(lowerLabel.includes(column), false, `${field.key}: label expone la columna ${column}`);
      assert.equal(lowerHelp.includes(column), false, `${field.key}: ayuda expone la columna ${column}`);
    }
    assert.doesNotMatch(label, /_|fraud_settings|_check|ck_fraud/i, `${field.key}: label con nombre técnico`);
    assert.doesNotMatch(help, /_|fraud_settings|_check|ck_fraud/i, `${field.key}: ayuda con nombre técnico`);

    assert.match(help, /Ejemplo:/, `${field.key}: la ayuda debe incluir un ejemplo`);
    if (field.kind === "switch") {
      assert.match(help, /Estado:/, `${field.key}: el switch debe indicar activado/desactivado`);
    } else {
      assert.match(help, /Rango:/, `${field.key}: la ayuda numérica debe indicar el rango`);
    }
  }
});

test("los campos se agrupan en los cinco bloques y la vista los muestra con título y propósito", () => {
  const groups = [...new Set(FRAUD_SETTINGS_FIELDS.map((field) => field.group))];
  assert.deepEqual(groups, EXPECTED_GROUPS, "orden y nombres de bloques estables");
  for (const group of EXPECTED_GROUPS) {
    assert.ok(
      FRAUD_SETTINGS_FIELDS.some((field) => field.group === group),
      `el bloque ${group} tiene al menos un campo`,
    );
    assert.ok(VIEW.includes(`title: "${group}"`), `admin-config-view.tsx debe declarar el título ${group}`);
  }
  assert.match(VIEW, /FRAUD_GROUPS\.map/, "la vista recorre los bloques en orden fijo");
  assert.match(VIEW, /<ConfigGroup /, "los bloques usan el componente compartido");
  assert.match(CARDS, /export function ConfigGroup/, "ConfigGroup vive en admin-config-cards");
});

test("la vista explica el motor en tres pasos con ejemplo y conserva aviso y botón", () => {
  assert.match(VIEW, /Cómo funciona el motor/);
  assert.match(VIEW, /Suma puntos por señales\./);
  assert.match(VIEW, /Compara con las bandas y el monto\./);
  assert.match(VIEW, /Decide\./);
  assert.match(VIEW, /Ejemplo con los valores por defecto:/);
  assert.match(VIEW, /revisión manual/);
  assert.match(VIEW, /Si el motor está desactivado/);
  assert.match(VIEW, /Guardar antifraude/);
  assert.match(VIEW, /Motor desactivado: guardar estos valores no lo activa/);
  assert.match(VIEW, /ConfigCard/);
  assert.match(VIEW, /ConfigField/);
  assert.match(VIEW, /ConfigAlert/);
  assert.doesNotMatch(VIEW, /fraud_settings_|_check|ck_fraud/);
  assert.match(VIEW, /Activado/);
  assert.match(VIEW, /Desactivado/);
});

test("sin literales de color en la sección rediseñada", () => {
  assert.doesNotMatch(CARDS, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(VIEW, /#[0-9a-fA-F]{3,8}\b/);
});
