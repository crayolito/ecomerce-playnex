import assert from "node:assert/strict";
import { test } from "node:test";
import {
  markDuplicatePriceIds,
  validateProviderItem,
  type ProviderItemInput,
} from "../../src/features/vemper/domain/provider-validator.ts";

const vemper: ProviderItemInput = {
  provider: "vemper",
  externalPriceId: "a5fa0b13-0000-4000-8000-000000000001",
  externalProductId: "prod-1",
  title: "Free Fire 210 + 21 Diamonds",
  cost: "1.9000",
  sourceCurrency: "USD",
  imageUrl: "https://cdn.vemper.test/free-fire.png",
  additionalFields: {
    player_id: { required: true },
    server_id: { required: false },
  },
  inputSchema: [{ key: "player_id", label: "Player ID", required: true, type: "text" }],
  isTrial: false,
  duration: { days: null, hours: null, months: null },
  duplicate: false,
};

const zonamovie: ProviderItemInput = {
  provider: "zonamovie",
  externalPriceId: "plan-1",
  externalProductId: null,
  title: "Plan 1 mes",
  cost: "5.0000",
  sourceCurrency: "USD",
  imageUrl: null,
  additionalFields: { plan_type: "1_month", duration_months: 1, bouquets: [] },
  inputSchema: [],
  isTrial: false,
  duration: { days: null, hours: null, months: 1 },
  duplicate: false,
};

function codes(input: ProviderItemInput): string[] {
  return validateProviderItem(input).reasons.map((reason) => reason.code);
}

test("AC-VAL-1: ítems completos de ambos proveedores son valid", () => {
  assert.deepEqual(validateProviderItem(vemper), { status: "valid", reasons: [] });
  assert.deepEqual(validateProviderItem(zonamovie), { status: "valid", reasons: [] });
});

test("AC-VAL-1: título, costo y moneda", () => {
  assert.deepEqual(codes({ ...vemper, title: null }), ["TITLE_MISSING"]);
  assert.deepEqual(codes({ ...vemper, cost: null }), ["COST_MISSING"]);
  assert.deepEqual(codes({ ...vemper, cost: "0" }), ["COST_NOT_POSITIVE"]);
  assert.deepEqual(codes({ ...vemper, cost: "-1" }), ["COST_NOT_POSITIVE"]);
  assert.deepEqual(codes({ ...vemper, sourceCurrency: "CREDITS" }), ["CURRENCY_NOT_USD"]);
});

test("AC-VAL-1: IDs e imagen (Vemper exige https)", () => {
  assert.deepEqual(codes({ ...vemper, externalPriceId: null }), ["PRICE_ID_MISSING"]);
  assert.deepEqual(codes({ ...vemper, externalProductId: null }), ["PRODUCT_ID_MISSING"]);
  assert.deepEqual(codes({ ...vemper, imageUrl: null }), ["IMAGE_MISSING"]);
  assert.deepEqual(codes({ ...vemper, imageUrl: "http://cdn.vemper.test/x.png" }), ["IMAGE_NOT_HTTPS"]);
});

test("AC-VAL-1: additional_fields con key inválida o demasiados campos", () => {
  assert.deepEqual(codes({ ...vemper, additionalFields: { "Player ID": { required: true } }, inputSchema: [] }), [
    "ADDITIONAL_FIELD_KEY_INVALID",
    "INPUT_SCHEMA_REQUIRED_MISSING",
  ]);
  const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, { required: false }]));
  assert.ok(codes({ ...vemper, additionalFields: many, inputSchema: [] }).includes("ADDITIONAL_FIELDS_TOO_MANY"));
});

test("AC-VAL-1: input_schema que no parsea, pide una key inexistente o omite una requerida", () => {
  assert.deepEqual(codes({ ...vemper, inputSchema: "nope" }), ["INPUT_SCHEMA_INVALID"]);
  assert.deepEqual(
    codes({ ...vemper, inputSchema: [{ key: "player_id", label: "A", required: true, type: "text" }, { key: "otro", label: "B", required: false, type: "text" }] }),
    ["INPUT_SCHEMA_KEY_NOT_OFFERED"],
  );
  assert.deepEqual(codes({ ...vemper, inputSchema: [] }), ["INPUT_SCHEMA_REQUIRED_MISSING"]);
});

test("AC-VAL-1: is_trial y duración (ZonaMovie)", () => {
  assert.deepEqual(codes({ ...zonamovie, isTrial: true }), ["IS_TRIAL"]);
  assert.deepEqual(codes({ ...zonamovie, duration: { days: null, hours: null, months: null } }), ["DURATION_MISSING"]);
  assert.deepEqual(codes({ ...zonamovie, duration: { days: 7, hours: null, months: null } }), []);
  assert.deepEqual(codes({ ...zonamovie, duration: { days: null, hours: 12, months: null } }), []);
});

test("AC-VAL-4: ZonaMovie no acepta campos del comprador; Vemper exige las keys reales", () => {
  assert.deepEqual(
    codes({ ...zonamovie, inputSchema: [{ key: "user", label: "User", required: true, type: "text" }] }),
    ["INPUT_SCHEMA_INVALID"],
  );
  const withServer = {
    ...vemper,
    inputSchema: [
      { key: "player_id", label: "Player", required: true, type: "text" },
      { key: "server_id", label: "Server", required: false, type: "text" },
    ],
  };
  assert.deepEqual(validateProviderItem(withServer), { status: "valid", reasons: [] });
});

test("AC-VAL-1: duplicado por external_price_id dentro del lote", () => {
  assert.deepEqual(codes({ ...vemper, duplicate: true }), ["DUPLICATE_PRICE_ID"]);
  assert.deepEqual(markDuplicatePriceIds([{ externalPriceId: "a" }, { externalPriceId: "b" }, { externalPriceId: "a" }]), [
    false,
    false,
    true,
  ]);
});

test("AC-VAL-1: el resultado es determinista y acumula motivos en orden estable", () => {
  const broken: ProviderItemInput = {
    ...vemper,
    externalPriceId: null,
    title: null,
    cost: "0",
    sourceCurrency: "CREDITS",
    imageUrl: "http://x",
    inputSchema: "bad",
  };
  const first = validateProviderItem(broken);
  const second = validateProviderItem(broken);
  assert.deepEqual(first, second);
  assert.equal(first.status, "invalid");
  assert.deepEqual(
    first.reasons.map((reason) => reason.code),
    [
      "PRICE_ID_MISSING",
      "TITLE_MISSING",
      "COST_NOT_POSITIVE",
      "CURRENCY_NOT_USD",
      "IMAGE_NOT_HTTPS",
      "INPUT_SCHEMA_INVALID",
    ],
  );
});
