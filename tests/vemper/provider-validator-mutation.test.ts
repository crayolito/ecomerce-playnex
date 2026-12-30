/**
 * Huecos de mutación (AC-TEST-4) del validador puro y del import transaccional.
 *
 * Estos casos existen para matar mutantes que los tests de comportamiento no
 * distinguen: copy exacto de cada motivo, fronteras (10 vs 11 campos), fallbacks
 * de título/slug/raw y los motivos de omisión que la UI muestra.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  markDuplicatePriceIds,
  validateProviderItem,
  VALIDATION_REASON_LABELS,
  type ProviderItemInput,
} from "../../src/features/vemper/domain/provider-validator.ts";

function providerItem(overrides: Partial<ProviderItemInput> = {}): ProviderItemInput {
  return {
    provider: "centralone",
    externalPriceId: "prod-1",
    externalProductId: "prod-1",
    title: "Free Fire 210 Diamonds",
    cost: "1.9000",
    sourceCurrency: "USD",
    imageUrl: "https://cdn.example.com/a.png",
    additionalFields: { player_id: { required: true } },
    inputSchema: [{ key: "player_id", label: "ID", type: "text", required: true }],
    isTrial: false,
    duration: { days: null, hours: null, months: null },
    duplicate: false,
    ...overrides,
  };
}

const CASES: Array<{ name: string; item: ProviderItemInput; code: string; field: string }> = [
  { name: "duplicado", item: providerItem({ duplicate: true }), code: "DUPLICATE_PRICE_ID", field: "external_price_id" },
  { name: "sin price_id", item: providerItem({ externalPriceId: null }), code: "PRICE_ID_MISSING", field: "external_price_id" },
  { name: "sin título", item: providerItem({ title: null }), code: "TITLE_MISSING", field: "title" },
  { name: "costo null", item: providerItem({ cost: null }), code: "COST_MISSING", field: "cost" },
  { name: "costo no numérico", item: providerItem({ cost: "n/a" }), code: "COST_MISSING", field: "cost" },
  { name: "costo cero", item: providerItem({ cost: "0" }), code: "COST_NOT_POSITIVE", field: "cost" },
  { name: "moneda no USD", item: providerItem({ sourceCurrency: "BOB" }), code: "CURRENCY_NOT_USD", field: "currency" },
  { name: "sin product_id", item: providerItem({ externalProductId: null }), code: "PRODUCT_ID_MISSING", field: "external_product_id" },
  { name: "imagen http", item: providerItem({ imageUrl: "http://cdn.example.com/a.png" }), code: "IMAGE_NOT_HTTPS", field: "image" },
  {
    name: "campo con key inválida",
    item: providerItem({ additionalFields: { PlayerId: { required: false } }, inputSchema: [] }),
    code: "ADDITIONAL_FIELD_KEY_INVALID",
    field: "additional_fields.PlayerId",
  },
  {
    name: "demasiados campos",
    item: providerItem({
      additionalFields: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`f${i}`, { required: false }])),
      inputSchema: [],
    }),
    code: "ADDITIONAL_FIELDS_TOO_MANY",
    field: "additional_fields",
  },
  {
    name: "schema inválido",
    item: providerItem({ inputSchema: [{ nope: true }] }),
    code: "INPUT_SCHEMA_INVALID",
    field: "input_schema",
  },
  {
    name: "schema pide key no ofrecida",
    item: providerItem({
      additionalFields: { player_id: { required: true } },
      inputSchema: [
        { key: "player_id", label: "ID", type: "text", required: true },
        { key: "server", label: "Servidor", type: "text", required: false },
      ],
    }),
    code: "INPUT_SCHEMA_KEY_NOT_OFFERED",
    field: "input_schema.server",
  },
  {
    name: "falta key requerida",
    item: providerItem({ additionalFields: { player_id: { required: true } }, inputSchema: [] }),
    code: "INPUT_SCHEMA_REQUIRED_MISSING",
    field: "input_schema.player_id",
  },
  {
    name: "plan de prueba",
    item: providerItem({ isTrial: true }),
    code: "IS_TRIAL",
    field: "is_trial",
  },
  {
    name: "plan sin duración",
    item: providerItem({ provider: "zonamovie", additionalFields: null, inputSchema: [] }),
    code: "DURATION_MISSING",
    field: "duration",
  },
  {
    name: "zonamovie con schema propio",
    item: providerItem({
      provider: "zonamovie",
      additionalFields: null,
      inputSchema: [{ key: "user", label: "Usuario", type: "text", required: true }],
      duration: { days: 30, hours: null, months: null },
    }),
    code: "INPUT_SCHEMA_INVALID",
    field: "input_schema",
  },
];

test("AC-VAL-1: cada motivo sale con su código y campo exactos", () => {
  for (const testCase of CASES) {
    const result = validateProviderItem(testCase.item);
    assert.equal(result.status, "invalid", testCase.name);
    assert.ok(
      result.reasons.some((r) => r.code === testCase.code && r.field === testCase.field),
      `${testCase.name}: ${JSON.stringify(result.reasons)}`,
    );
  }
});

test("S3: Central One/Hexz sin imagen no emiten IMAGE_MISSING", () => {
  for (const provider of ["centralone", "hexz"]) {
    const result = validateProviderItem(providerItem({ provider, imageUrl: null }));
    assert.equal(result.status, "valid", `${provider}: ${JSON.stringify(result.reasons)}`);
    assert.equal(result.reasons.some((r) => r.code === "IMAGE_MISSING"), false);
  }
});

test("AC-VAL-2: el copy en español de cada motivo es el publicado", () => {
  assert.deepEqual(VALIDATION_REASON_LABELS, {
    PRICE_ID_MISSING: "Falta el identificador del precio",
    PRODUCT_ID_MISSING: "Falta el identificador del producto",
    TITLE_MISSING: "Falta el título",
    COST_MISSING: "Falta el costo",
    COST_NOT_POSITIVE: "El costo no es mayor a cero",
    CURRENCY_NOT_USD: "La moneda del costo no es USD",
    IMAGE_MISSING: "Falta la imagen",
    IMAGE_NOT_HTTPS: "La imagen no usa HTTPS",
    ADDITIONAL_FIELD_KEY_INVALID: "Hay un campo con nombre inválido",
    ADDITIONAL_FIELDS_TOO_MANY: "Hay demasiados campos adicionales",
    INPUT_SCHEMA_INVALID: "El esquema de campos del comprador es inválido",
    INPUT_SCHEMA_KEY_NOT_OFFERED: "El esquema pide un campo que el proveedor no acepta",
    INPUT_SCHEMA_REQUIRED_MISSING: "El esquema no incluye un campo obligatorio del proveedor",
    IS_TRIAL: "Es un plan de prueba",
    DURATION_MISSING: "El plan no indica duración",
    DUPLICATE_PRICE_ID: "El identificador está repetido en el lote",
  });
});

test("AC-VAL-1: 10 campos adicionales son válidos, el 11 es inválido", () => {
  const ten = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}`, { required: false }]));
  assert.equal(validateProviderItem(providerItem({ additionalFields: ten, inputSchema: [] })).status, "valid");
  const eleven = { ...ten, f10: { required: false } };
  const result = validateProviderItem(providerItem({ additionalFields: eleven, inputSchema: [] }));
  assert.deepEqual(
    result.reasons.map((r) => r.code),
    ["ADDITIONAL_FIELDS_TOO_MANY"],
  );
});

test("AC-VAL-1: duplicado por external_price_id ignora los null y marca al repetido", () => {
  const flags = markDuplicatePriceIds([
    { externalPriceId: null },
    { externalPriceId: "a" },
    { externalPriceId: "a" },
    { externalPriceId: "b" },
  ]);
  assert.deepEqual(flags, [false, false, true, false]);
});
