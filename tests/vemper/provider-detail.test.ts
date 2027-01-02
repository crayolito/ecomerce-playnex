/**
 * AC-PAN-1..4 — pantalla del proveedor: normalización de filtros del query
 * string, marca de "sync vencido", copy en español y la lectura real contra la
 * BD de test (authz + proveedor inexistente). Los componentes se apoyan en
 * estas piezas puras; el render es server-first.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import {
  getProviderDetail,
  normalizeProviderFilters,
} from "../../src/features/vemper/application/admin-provider-detail.ts";
import { isSyncStale } from "../../src/features/vemper/lib/provider-stale.ts";
import {
  actionErrorMessage,
  importSummaryText,
  validationReasonCopy,
} from "../../src/features/vemper/components/provider-detail-copy.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function db(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

test("filtros: default seguro y query string laxo", () => {
  assert.deepEqual(normalizeProviderFilters({}), {
    tab: "resumen",
    categoryExternalId: null,
    search: null,
    minPrice: null,
    maxPrice: null,
    stock: "all",
    validation: "all",
    cursor: null,
    purchasePage: 1,
  });

  const parsed = normalizeProviderFilters({
    tab: "catalogo",
    category: "cat_a",
    q: " plan ",
    minPrice: "1.5",
    maxPrice: "10",
    stock: "out",
    validation: "invalid",
    cursor: "abc",
  });
  assert.equal(parsed.tab, "catalogo");
  assert.equal(parsed.categoryExternalId, "cat_a");
  assert.equal(parsed.search, "plan");
  assert.equal(parsed.minPrice, "1.5");
  assert.equal(parsed.stock, "out");
  assert.equal(parsed.validation, "invalid");
  assert.equal(parsed.purchasePage, 1);
  assert.equal(normalizeProviderFilters({ tab: "pedidos", page: "3" }).purchasePage, 3);
  assert.equal(normalizeProviderFilters({ tab: "fallos", page: "0" }).purchasePage, 1);
  assert.equal(normalizeProviderFilters({ tab: "rm -rf", page: "999999" }).tab, "resumen");

  const hostile = normalizeProviderFilters({
    tab: "rm -rf",
    minPrice: "1; drop table products",
    stock: "cualquiera",
    validation: "xx",
    q: ["real", "segundo"],
  });
  assert.equal(hostile.tab, "resumen");
  assert.equal(hostile.minPrice, null);
  assert.equal(hostile.stock, "all");
  assert.equal(hostile.validation, "all");
  assert.equal(hostile.search, "real");
});

test("sync vencido: sin corrida ok o vencida por intervalo × tolerancia", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  assert.equal(isSyncStale(null, 30, 3, now), true);
  assert.equal(isSyncStale("no-es-fecha", 30, 3, now), true);
  assert.equal(isSyncStale("2026-12-12T11:00:00Z", 30, 3, now), false);
  // Borde: exactamente intervalo × tolerancia NO es vencido; un minuto más sí.
  assert.equal(isSyncStale("2026-12-12T10:30:00Z", 30, 3, now), false);
  assert.equal(isSyncStale("2026-12-12T10:29:00Z", 30, 3, now), true);
});

test("copy: español + correlationId, sin detalle técnico", () => {
  const message = actionErrorMessage("PROVIDER_SYNC_COOLDOWN", "corr-123");
  assert.ok(message.includes("Esperá unos minutos"));
  assert.ok(message.includes("corr-123"));
  assert.equal(validationReasonCopy("COST_MISSING"), "Falta el costo");
  assert.equal(validationReasonCopy("CODIGO_NUEVO"), "CODIGO_NUEVO");

  const summary = importSummaryText({
    imported: [{ externalPriceId: "a" }],
    skipped: [
      { externalPriceId: "b", reason: "INVALID" },
      { externalPriceId: "c", reason: "INVALID" },
      { externalPriceId: "d", reason: "NOT_FOUND" },
    ],
  });
  assert.equal(summary, "Importados: 1 · Omitidos: 3 (INVALID ×2, NOT_FOUND ×1)");
});

let adminId = "";
async function adminDeps(role: SessionDTO["role"] = "admin"): Promise<AdminDeps> {
  const c = await db();
  if (!adminId) {
    adminId = randomUUID();
    await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
      adminId,
      `detail_${adminId.slice(0, 8)}@test.local`,
    ]);
  }
  const session: SessionDTO = {
    userId: adminId,
    email: `detail_${adminId.slice(0, 8)}@test.local`,
    role,
    emailVerified: true,
  } as SessionDTO;
  return {
    getSession: async () => session,
    getIp: async () => "127.0.0.1",
    pool: c,
    invalidate: () => undefined,
    securitySink: () => undefined,
  };
}

test("lectura: proveedor real con catálogo y filtros; inexistente ⇒ 404 de negocio", { skip: !hasDb }, async () => {
  const c = await db();
  const provider = `detail_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold,
        sync_interval_minutes, stale_after_intervals)
     VALUES ($1, 'Proveedor Test', true, 'USD', 25, 10, 30, 3)`,
    [provider],
  );
  await c.query(
    `INSERT INTO provider_variants
       (provider, external_price_id, external_title, currency, cost, stock, is_active,
        additional_fields, raw, cost_source_amount, cost_source_currency, validation_status,
        validation_reasons, validated_at, last_seen_at)
     VALUES ($1, 'p1', 'Plan Uno', 'USD', 5, 3, true, '{}', '{}', 5, 'USD', 'valid', '[]', now(), now())`,
    [provider],
  );

  const view = await getProviderDetail(await adminDeps(), provider, normalizeProviderFilters({ tab: "catalogo" }));
  assert.equal(view.ok, true);
  if (view.ok) {
    assert.equal(view.data.account.provider, provider);
    assert.equal(view.data.summary.total, 1);
    assert.equal(view.data.summary.valid, 1);
    assert.equal(view.data.catalog.items.length, 1);
    assert.equal(view.data.catalog.items[0]?.externalTitle, "Plan Uno");
    assert.equal(view.data.lastOkSyncAt, null);
    assert.deepEqual(view.data.linked, []);
    assert.ok(Array.isArray(view.data.localCategories));
  }

  const missing = await getProviderDetail(await adminDeps(), "no_existe_este", normalizeProviderFilters({}));
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.code, "PROVIDER_ACCOUNT_NOT_FOUND");
});

test("lectura: sesión no admin ⇒ FORBIDDEN (authz en servidor)", { skip: !hasDb }, async () => {
  const result = await getProviderDetail(await adminDeps("customer"), "centralone", normalizeProviderFilters({}));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "FORBIDDEN");
});
