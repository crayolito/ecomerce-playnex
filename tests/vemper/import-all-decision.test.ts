import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bulkCategoryExternalId,
  bulkGroupKey,
  bulkNewProductState,
  bulkSkipReason,
  bulkVariantEnabled,
  categorySlugBase,
  decideBulkImport,
  type BulkImportMirrorItem,
} from "../../src/features/vemper/domain/import-all-decision.ts";

function item(overrides: Partial<BulkImportMirrorItem> = {}): BulkImportMirrorItem {
  return {
    id: "mirror-1",
    provider: "centralone",
    externalPriceId: "price-1",
    externalProductId: "prod-1",
    externalTitle: "Free Fire 210",
    externalName: "Free Fire 210 diamantes",
    cost: "1.9000",
    additionalFields: { player_id: { required: true } },
    raw: { product: { description: "desc", redeem: "canje" } },
    validationStatus: "valid",
    missingSince: null,
    isActive: true,
    linkedVariants: 0,
    categoryExternalIds: ["cat-1"],
    stock: 10,
    ...overrides,
  };
}

test("decisión: ítem válido sin producto local ⇒ crear producto y variante habilitada", () => {
  const decision = decideBulkImport(item(), false);
  assert.equal(decision.kind, "create_product");
  assert.equal(bulkNewProductState().status, "hidden");
  assert.equal(bulkNewProductState().isNew, true);
  assert.equal(bulkVariantEnabled(false), true);
});

test("decisión: variante nueva de producto existente ⇒ solo agrega variante deshabilitada", () => {
  const decision = decideBulkImport(item({ externalPriceId: "price-2" }), true);
  assert.equal(decision.kind, "add_variant");
  // No-pisado: la variante nueva de un producto existente nace deshabilitada.
  assert.equal(bulkVariantEnabled(true), false);
});

test("decisión: ítems no aptos se omiten con motivo estable", () => {
  assert.equal(decideBulkImport(item({ validationStatus: "invalid" }), false).kind, "skip");
  assert.equal(bulkSkipReason(item({ validationStatus: "invalid" })), "INVALID");
  assert.equal(bulkSkipReason(item({ validationStatus: "pending" })), "NOT_VALIDATED");
  assert.equal(bulkSkipReason(item({ isActive: false })), "INACTIVE");
  assert.equal(bulkSkipReason(item({ missingSince: "2026-12-01T00:00:00.000Z" })), "MISSING");
  assert.equal(bulkSkipReason(item({ linkedVariants: 1 })), "ALREADY_LINKED");
  assert.equal(
    decideBulkImport(item({ linkedVariants: 1 }), true).kind === "skip" &&
      (decideBulkImport(item({ linkedVariants: 1 }), true) as { reason: string }).reason,
    "ALREADY_LINKED",
  );
});

test("agrupación: mismo external_product_id comparte grupo; sin id cada precio es su producto", () => {
  assert.equal(bulkGroupKey(item({ externalProductId: "prod-1" })), "prod-1");
  assert.equal(bulkGroupKey(item({ externalProductId: null, externalPriceId: "price-9" })), "price:price-9");
});

test("categoría: toma la primera categoría del proveedor y normaliza slug", () => {
  assert.equal(bulkCategoryExternalId(item({ categoryExternalIds: ["cat-1", "cat-2"] })), "cat-1");
  assert.equal(bulkCategoryExternalId(item({ categoryExternalIds: [] })), null);
  assert.equal(categorySlugBase("Juegos Móviles", "fallback"), "juegos-moviles");
  assert.equal(categorySlugBase(null, "Central One CAT_9"), "cat-central-one-cat-9");
  assert.equal(categorySlugBase("", "Abc"), "cat-abc");
});
