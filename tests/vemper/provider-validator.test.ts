import assert from "node:assert/strict";
import { test } from "node:test";
import {
  markDuplicatePriceIds,
  validateProviderItem,
  type ProviderItemInput,
} from "../../src/features/vemper/domain/provider-validator.ts";

const centralone: ProviderItemInput = {
  provider: "centralone",
  externalPriceId: "prod-1",
  externalProductId: "prod-1",
  title: "Free Fire 210 + 21 Diamonds",
  cost: "1.9000",
  sourceCurrency: "USD",
  imageUrl: null,
  additionalFields: {
    player_id: { required: true },
    server_id: { required: false },
  },
  inputSchema: [{ key: "player_id", label: "Player ID", required: true, type: "text" }],
  isTrial: false,
  duration: { days: null, hours: null, months: null },
  duplicate: false,
};

const hexz: ProviderItemInput = {
  ...centralone,
  provider: "hexz",
  externalPriceId: "prod-hexz",
  externalProductId: "prod-hexz",
  imageUrl: "https://cdn.hexz.example/logo.png",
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

test("AC-VAL-1: ítems completos de los tres proveedores son valid", () => {
  assert.deepEqual(validateProviderItem(centralone), { status: "valid", reasons: [] });
  assert.deepEqual(validateProviderItem(hexz), { status: "valid", reasons: [] });
  assert.deepEqual(validateProviderItem(zonamovie), { status: "valid", reasons: [] });
});

test("AC-VAL-1: título, costo y moneda", () => {
  assert.deepEqual(codes({ ...centralone, title: null }), ["TITLE_MISSING"]);
  assert.deepEqual(codes({ ...centralone, cost: null }), ["COST_MISSING"]);
  assert.deepEqual(codes({ ...centralone, cost: "0" }), ["COST_NOT_POSITIVE"]);
  assert.deepEqual(codes({ ...centralone, cost: "-1" }), ["COST_NOT_POSITIVE"]);
  assert.deepEqual(codes({ ...centralone, sourceCurrency: "CREDITS" }), ["CURRENCY_NOT_USD"]);
});

test("S3: Central One sin imagen es válido (fallback); imagen http sigue inválida", () => {
  assert.deepEqual(validateProviderItem(centralone), { status: "valid", reasons: [] });
  assert.deepEqual(validateProviderItem({ ...centralone, provider: "hexz", imageUrl: null }), {
    status: "valid",
    reasons: [],
  });
  assert.deepEqual(codes({ ...centralone, imageUrl: "http://cdn.example/x.png" }), ["IMAGE_NOT_HTTPS"]);
});

test("AC-VAL-1: IDs (product_id obligatorio en Central One/Hexz)", () => {
  assert.deepEqual(codes({ ...centralone, externalPriceId: null }), ["PRICE_ID_MISSING"]);
  assert.deepEqual(codes({ ...centralone, externalProductId: null }), ["PRODUCT_ID_MISSING"]);
  assert.deepEqual(codes({ ...hexz, externalProductId: null }), ["PRODUCT_ID_MISSING"]);
});

test("AC-VAL-1: additional_fields con key inválida o demasiados campos", () => {
  assert.deepEqual(
    codes({ ...centralone, additionalFields: { "Player ID": { required: true } }, inputSchema: [] }),
    ["ADDITIONAL_FIELD_KEY_INVALID", "INPUT_SCHEMA_REQUIRED_MISSING"],
  );
  const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, { required: false }]));
  assert.ok(
    codes({ ...centralone, additionalFields: many, inputSchema: [] }).includes("ADDITIONAL_FIELDS_TOO_MANY"),
  );
});

test("AC-VAL-1: input_schema que no parsea, pide una key inexistente o omite una requerida", () => {
  assert.deepEqual(codes({ ...centralone, inputSchema: "nope" }), ["INPUT_SCHEMA_INVALID"]);
  assert.deepEqual(
    codes({
      ...centralone,
      inputSchema: [
        { key: "player_id", label: "A", required: true, type: "text" },
        { key: "otro", label: "B", required: false, type: "text" },
      ],
    }),
    ["INPUT_SCHEMA_KEY_NOT_OFFERED"],
  );
  assert.deepEqual(codes({ ...centralone, inputSchema: [] }), ["INPUT_SCHEMA_REQUIRED_MISSING"]);
});

test("S3: select con options válidas es válido; sin options es inválido", () => {
  const offered = {
    region: {
      required: true,
      type: "select",
      label: "Región",
      options: [
        { value: "latam", label: "LATAM" },
        { value: "na", label: "Norteamérica" },
      ],
    },
  };
  const validSelect: ProviderItemInput = {
    ...centralone,
    additionalFields: offered,
    inputSchema: [
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        options: offered.region.options,
      },
    ],
  };
  assert.deepEqual(validateProviderItem(validSelect), { status: "valid", reasons: [] });
  assert.deepEqual(
    codes({
      ...validSelect,
      inputSchema: [{ key: "region", label: "Región", required: true, type: "select" }],
    }),
    ["INPUT_SCHEMA_INVALID"],
  );
});

test("AC-VAL-1: is_trial y duración (ZonaMovie)", () => {
  assert.deepEqual(codes({ ...zonamovie, isTrial: true }), ["IS_TRIAL"]);
  assert.deepEqual(
    codes({ ...zonamovie, duration: { days: null, hours: null, months: null } }),
    ["DURATION_MISSING"],
  );
  assert.deepEqual(codes({ ...zonamovie, duration: { days: 7, hours: null, months: null } }), []);
  assert.deepEqual(codes({ ...zonamovie, duration: { days: null, hours: 12, months: null } }), []);
});

test("AC-VAL-4: ZonaMovie no acepta campos del comprador; Central One/Hexz exigen keys reales", () => {
  assert.deepEqual(
    codes({ ...zonamovie, inputSchema: [{ key: "user", label: "User", required: true, type: "text" }] }),
    ["INPUT_SCHEMA_INVALID"],
  );
  const withServer = {
    ...centralone,
    inputSchema: [
      { key: "player_id", label: "Player", required: true, type: "text" },
      { key: "server_id", label: "Server", required: false, type: "text" },
    ],
  };
  assert.deepEqual(validateProviderItem(withServer), { status: "valid", reasons: [] });
});

test("AC-VAL-1: duplicado por external_price_id dentro del lote", () => {
  assert.deepEqual(codes({ ...centralone, duplicate: true }), ["DUPLICATE_PRICE_ID"]);
  assert.deepEqual(
    markDuplicatePriceIds([{ externalPriceId: "a" }, { externalPriceId: "b" }, { externalPriceId: "a" }]),
    [false, false, true],
  );
});

test("AC-VAL-1: el resultado es determinista y acumula motivos en orden estable", () => {
  const broken: ProviderItemInput = {
    ...centralone,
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
