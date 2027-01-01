/**
 * S5 — server-side legal gate: order creation rejects before touching orders or
 * payments when Terms and/or Privacy are not published.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CONFIG_MISSING } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { assertPublishedLegalContract } from "../../src/features/checkout/lib/legal-contract-server.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function fakeDb(rows: Array<{ slug: string; title: string }>) {
  return {
    query: async () => ({ rows, rowCount: rows.length }),
  } as unknown as Parameters<typeof assertPublishedLegalContract>[0];
}

test("S5: crea pedido solo con Términos y Privacidad publicados", async () => {
  await assert.doesNotReject(
    assertPublishedLegalContract(
      fakeDb([
        { slug: "privacidad", title: "Privacidad" },
        { slug: "terminos", title: "Términos" },
      ]),
    ),
  );
});

for (const rows of [
  [],
  [{ slug: "terminos", title: "Términos" }],
  [{ slug: "privacidad", title: "Privacidad" }],
]) {
  test(`S5: rechaza con CONFIG_MISSING si falta contrato (${rows.length} publicados)`, async () => {
    await assert.rejects(
      assertPublishedLegalContract(fakeDb(rows)),
      (error: unknown) =>
        error instanceof BusinessError && error.code === CONFIG_MISSING,
    );
  });
}

test("S5: POST /api/orders llama al guard legal antes de createOrder", () => {
  const route = readFileSync(join(root, "src/app/api/orders/route.ts"), "utf8");
  const guardAt = route.indexOf("await assertPublishedLegalContract(pool)");
  const createAt = route.indexOf("const data = await createOrder(");
  assert.ok(guardAt >= 0, "falta el guard legal en POST /api/orders");
  assert.ok(createAt > guardAt, "el guard legal debe correr antes de createOrder");
});
