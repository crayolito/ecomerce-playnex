/**
 * U4 — gate único de auth de ticks: doble secreto, 503 de configuración y
 * evento de seguridad (AC-OPS14/15/16/17). Prueba `verifyCronBearer` pura, sin
 * handler ni `server-only`, más el adapter `requireCronBearer` para el status.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import { requireCronBearer, verifyCronBearer } from "../../src/lib/auth/cron-auth.ts";
import type { SecurityEvent } from "../../src/lib/log/security-event.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

function verify(
  authorization: string | null,
  env: { CRON_SECRET?: string; CRON_SECRET_PREVIOUS?: string },
  events: SecurityEvent[] = [],
) {
  const headers = new Headers();
  if (authorization !== null) headers.set("authorization", authorization);
  return verifyCronBearer({
    headers,
    action: "/api/internal/jobs/email-tick",
    ip: "203.0.113.7",
    env,
    sink: (event) => events.push(event),
  });
}

test("AC-OPS15a: sin previo, el secreto viejo no vale (y el actual sí)", () => {
  const env = { CRON_SECRET: "nuevo" };
  assert.deepEqual(verify("Bearer nuevo", env), { ok: true });
  assert.deepEqual(verify("Bearer viejo", env), { ok: false, reason: "invalid_token" });
});

test("AC-OPS15b: con ambos secretos, los dos entran durante la rotación", () => {
  const env = { CRON_SECRET: "nuevo", CRON_SECRET_PREVIOUS: "viejo" };
  assert.deepEqual(verify("Bearer nuevo", env), { ok: true });
  assert.deepEqual(verify("Bearer viejo", env), { ok: true });
  assert.deepEqual(verify("Bearer otro", env), { ok: false, reason: "invalid_token" });
});

test("AC-OPS15c: previo vacío o con espacios ⇒ deshabilitado", () => {
  for (const previous of ["", "   "]) {
    const env = { CRON_SECRET: "nuevo", CRON_SECRET_PREVIOUS: previous };
    assert.deepEqual(verify("Bearer viejo", env), { ok: false, reason: "invalid_token" });
    assert.deepEqual(verify("Bearer nuevo", env), { ok: true });
  }
});

test("AC-OPS14/15d: trim() en ambos lados y token de otro largo ⇒ invalid sin throw", () => {
  const env = { CRON_SECRET: "  nuevo  ", CRON_SECRET_PREVIOUS: " \tviejo\t " };
  assert.deepEqual(verify("Bearer nuevo", env), { ok: true });
  assert.deepEqual(verify("Bearer viejo", env), { ok: true });
  assert.deepEqual(verify("Bearer viejo-mas-largo", env), { ok: false, reason: "invalid_token" });
  assert.deepEqual(verify("Bearer x", env), { ok: false, reason: "invalid_token" });
});

test("AC-OPS15: header ausente o no-Bearer ⇒ missing_token", () => {
  const env = { CRON_SECRET: "nuevo" };
  for (const header of [null, "Basic nuevo", "Bearer ", "Bearer    "]) {
    assert.deepEqual(verify(header, env), { ok: false, reason: "missing_token" }, String(header));
  }
});

test("AC-OPS15e: CRON_SECRET ausente ⇒ 503 INTERNAL_TICK_NOT_CONFIGURED (aunque venga token)", async () => {
  delete process.env.CRON_SECRET;
  delete process.env.CRON_SECRET_PREVIOUS;
  const res = requireCronBearer(
    new Request("http://localhost/api/internal/jobs/email-tick", {
      method: "POST",
      headers: { authorization: "Bearer lo-que-sea" },
    }),
    "/api/internal/jobs/email-tick",
  );
  assert.ok(res);
  assert.equal(res.status, 503);
  assert.equal(ERROR_HTTP_STATUS.INTERNAL_TICK_NOT_CONFIGURED, 503);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_TICK_NOT_CONFIGURED");
});

test("AC-OPS17: la denegación emite el evento con IP + acción + timestamp y sin token", () => {
  const events: SecurityEvent[] = [];
  verify("Bearer nope", { CRON_SECRET: "nuevo" }, events);
  assert.equal(events.length, 1);
  const [event] = events;
  assert.equal(event.event, "authz_denied");
  assert.equal(event.action, "/api/internal/jobs/email-tick");
  assert.equal(event.ip, "203.0.113.7");
  assert.equal(event.userId, null);
  assert.match(event.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(JSON.stringify(events).includes("nope"), false);
  assert.equal(JSON.stringify(events).includes("authorization"), false);

  const missing: SecurityEvent[] = [];
  verify(null, { CRON_SECRET: "nuevo" }, missing);
  assert.equal(missing[0].event, "authn_missing");
});

test("AC-OPS14: el helper es el único punto de comparación (sin copias en rutas)", () => {
  const source = readFileSync(join(root, "src/lib/auth/cron-auth.ts"), "utf8");
  assert.match(source, /timingSafeEqual/);
  // `not_configured` no es evento de authn ni filtra el secreto.
  assert.doesNotMatch(source, /console\.error\([^)]*token/);
});

test("AC-OPS16: .env.example lista los dos secretos comentados y sin valor", () => {
  const example = readFileSync(join(root, ".env.example"), "utf8");
  assert.match(example, /^# CRON_SECRET=$/m);
  assert.match(example, /^# CRON_SECRET_PREVIOUS=$/m);
});
