import assert from "node:assert/strict";
import { test } from "node:test";
import {
  effectiveUnitPriceCentavos,
  isPromotionActive,
} from "../../src/features/product-detail/lib/promotion-price.ts";

// Caracterización: fija el comportamiento ACTUAL antes de retirar el camino de venta
// basado en promo de cliente (design §5). No valida que sea el comportamiento deseado.

const promo = (porcentajeDescuento: number, activa = true) => ({ activa, porcentajeDescuento });

test("sin promo (null/undefined) devuelve el precio de lista", () => {
  assert.equal(effectiveUnitPriceCentavos(1000, null), 1000);
  assert.equal(effectiveUnitPriceCentavos(1000, undefined), 1000);
});

test("promo inactiva o con porcentaje <= 0 no descuenta", () => {
  assert.equal(effectiveUnitPriceCentavos(1000, promo(10, false)), 1000);
  assert.equal(effectiveUnitPriceCentavos(1000, promo(0)), 1000);
  assert.equal(effectiveUnitPriceCentavos(1000, promo(-5)), 1000);
});

test("promo activa descuenta porcentaje entero sobre centavos", () => {
  assert.equal(effectiveUnitPriceCentavos(1000, promo(10)), 900);
  assert.equal(effectiveUnitPriceCentavos(1000, promo(1)), 990);
  assert.equal(effectiveUnitPriceCentavos(0, promo(10)), 0);
});

test("redondea al centavo más cercano (mitad hacia arriba)", () => {
  assert.equal(effectiveUnitPriceCentavos(999, promo(10)), 899); // 899.1
  assert.equal(effectiveUnitPriceCentavos(5, promo(10)), 5); // 4.5 → 5
  assert.equal(effectiveUnitPriceCentavos(996, promo(10)), 896); // 896.4
});

test("porcentaje decimal se trunca y se limita a 99", () => {
  assert.equal(effectiveUnitPriceCentavos(1000, promo(10.9)), 900);
  assert.equal(effectiveUnitPriceCentavos(1000, promo(99)), 10);
  assert.equal(effectiveUnitPriceCentavos(1000, promo(150)), 10);
});

test("precio de lista inválido lanza", () => {
  assert.throws(() => effectiveUnitPriceCentavos(-1, null), /listPriceCentavos inválido/);
  assert.throws(() => effectiveUnitPriceCentavos(1.5, null), /listPriceCentavos inválido/);
  assert.throws(() => effectiveUnitPriceCentavos(Number.NaN, promo(10)), /listPriceCentavos inválido/);
});

test("isPromotionActive exige activa y porcentaje > 0", () => {
  assert.equal(isPromotionActive(null), false);
  assert.equal(isPromotionActive(undefined), false);
  assert.equal(isPromotionActive(promo(10, false)), false);
  assert.equal(isPromotionActive(promo(0)), false);
  assert.equal(isPromotionActive(promo(10)), true);
});
