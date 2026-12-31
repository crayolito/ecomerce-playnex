import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation";
import {
  publishHome,
  restoreHomeVersion,
  saveHomeDraft,
  searchHomeProducts,
  getHomeEditorData,
  getHomePromoProductIds,
  toggleHomePromoProduct,
} from "../../src/features/admin/data/home";
import {
  FORBIDDEN,
  HOME_INVALID,
  UNAUTHENTICATED,
} from "../../src/lib/errors/codes";
import type { SessionDTO } from "../../src/lib/session/types";

function guardedDeps(session: SessionDTO | null): AdminDeps {
  const touch = async () => {
    throw new Error("DB no debe tocarse para authz/validación");
  };
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.30",
    pool: { connect: touch as never, query: touch as never },
    invalidate: () => {},
    securitySink: () => {},
  };
}

test("T-21 actions: authz 401/403 sin escritura y 422 con fields sin internals", async () => {
  for (const session of [null, { userId: randomUUID(), role: "customer" }, { userId: randomUUID(), role: "reseller" }] as const) {
    const deps = guardedDeps(session);
    const expected = session ? FORBIDDEN : UNAUTHENTICATED;
    const results = await Promise.all([
      getHomeEditorData(deps),
      searchHomeProducts(deps, { q: "gift", limit: 10 }),
      saveHomeDraft(deps, { content: {}, revision: 1 }),
      publishHome(deps, { revision: 1 }),
      restoreHomeVersion(deps, { version: 1, revision: 1 }),
      toggleHomePromoProduct(deps, { productId: randomUUID(), featured: true }),
      getHomePromoProductIds(deps),
    ]);
    for (const result of results) {
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, expected);
        assert.equal(typeof result.error.correlationId, "string");
        assert.deepEqual(Object.keys(result.error).sort(), ["code", "correlationId"]);
      }
    }
  }

  const admin = guardedDeps({ userId: randomUUID(), role: "admin" });
  for (const result of [
    await searchHomeProducts(admin, { q: "a", limit: 10 }),
    await saveHomeDraft(admin, { content: {}, revision: 0 }),
    await publishHome(admin, { revision: 0 }),
    await restoreHomeVersion(admin, { version: 0, revision: "x" }),
  ]) {
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error.code, HOME_INVALID);
      assert.ok(result.error.fields && Object.keys(result.error.fields).length > 0);
      assert.equal(JSON.stringify(result.error).includes("jsonb"), false);
      assert.equal("stack" in result.error, false);
    }
  }
});

test("T-21 actions: server actions exportan las seis operaciones", () => {
  const src = readFileSync("src/features/admin/actions/home.ts", "utf8");
  assert.match(src, /^["']use server["'];/);
  for (const name of [
    "getHomeEditorData",
    "searchHomeProducts",
    "saveHomeDraft",
    "publishHome",
    "restoreHomeVersion",
    "signHomeImageUpload",
    "getHomePromoProductIds",
    "toggleHomePromoProduct",
  ]) {
    assert.match(src, new RegExp(`export async function ${name}\\(`));
  }
});
