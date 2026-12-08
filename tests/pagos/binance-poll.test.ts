/**
 * U6 — poll backup sin credenciales no escanea; match helper reutilizado.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { pollPendingBinancePayments } from "../../src/features/payments/lib/binance-poll.ts";

test("poll sin env → scanned 0 (no stub PAID)", async () => {
  const fakeDb = {
    query: async () => {
      throw new Error("no debe consultar BD sin config");
    },
  };
  const result = await pollPendingBinancePayments({
    db: fakeDb as never,
    env: {},
  });
  assert.deepEqual(result, { scanned: 0, confirmed: 0, skipped: 0 });
});
