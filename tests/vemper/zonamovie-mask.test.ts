/**
 * Enmascarado del probe: garantías de que ningún valor sensible, PII o URL
 * llega al reporte que se commitea.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertNoLeak,
  describeShape,
  isSensitiveKey,
  maskDeep,
  sampleArray,
  trimForReport,
} from "../../scripts/lib/zonamovie-mask.mjs";

const API_KEY = "ak_test_probe_key_do_not_leak";
const BASE = "https://zone593.com:2096/api/v1/public";

test("enmascarado: credenciales, usuario, servidor, M3U/EPG, email y teléfono no sobreviven", () => {
  const raw = {
    id: 42,
    username: "cliente_real_01",
    password: "Sup3rSecreta!",
    server: "cdn.secreto.tv:8080",
    m3u_url: "http://cdn.secreto.tv:8080/get.php?username=cliente_real_01",
    epg_url: "http://cdn.secreto.tv:8080/xmltv.php",
    contact_email: "persona@dominio-real.com",
    contact_phone: "59171234567",
    owner_id: 987,
    plan: { id: 7, name: "Plan Premium", is_trial: false, credits: 5 },
    page: 1,
    per_page: 5,
    total: 2,
  };
  const masked = maskDeep(raw);
  const json = JSON.stringify(masked);
  for (const secret of [
    "cliente_real_01",
    "Sup3rSecreta!",
    "cdn.secreto.tv",
    "persona@dominio-real.com",
    "59171234567",
  ]) {
    assert.equal(json.includes(secret), false, `no debe filtrarse: ${secret}`);
  }
  // Nombres de campo y tipos se conservan; la forma del objeto no cambia.
  assert.deepEqual(Object.keys(masked), Object.keys(raw));
  assert.equal(typeof masked.password, "string");
  assert.equal(typeof masked.id, "number");
  // Paginación intacta.
  assert.equal(masked.page, 1);
  assert.equal(masked.per_page, 5);
  assert.equal(masked.total, 2);
  // Un nombre de plan público se conserva.
  assert.equal(masked.plan.name, "Plan Premium");
});

test("enmascarado: strings sin nombre sensible pero con forma de dato personal/URL también se cubren", () => {
  const masked = maskDeep({
    note: "contacto: alguien@correo.com",
    link: "https://panel.proveedor.tv/live/abc.m3u8",
    host: "10.0.0.7:2096",
    untouched: "Premium 12 meses",
  });
  const json = JSON.stringify(masked);
  assert.equal(json.includes("alguien@correo.com"), false);
  assert.equal(json.includes("panel.proveedor.tv"), false);
  assert.equal(json.includes("10.0.0.7"), false);
  assert.equal(masked.untouched, "Premium 12 meses");
});

test("enmascarado: claves de paginación no se consideran sensibles", () => {
  assert.equal(isSensitiveKey("total"), false);
  assert.equal(isSensitiveKey("per_page"), false);
  assert.equal(isSensitiveKey("username"), true);
  assert.equal(isSensitiveKey("contact_phone"), true);
  assert.equal(isSensitiveKey("server_url"), true);
  assert.equal(isSensitiveKey("password"), true);
});

test("assertNoLeak: aborta con la clave, un email o una URL desconocida", () => {
  assert.throws(() => assertNoLeak(`body: ${API_KEY}`, [API_KEY], BASE));
  assert.throws(() => assertNoLeak("contacto alguien@correo.com", [], BASE));
  assert.throws(() => assertNoLeak("http://otro-host.tv/x", [], BASE));
  // La base documentada del proveedor sí puede aparecer.
  assert.doesNotThrow(() => assertNoLeak(`base ${BASE} ok`, [API_KEY], BASE));
  assert.doesNotThrow(() => assertNoLeak('{"password": "<redacted:str>"}', [], BASE));
});

test("sampleArray: recorta conservando un trial y uno de pago", () => {
  const plans = [
    { id: 1, is_trial: true },
    { id: 2, is_trial: true },
    { id: 3, is_trial: false },
    { id: 4, is_trial: false },
  ];
  const { kept, omitted } = sampleArray(plans);
  assert.deepEqual(kept, [
    { id: 1, is_trial: true },
    { id: 3, is_trial: false },
  ]);
  assert.equal(omitted, 2);
});

test("trimForReport: recorta listas largas sin marca sensible y conserva cortas", () => {
  const trimmed = trimForReport({ data: Array.from({ length: 8 }, (_, i) => ({ id: i })) });
  assert.deepEqual(trimmed.data[0], { id: 0 });
  assert.equal(trimmed.data[1], "<7 ítem(s) omitido(s)>");
  assert.deepEqual(trimForReport([{ id: 1 }]), [{ id: 1 }]);
});

test("describeShape: indexa campos por tipo sin mostrar valores", () => {
  const shape = describeShape({ a: 1, b: "x", c: { d: true }, e: [{ f: null }] });
  assert.equal(shape.a, "number");
  assert.equal(shape.b, "string");
  assert.equal(shape["c.d"], "boolean");
  assert.equal(shape["e[].f"], "null");
});
