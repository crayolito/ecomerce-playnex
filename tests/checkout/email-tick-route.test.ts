/**
 * AC-RE-1 — tick interno del outbox de correo: Bearer timing-safe, 401 tipado
 * y consumo de la cola `email / pagos.refund_state` con el pool real.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../../src/app/api/internal/jobs/email-tick/route.ts";

function request(authorization?: string): Request {
  return new Request("http://localhost/api/internal/jobs/email-tick", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

test("email-tick: sin Bearer devuelve 401 INTERNAL_TICK_UNAUTHORIZED", async () => {
  process.env.CRON_SECRET = "super-secret";
  const res = await POST(request());
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_TICK_UNAUTHORIZED");
  assert.equal(JSON.stringify(body).includes("super-secret"), false);
});

test("email-tick: Bearer incorrecto → 401; sin CRON_SECRET en el servidor → 503 (D-5)", async () => {
  process.env.CRON_SECRET = "super-secret";
  delete process.env.CRON_SECRET_PREVIOUS;
  const wrong = await POST(request("Bearer nope"));
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).code, "INTERNAL_TICK_UNAUTHORIZED");

  delete process.env.CRON_SECRET;
  const missing = await POST(request("Bearer super-secret"));
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).code, "INTERNAL_TICK_NOT_CONFIGURED");
});

test("email-tick: Bearer válido pasa el gate de auth (no 401)", async () => {
  process.env.CRON_SECRET = "super-secret";
  // El tick real corre contra el pool de app; acá sólo se verifica que la auth
  // no lo corta. El comportamiento del worker está cubierto en
  // `refund-state-email.test.ts`.
  const res = await POST(request("Bearer super-secret"));
  assert.notEqual(res.status, 401);
  const body = await res.json();
  assert.notEqual(body.code, "INTERNAL_TICK_UNAUTHORIZED");
});
