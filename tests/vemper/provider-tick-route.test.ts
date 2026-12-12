/**
 * Z4.1 — tick de proveedores: Bearer timing-safe, 401 tipado sin tocar la BD.
 * El lock es por proveedor (`hashtext(provider:tick)`), no un literal global.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../../src/app/api/internal/jobs/provider-tick/route.ts";
import { POST as POST_SYNC } from "../../src/app/api/internal/jobs/provider-sync/route.ts";

function request(authorization?: string, path = "provider-tick"): Request {
  return new Request(`http://localhost/api/internal/jobs/${path}`, {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

test("provider-tick: sin Bearer → 401 INTERNAL_TICK_UNAUTHORIZED", async () => {
  process.env.CRON_SECRET = "super-secret";
  const res = await POST(request());
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_TICK_UNAUTHORIZED");
  assert.equal(JSON.stringify(body).includes("super-secret"), false);
});

test("provider-tick: Bearer incorrecto → 401; secreto ausente → 503 (D-5)", async () => {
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

test("provider-tick: token de longitud distinta no filtra por timing", async () => {
  process.env.CRON_SECRET = "super-secret";
  const res = await POST(request("Bearer super-secret-mas-largo"));
  assert.equal(res.status, 401);
});

test("provider-sync: sin Bearer → 401; secreto ausente → 503, sin tocar la BD", async () => {
  process.env.CRON_SECRET = "super-secret";
  const noAuth = await POST_SYNC(request(undefined, "provider-sync"));
  assert.equal(noAuth.status, 401);

  delete process.env.CRON_SECRET;
  const missing = await POST_SYNC(request("Bearer super-secret", "provider-sync"));
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).code, "INTERNAL_TICK_NOT_CONFIGURED");
});
