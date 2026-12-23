/**
 * Validación CFG-7 (AC-CFG-7): cada control int/money rechaza fuera de rango con
 * `SETTINGS_INVALID`; habilitar con umbrales nulos/invertidos ⇒ 422. Se ejerce por
 * el adapter real (schema de Antifraude, sin duplicar reglas) sobre PG con ROLLBACK.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { fraudSettingsAdapter } from "../../src/features/admin/infra/fraud-settings-adapter.ts";
import {
  FRAUD_SETTINGS_FIELDS,
  type FraudSettingsField,
} from "../../src/features/admin/lib/fraud-settings-fields.ts";
import type {
  FraudSettingsDTO,
  FraudSettingsPatch,
} from "../../src/features/admin/ports/fraud-settings-port.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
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

async function seedAdmin(c: PoolClient): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [id, `admin-${id}@test.local`],
  );
  return id;
}

function patchOf<K extends keyof FraudSettingsDTO>(
  key: K,
  value: FraudSettingsDTO[K],
): FraudSettingsPatch {
  const patch: FraudSettingsPatch = {};
  patch[key] = value;
  return patch;
}

function outOfRange(field: FraudSettingsField): string | number {
  if (field.min !== undefined) {
    return field.kind === "money" ? String(field.min - 1) : field.min - 1;
  }
  if (field.max !== undefined) return field.max + 1;
  throw new Error(`${field.column} sin bounds`);
}

async function expectInvalid(work: Promise<unknown>): Promise<void> {
  let code: string | null = null;
  try {
    await work;
  } catch (error) {
    code = error instanceof BusinessError ? error.code : null;
  }
  assert.equal(code, "SETTINGS_INVALID");
  assert.equal(ERROR_HTTP_STATUS.SETTINGS_INVALID, 422);
}

test("cada control int/money rechaza fuera de rango", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const adminId = await seedAdmin(client);
    const bounded = FRAUD_SETTINGS_FIELDS.filter((field) => field.kind !== "switch");

    for (const field of bounded) {
      const patch = patchOf(field.key, outOfRange(field));
      await expectInvalid(fraudSettingsAdapter.updateFraudSettings(client, patch, adminId));
    }
  });
});

test("enabled=true con umbrales nulos o invertidos ⇒ SETTINGS_INVALID", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const adminId = await seedAdmin(client);

    await fraudSettingsAdapter.updateFraudSettings(
      client,
      { enabled: false, highValueThresholdUsd: null, manualReviewThresholdUsd: null },
      adminId,
    );
    await expectInvalid(
      fraudSettingsAdapter.updateFraudSettings(client, { enabled: true }, adminId),
    );

    const inverted = await fraudSettingsAdapter.updateFraudSettings(
      client,
      { highValueThresholdUsd: "500", manualReviewThresholdUsd: "100" },
      adminId,
    );
    assert.equal(Number(inverted.highValueThresholdUsd), 500);

    await expectInvalid(
      fraudSettingsAdapter.updateFraudSettings(client, { enabled: true }, adminId),
    );
  });
});

test("los switches aceptan booleanos y `enabled` habilita con umbrales válidos", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const adminId = await seedAdmin(client);
    const switches = ["blockIpEnabled", "blockDisposableEmailEnabled", "multiAccountEnabled", "fingerprintEnabled"] as const;

    for (const key of switches) {
      const current = await fraudSettingsAdapter.getFraudSettings(client);
      const updated = await fraudSettingsAdapter.updateFraudSettings(
        client,
        patchOf(key, !current[key]),
        adminId,
      );
      assert.equal(updated[key], !current[key]);
    }

    await fraudSettingsAdapter.updateFraudSettings(
      client,
      { highValueThresholdUsd: "500", manualReviewThresholdUsd: "2000" },
      adminId,
    );
    const enabled = await fraudSettingsAdapter.updateFraudSettings(
      client,
      { enabled: true },
      adminId,
    );
    assert.equal(enabled.enabled, true);
  });
});
