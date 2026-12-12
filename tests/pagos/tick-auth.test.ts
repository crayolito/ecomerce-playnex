/**
 * Gate único de los ticks internos: comparación timing-safe y Bearer.
 * Prueba el módulo real (`src/lib/auth/cron-auth.ts`), no una copia.
 * El contrato de rotación y el 503 viven en `tests/ops/cron-secret.test.ts`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { requireCronBearer, secretsEqual } from "../../src/lib/auth/cron-auth.ts";

function request(authorization?: string): Request {
  return new Request("http://localhost/api/internal/jobs/email-tick", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

test("CRON_SECRET: igual → true; distinto/largo distinto → false", () => {
  assert.equal(secretsEqual("abc", "abc"), true);
  assert.equal(secretsEqual("abc", "abd"), false);
  assert.equal(secretsEqual("abc", "ab"), false);
  assert.equal(secretsEqual("", "x"), false);
});

test("requireCronBearer: sin secreto configurado es misconfig del servidor (503)", async () => {
  delete process.env.CRON_SECRET;
  delete process.env.CRON_SECRET_PREVIOUS;
  const res = requireCronBearer(request("Bearer cualquier-cosa"), "/x");
  assert.ok(res);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "INTERNAL_TICK_NOT_CONFIGURED");
});

test("requireCronBearer: sin header o con token incorrecto → 401 sin filtrar el secreto", async () => {
  process.env.CRON_SECRET = "super-secret";
  delete process.env.CRON_SECRET_PREVIOUS;
  for (const header of [undefined, "Bearer nope", "Basic super-secret", "Bearer "]) {
    const res = requireCronBearer(request(header), "/x");
    assert.ok(res, String(header));
    assert.equal(res.status, 401, String(header));
    const body = await res.json();
    assert.equal(body.code, "INTERNAL_TICK_UNAUTHORIZED", String(header));
    assert.equal(JSON.stringify(body).includes("super-secret"), false);
  }
});

test("requireCronBearer: token correcto → null (sigue el handler) y el 401 es uno solo", async () => {
  process.env.CRON_SECRET = "super-secret";
  delete process.env.CRON_SECRET_PREVIOUS;
  assert.equal(requireCronBearer(request("Bearer super-secret"), "/x"), null);

  const res = requireCronBearer(request("Bearer nope"), "/x");
  assert.ok(res);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, "INTERNAL_TICK_UNAUTHORIZED");
});
