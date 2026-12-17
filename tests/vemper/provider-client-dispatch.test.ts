/**
 * S2/S5 — dispatch del cliente HTTP por moneda de costo de la cuenta.
 * Sin red: sin credenciales `ZONAMOVIE_*` / `VEMPER_*` en el entorno, cada
 * cliente falla cerrado con `kind: "config"` y jamás toca `fetch`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  providerSyncClient,
  providerWorkClient,
  type SyncClient,
} from "../../src/features/vemper/application/provider-client.ts";

const ENV_KEYS = [
  "ZONAMOVIE_API_KEY",
  "ZONAMOVIE_API_BASE_URL",
  "VEMPER_API_KEY",
  "VEMPER_SECRET_KEY",
  "VEMPER_API_BASE_URL",
] as const;

function clearProviderEnv(): Record<string, string | undefined> {
  const saved: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  return saved;
}

function restoreEnv(saved: Record<string, string | undefined>): void {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
}

test("CREDITS → cliente ZonaMovie (planes/créditos), no Vemper", () => {
  const saved = clearProviderEnv();
  try {
    const client = providerSyncClient({ costCurrency: "CREDITS" }, "corr-dispatch-1", () => {});
    const z = client as { plans?: unknown; credits?: unknown; getBalance?: unknown };
    assert.equal(typeof z.plans, "function");
    assert.equal(typeof z.credits, "function");
    assert.equal(z.getBalance, undefined);
  } finally {
    restoreEnv(saved);
  }
});

test("USD → cliente Vemper (saldo/productos/categorías), no ZonaMovie", () => {
  const saved = clearProviderEnv();
  try {
    const client = providerSyncClient({ costCurrency: "USD" }, "corr-dispatch-2", () => {});
    const v = client as { getBalance?: unknown; listProducts?: unknown; plans?: unknown };
    assert.equal(typeof v.getBalance, "function");
    assert.equal(typeof v.listProducts, "function");
    assert.equal(v.plans, undefined);
  } finally {
    restoreEnv(saved);
  }
});

test("sin credenciales ambos clientes fallan cerrado (config) sin red", async () => {
  const saved = clearProviderEnv();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("fetch no debe llamarse con config ausente");
  }) as typeof fetch;
  try {
    const credits = providerSyncClient({ costCurrency: "CREDITS" }, "corr-dispatch-3", () => {});
    const usd = providerSyncClient({ costCurrency: "USD" }, "corr-dispatch-4", () => {});

    const creditsCall = await (credits as Extract<SyncClient, { credits: unknown }>).credits();
    assert.equal(creditsCall.ok, false);
    assert.equal(!creditsCall.ok && creditsCall.kind, "config");

    const usdCall = await (usd as Extract<SyncClient, { getBalance: unknown }>).getBalance();
    assert.equal(usdCall.ok, false);
    assert.equal(!usdCall.ok && usdCall.kind, "config");

    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(saved);
  }
});

test("providerWorkClient despacha el work client por moneda", () => {
  const saved = clearProviderEnv();
  try {
    const fakeDb = { query: async () => ({ rows: [], rowCount: 0 }) };
    const credits = providerWorkClient(
      { costCurrency: "CREDITS" },
      "corr-work-1",
      fakeDb as never,
    );
    const usd = providerWorkClient(
      { costCurrency: "USD" },
      "corr-work-2",
      fakeDb as never,
    );
    assert.equal(credits.kind, "zonamovie");
    assert.equal(usd.kind, "vemper");
  } finally {
    restoreEnv(saved);
  }
});
