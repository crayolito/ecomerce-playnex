/**
 * Smoke tests del cupón DEMO10 (sin framework).
 * node src/features/checkout/lib/checkout-discount.smoke.mjs
 */

const CHECKOUT_DEMO_CODE = "DEMO10";

function applyCheckoutDiscountCode(rawCode, subtotalCentavos) {
  const code = rawCode.trim();
  if (code === CHECKOUT_DEMO_CODE) {
    const discountCentavos = Math.round((subtotalCentavos * 10) / 100);
    return { ok: true, code: CHECKOUT_DEMO_CODE, discountCentavos };
  }
  return { ok: false, error: "invalid" };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const subtotal = 8500; // 2×$25 + $50 + $10 = $85.00 en centavos de display

const demo = applyCheckoutDiscountCode("DEMO10", subtotal);
assert(demo.ok === true, "DEMO10 ok");
assert(demo.discountCentavos === 850, "10% de 8500 = 850");

const trimmed = applyCheckoutDiscountCode("  DEMO10  ", subtotal);
assert(trimmed.ok === true, "trim DEMO10 ok");
assert(trimmed.discountCentavos === 850, "trim 10%");

const lower = applyCheckoutDiscountCode("demo10", subtotal);
assert(lower.ok === false, "case-sensitive");
assert(lower.error === "invalid", "demo10 → invalid");

const empty = applyCheckoutDiscountCode("", subtotal);
assert(empty.ok === false, "vacío inválido");

const other = applyCheckoutDiscountCode("SAVE20", subtotal);
assert(other.ok === false, "otro código inválido");

const zero = applyCheckoutDiscountCode("DEMO10", 0);
assert(zero.ok === true, "subtotal 0 ok");
assert(zero.discountCentavos === 0, "0% de 0");

console.log("checkout-discount.smoke.mjs: ok");
