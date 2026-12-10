/**
 * U1 — dominio puro de reembolsos: transiciones, tope por ítem y compuerta.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDecimals,
  exceedsPaid,
  fromCents,
  isReleasedForRefund,
  planApprove,
  planReject,
  toCents,
  type FraudDecisionKind,
  type RefundStatus,
} from "../../src/features/payments/lib/refund-state.ts";

const STATUSES: RefundStatus[] = ["requested", "approved", "done", "rejected"];
const DESTINATIONS = ["wallet", "original_method"] as const;

test("planApprove: tabla completa estado × destino × tipo de pedido", () => {
  for (const status of STATUSES) {
    for (const destination of DESTINATIONS) {
      for (const orderHasUser of [true, false]) {
        const result = planApprove({ status, destination, orderHasUser });
        if (status !== "requested") {
          assert.deepEqual(result, {
            ok: false,
            code: "REFUND_ALREADY_PROCESSED",
          });
          continue;
        }
        if (destination === "wallet" && !orderHasUser) {
          assert.deepEqual(result, {
            ok: false,
            code: "REFUND_ACTION_NOT_ALLOWED",
          });
          continue;
        }
        assert.deepEqual(
          result,
          destination === "wallet"
            ? { ok: true, next: "done", credit: true }
            : { ok: true, next: "approved", credit: false },
        );
      }
    }
  }
});

test("planReject: requested|approved → rejected; done|rejected → 409", () => {
  assert.deepEqual(planReject({ status: "requested", reason: "motivo" }), {
    ok: true,
    next: "rejected",
  });
  assert.deepEqual(planReject({ status: "approved", reason: " motivo " }), {
    ok: true,
    next: "rejected",
  });
  for (const status of ["done", "rejected"] as const) {
    assert.deepEqual(planReject({ status, reason: "motivo" }), {
      ok: false,
      code: "REFUND_ALREADY_PROCESSED",
    });
  }
});

test("planReject: motivo trim 1..300", () => {
  for (const reason of ["", "   ", "\n\t"]) {
    assert.deepEqual(planReject({ status: "requested", reason }), {
      ok: false,
      code: "REFUND_REJECT_REASON_REQUIRED",
    });
  }
  assert.deepEqual(planReject({ status: "requested", reason: "x".repeat(301) }), {
    ok: false,
    code: "REFUND_REJECT_REASON_REQUIRED",
  });
  assert.equal(planReject({ status: "requested", reason: "x".repeat(300) }).ok, true);
});

test("exceedsPaid: bordes decimales igual / un centavo arriba / abajo", () => {
  const base = {
    itemActiveSumBob: "10.00",
    itemRefundableBob: "15.00",
  };
  assert.equal(exceedsPaid({ ...base, candidateBob: "4.99" }), false);
  assert.equal(exceedsPaid({ ...base, candidateBob: "5.00" }), false);
  assert.equal(exceedsPaid({ ...base, candidateBob: "5.01" }), true);

  const decimals = {
    itemActiveSumBob: "14.99",
    itemRefundableBob: "15.00",
  };
  assert.equal(exceedsPaid({ ...decimals, candidateBob: "0.01" }), false);
  assert.equal(exceedsPaid({ ...decimals, candidateBob: "0.02" }), true);
});

test("addDecimals: suma exacta sin float", () => {
  assert.equal(addDecimals("0.10", "0.20"), "0.30");
  assert.equal(addDecimals("999999999999.99", "0.01"), "1000000000000.00");
  assert.equal(addDecimals("0.00", "0.00"), "0.00");
});

test("isReleasedForRefund: tabla de decisión efectiva", () => {
  assert.equal(isReleasedForRefund({ latest: null }), false);
  for (const kind of ["approved", "delay_released"] as const) {
    assert.equal(isReleasedForRefund({ latest: { kind, outcome: null } }), true);
  }
  for (const kind of ["assessment", "skipped"] as const) {
    assert.equal(isReleasedForRefund({ latest: { kind, outcome: "normal" } }), true);
    assert.equal(isReleasedForRefund({ latest: { kind, outcome: "demora" } }), false);
    assert.equal(isReleasedForRefund({ latest: { kind, outcome: "retencion" } }), false);
    assert.equal(isReleasedForRefund({ latest: { kind, outcome: null } }), false);
  }
  const blocking: FraudDecisionKind[] = ["assessment_failed", "rejected"];
  for (const kind of blocking) {
    assert.equal(isReleasedForRefund({ latest: { kind, outcome: "normal" } }), false);
  }
});

/** LCG determinista: property-based sin dependencias nuevas. */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test("property: transición terminal es idempotente (f(f(x)) = f(x))", () => {
  let checked = 0;
  for (const status of STATUSES) {
    for (const destination of DESTINATIONS) {
      for (const orderHasUser of [true, false]) {
        const first = planApprove({ status, destination, orderHasUser });
        if (!first.ok) continue;
        const second = planApprove({
          status: first.next,
          destination,
          orderHasUser,
        });
        assert.equal(second.ok, false);
        checked++;
      }
    }
    const rejected = planReject({ status, reason: "motivo" });
    if (!rejected.ok) continue;
    const again = planReject({ status: rejected.next, reason: "motivo" });
    assert.equal(again.ok, false);
    checked++;
  }
  assert.ok(checked > 0);
});

test("property: exceedsPaid coincide con la suma entera en centavos", () => {
  const rand = lcg(20261210);
  for (let i = 0; i < 500; i++) {
    const active = BigInt(Math.floor(rand() * 1_000_000));
    const candidate = BigInt(Math.floor(rand() * 1_000_000));
    const cap = BigInt(Math.floor(rand() * 2_000_000));
    assert.equal(
      exceedsPaid({
        itemActiveSumBob: fromCents(active),
        candidateBob: fromCents(candidate),
        itemRefundableBob: fromCents(cap),
      }),
      active + candidate > cap,
    );
  }
});

test("toCents: decimales inválidos se rechazan en la frontera", () => {
  for (const bad of ["", "abc", "1,5", "1.234", "-1.00", "1.", " 1.00"]) {
    assert.throws(() => toCents(bad), /decimal inválido/);
  }
  assert.equal(toCents("0"), BigInt(0));
  assert.equal(toCents("0.5"), BigInt(50));
  assert.equal(toCents("12.34"), BigInt(1234));
});

test("fromCents: cero y negativos reconstruyen el decimal exacto", () => {
  assert.equal(fromCents(BigInt(0)), "0.00");
  assert.equal(fromCents(BigInt(7)), "0.07");
  assert.equal(fromCents(BigInt(-5)), "-0.05");
  assert.equal(fromCents(BigInt(-150)), "-1.50");
  assert.equal(fromCents(BigInt(-123456)), "-1234.56");
});

test("planReject: motivo ausente o no-string ⇒ REFUND_REJECT_REASON_REQUIRED", () => {
  assert.deepEqual(
    planReject({ status: "requested", reason: null as unknown as string }),
    { ok: false, code: "REFUND_REJECT_REASON_REQUIRED" },
  );
  assert.deepEqual(
    planReject({ status: "approved", reason: 42 as unknown as string }),
    { ok: false, code: "REFUND_REJECT_REASON_REQUIRED" },
  );
});
