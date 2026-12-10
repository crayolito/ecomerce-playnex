/**
 * Frontera de authz de las lecturas admin (AC-SEC-1, AC-PROC-1).
 * `runAdminRead` es el mismo orquestador que usan las Server Actions admin:
 * sin sesión ⇒ UNAUTHENTICATED; rol no admin ⇒ FORBIDDEN; admin ⇒ lee.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { runAdminRead, type AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SecurityEvent } from "../../src/lib/log/security-event.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

// Pool sin conexión: el caso autorizado usa una lectura que no toca la BD.
const pool = new pg.Pool({ max: 1 });

function fakeDeps(session: SessionDTO | null) {
  const events: SecurityEvent[] = [];
  const deps: AdminDeps = {
    getSession: async () => session,
    getIp: async () => null,
    pool,
    invalidate: () => {},
    securitySink: (event) => events.push(event),
  };
  return { deps, events };
}

test("sin sesión ⇒ UNAUTHENTICATED y no ejecuta la lectura", async () => {
  const { deps, events } = fakeDeps(null);
  let reads = 0;
  const result = await runAdminRead(deps, "admin.inventory.list", async () => {
    reads += 1;
    return ["fila"];
  });

  assert.ok(!result.ok);
  assert.equal(result.error.code, "UNAUTHENTICATED");
  assert.equal(reads, 0);
  assert.deepEqual(events.map((e) => e.event), ["authn_missing"]);
});

test("rol customer ⇒ FORBIDDEN y no ejecuta la lectura", async () => {
  const { deps, events } = fakeDeps({ userId: "u-1", role: "customer" });
  let reads = 0;
  const result = await runAdminRead(deps, "admin.inventory.list", async () => {
    reads += 1;
    return ["fila"];
  });

  assert.ok(!result.ok);
  assert.equal(result.error.code, "FORBIDDEN");
  assert.equal(reads, 0);
  assert.deepEqual(events.map((e) => e.event), ["authz_denied"]);
});

test("rol reseller ⇒ FORBIDDEN (solo admin)", async () => {
  const { deps } = fakeDeps({ userId: "u-2", role: "reseller" });
  const result = await runAdminRead(deps, "admin.inventory.list", async () => ["fila"]);

  assert.ok(!result.ok);
  assert.equal(result.error.code, "FORBIDDEN");
});

test("rol admin ⇒ ok:true y ejecuta la lectura", async () => {
  const { deps } = fakeDeps({ userId: "admin-1", role: "admin" });
  let readExecuted = 0;
  const result = await runAdminRead(deps, "admin.inventory.list", async () => {
    readExecuted += 1;
    return ["fila"];
  });

  assert.ok(result.ok);
  assert.deepEqual(result.data, ["fila"]);
  assert.equal(readExecuted, 1);
});
