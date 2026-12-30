/**
 * S6 — dispatch del cliente HTTP y del WorkClient por `provider` de la cuenta,
 * nunca por la moneda de costo. Sin red: sin credenciales `*_*` en el entorno,
 * cada cliente falla cerrado con `kind: "config"` y jamás toca `fetch`.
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
  "CENTRALONE_API_KEY",
  "CENTRALONE_API_BASE_URL",
  "HEXZ_API_KEY",
  "HEXZ_API_BASE_URL",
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

test("zonamovie → cliente ZonaMovie (planes/créditos), no Central One/Hexz", () => {
  const saved = clearProviderEnv();
  try {
    const client = providerSyncClient(
      { provider: "zonamovie", costCurrency: "CREDITS" },
      "corr-dispatch-1",
      () => {},
    );
    const z = client as { plans?: unknown; credits?: unknown; getBalance?: unknown; listCatalog?: unknown };
    assert.equal(typeof z.plans, "function");
    assert.equal(typeof z.credits, "function");
    assert.equal(z.getBalance, undefined);
    assert.equal(z.listCatalog, undefined);
  } finally {
    restoreEnv(saved);
  }
});

for (const provider of ["centralone", "hexz"] as const) {
  test(`${provider} → cliente por orden (saldo/catálogo), no ZonaMovie`, () => {
    const saved = clearProviderEnv();
    try {
      const client = providerSyncClient(
        { provider, costCurrency: "USD" },
        `corr-dispatch-${provider}`,
        () => {},
      );
      const api = client as { getBalance?: unknown; listCatalog?: unknown; plans?: unknown; credits?: unknown };
      assert.equal(typeof api.getBalance, "function");
      assert.equal(typeof api.listCatalog, "function");
      assert.equal(api.plans, undefined);
      assert.equal(api.credits, undefined);
    } finally {
      restoreEnv(saved);
    }
  });
}

test("el dispatch manda el provider aunque la moneda contradiga (no despacha por moneda)", () => {
  const saved = clearProviderEnv();
  try {
    const fakeDb = { query: async () => ({ rows: [], rowCount: 0 }) };
    const creditsButCentral = providerWorkClient(
      { provider: "centralone", costCurrency: "CREDITS" },
      "corr-work-central",
      fakeDb as never,
    );
    const usdButHexz = providerWorkClient(
      { provider: "hexz", costCurrency: "CREDITS" },
      "corr-work-hexz",
      fakeDb as never,
    );
    const usdButZona = providerWorkClient(
      { provider: "zonamovie", costCurrency: "USD" },
      "corr-work-zona",
      fakeDb as never,
    );
    assert.equal(creditsButCentral.kind, "centralone");
    assert.equal(usdButHexz.kind, "hexz");
    assert.equal(usdButZona.kind, "zonamovie");
  } finally {
    restoreEnv(saved);
  }
});

test("sin credenciales los clientes fallan cerrado (config) sin red", async () => {
  const saved = clearProviderEnv();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("fetch no debe llamarse con config ausente");
  }) as typeof fetch;
  try {
    const credits = providerSyncClient(
      { provider: "zonamovie", costCurrency: "CREDITS" },
      "corr-dispatch-3",
      () => {},
    );
    const central = providerSyncClient(
      { provider: "centralone", costCurrency: "USD" },
      "corr-dispatch-4",
      () => {},
    );
    const hexz = providerSyncClient(
      { provider: "hexz", costCurrency: "USD" },
      "corr-dispatch-5",
      () => {},
    );

    const creditsCall = await (credits as Extract<SyncClient, { credits: unknown }>).credits();
    assert.equal(creditsCall.ok, false);
    assert.equal(!creditsCall.ok && creditsCall.kind, "config");

    for (const client of [central, hexz]) {
      const call = await (client as Extract<SyncClient, { getBalance: unknown }>).getBalance();
      assert.equal(call.ok, false);
      assert.equal(!call.ok && call.kind, "config");
    }
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(saved);
  }
});
