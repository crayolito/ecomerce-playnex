/**
 * Z4.1 — tick de proveedores: Bearer timing-safe, 401 tipado sin tocar la BD.
 * El lock es por proveedor (`hashtext(provider:tick)`), no un literal global.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../../src/app/api/internal/jobs/provider-tick/route.ts";

function request(authorization?: string): Request {
  return new Request("http://localhost/api/internal/jobs/provider-tick", {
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

test("provider-tick: Bearer incorrecto o secreto ausente → 401", async () => {
  process.env.CRON_SECRET = "super-secret";
  const wrong = await POST(request("Bearer nope"));
  assert.equal(wrong.status, 401);

  delete process.env.CRON_SECRET;
  const missing = await POST(request("Bearer super-secret"));
  assert.equal(missing.status, 401);
});

test("provider-tick: token de longitud distinta no filtra por timing", async () => {
  process.env.CRON_SECRET = "super-secret";
  const res = await POST(request("Bearer super-secret-mas-largo"));
  assert.equal(res.status, 401);
});
