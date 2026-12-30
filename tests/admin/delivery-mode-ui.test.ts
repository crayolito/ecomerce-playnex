/**
 * S6 — UI admin de entrega Manual/Inmediata: payload validado contra el mismo
 * esquema del servidor (contrato front↔back), reglas de stock y navegación.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { productCreateSchema, variantUpdateSchema } from "../../src/features/admin/data/catalog-schemas.ts";
import {
  DELIVERY_MODE_OPTIONS,
  buildInitialVariantPayload,
  buildVariantPayload,
  createdProductTab,
  editsStockQuantity,
  initialStockText,
  stockRejectionLines,
  emptyVariantDraft,
  productStockLabel,
  variantDraftFromRow,
} from "../../src/features/admin/lib/admin-product-draft.ts";
import type { VariantRowDTO } from "../../src/features/admin/data/catalog-admin-ops.ts";

const DRAWER = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
const VARIANTS = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");

function row(overrides: Partial<VariantRowDTO>): VariantRowDTO {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    productId: "22222222-2222-4222-8222-222222222222",
    name: "Estándar",
    fulfillmentType: "manual_chat",
    isEnabled: false,
    position: 0,
    isProvider: false,
    provider: null,
    costAmount: null,
    costCurrency: null,
    stockQuantity: null,
    availableUnits: null,
    providerStock: null,
    pricing: { baseMode: "manual", baseUsd: "10.00", markups: { boliviaClient: "0", boliviaReseller: "0", foreignClient: "0", foreignReseller: "0" } },
    inputSchema: [],
    updatedAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

test("S6 contrato UI→servidor: el alta manda siempre un modo explícito y nunca stock", () => {
  assert.deepEqual(DELIVERY_MODE_OPTIONS.map((option) => option.label), ["Manual", "Inmediata"]);
  const draft = { ...emptyVariantDraft(), stockQuantity: "9" };
  draft.pricing.baseUsd = "10";
  for (const { value } of DELIVERY_MODE_OPTIONS) {
    const built = buildInitialVariantPayload(draft, value, value === "own_stock" ? "UI-1" : undefined);
    assert.ok(built.ok);
    assert.equal(built.payload.fulfillmentType, value);
    assert.equal("stockQuantity" in built.payload, false);
    const parsed = productCreateSchema.parse({
      title: "P",
      slug: "p",
      manualFulfillmentType: "code_pool",
      initialVariant: built.payload,
    });
    assert.equal(parsed.initialVariant?.fulfillmentType, value);
    assert.equal(parsed.initialVariant?.stockText, value === "own_stock" ? "UI-1" : undefined);
  }
  assert.equal(buildInitialVariantPayload(draft, "").ok, false);
});

test("S6 UI: solo se edita el tope manual que ya existía; recargas siguen igual", () => {
  const capped = row({ stockQuantity: 0 });
  assert.equal(editsStockQuantity("code_pool", capped), true);
  assert.equal(editsStockQuantity("account_pool", row({})), false);
  assert.equal(editsStockQuantity("code_pool", row({ fulfillmentType: "own_stock" })), false);
  assert.equal(editsStockQuantity("manual_topup", row({})), true);
  assert.equal(editsStockQuantity("manual_topup", "new"), true);
  assert.equal(editsStockQuantity(null, row({ stockQuantity: 2 })), false);

  const cleared = buildVariantPayload(
    { ...variantDraftFromRow(capped), stockQuantity: "" },
    { withStockQuantity: editsStockQuantity("code_pool", capped) },
  );
  assert.ok(cleared.ok);
  assert.equal(variantUpdateSchema.parse({ id: capped.id, ...cleared.payload }).stockQuantity, null);
});

test("S6 UI: tras crear un producto inmediato se va a la variante para habilitarla", () => {
  assert.equal(createdProductTab("own_stock"), "variants");
  assert.equal(createdProductTab("manual_chat"), "product");
  assert.equal(createdProductTab(null), "variants");
  assert.match(DRAWER, /buildInitialVariantPayload\(draft\.initialVariant, draft\.deliveryMode, /);
  assert.match(DRAWER, /createdProductTab\(/);
  assert.match(DRAWER, /admin-product-delivery-mode/);
});

test("S6 UI: el listado muestra Ilimitado solo en Cuentas/Códigos sin tope", () => {
  assert.equal(productStockLabel(null, { manualFulfillmentType: "code_pool", variantCount: 1 }), "Ilimitado");
  assert.equal(productStockLabel(0, { manualFulfillmentType: "code_pool", variantCount: 1 }), 0);
  assert.equal(productStockLabel(null, { manualFulfillmentType: "code_pool", variantCount: 0 }), "—");
  assert.equal(productStockLabel(null, { manualFulfillmentType: "manual_topup", variantCount: 0 }), "—");
});

test("S6 UI: own_stock único tiene carga, unidades y conteos", () => {
  assert.doesNotMatch(VARIANTS, /!isSingleAutomatic && variant\.fulfillmentType/);
  assert.match(VARIANTS, /\{variant\.fulfillmentType === "own_stock" \? \(/);
  assert.match(VARIANTS, /reservedUnits/);
  assert.match(VARIANTS, /deliveredUnits/);
  assert.match(VARIANTS, /Cargar stock/);
});

test("S5 UI: credenciales del alta según el tipo, con mínimo 1 y filas completas", () => {
  const accounts = [{ correo: "", contrasena: "" }, { correo: "a@test.local", contrasena: "x" }];
  const ok = initialStockText("account_pool", { accounts, codes: "" });
  assert.ok(ok.ok);
  assert.equal(ok.text, "Correo,Contraseña\na@test.local,x");
  assert.equal(initialStockText("account_pool", { accounts: [accounts[0]], codes: "IGNORED" }).ok, false);
  assert.equal(initialStockText("account_pool", { accounts: [{ correo: "a", contrasena: "" }], codes: "" }).ok, false);
  assert.deepEqual(initialStockText("code_pool", { accounts, codes: "A-1\nA-2" }), { ok: true, text: "A-1\nA-2" });
  assert.equal(initialStockText("code_pool", { accounts, codes: " \n" }).ok, false);
});

test("S5 UI: a code the importer would split is rejected by position, never by content", () => {
  for (const code of ["AAAA,BBBB", "user;pass", "AAAA\tBBBB"]) {
    assert.deepEqual(initialStockText("code_pool", { accounts: [], codes: `A-1\n\n${code}\nA-3` }), {
      ok: false,
      message: "Código 2: tiene coma, punto y coma o tabulador. Poné un solo código por línea.",
    });
  }
});

test("S5 UI: el rechazo del servidor señala la cuenta o el código de la pantalla", () => {
  const accounts = [{ correo: "", contrasena: "" }, { correo: "a", contrasena: "x" }, { correo: "a", contrasena: "x" }];
  assert.deepEqual(stockRejectionLines("account_pool", { accounts, codes: "" }, ["3:DUPLICATE"]), ["Cuenta 3: está repetida."]);
  assert.deepEqual(stockRejectionLines("code_pool", { accounts, codes: "" }, ["2:VALUE_TOO_LONG"]), ["Código 2: no es válido."]);
  assert.match(DRAWER, /AdminAccountRowsField/);
  assert.match(DRAWER, /AdminCodeLinesField/);
});
