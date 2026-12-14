/**
 * Matriz action → 401/403 (AC-SEC-9) + frontera del layout.
 * Estático: los módulos de actions importan `next/headers`, así que se verifica
 * la cobertura sin BD. Toda action pasa por `runAdminMutation`/`runAdminRead`:
 * sin sesión 401 (`UNAUTHENTICATED`), rol no-admin 403 (`FORBIDDEN`).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const SRC = new URL("../../src/", import.meta.url);
const ACTIONS_DIR = new URL("features/admin/actions/", SRC);

/** Toda action exportada de `features/admin/actions` (una entrada explícita por action). */
const AUTHZ_MATRIX: ReadonlySet<string> = new Set([
  "createProductAction", "updateProductAction", "deleteProductAction",
  "setProductCoverAction", "listProductsAction",
  "createVariantAction", "updateVariantAction", "listVariantsAction",
  "createCategoryAction", "updateCategoryAction", "deleteCategoryAction",
  "listCategoriesAction", "publishFxRateAction", "listFxRatesAction",
  "readFraudSettingsAction", "updateFraudSettingsAction", "listFraudQueueAction",
  "approveFraudHoldAction", "rejectFraudHoldAction", "listFraudBlockedListsAction",
  "addFraudBlockedIpAction", "removeFraudBlockedIpAction",
  "addFraudBlockedDomainAction", "removeFraudBlockedDomainAction",
  "updateSettingsAction", "readSettingsAction",
  "updateLowStockThresholdAction", "updateSupportContactAction",
  "updateDefaultCurrencyAction",
  "confirmQrBobPaymentAction",
  "requestPaymentConfigReauth",
  "savePaymentCredential",
  "signPaymentQrUpload",
  "attachPaymentQrVersion",
  "publishPaymentQrVersion",
  "rollbackPaymentQrVersion",
  "listPaymentQrVersions",
  "listPendingQrPaymentsAction",
  "listOrdersAction",
  "getOrderAction",
  "clearOrderAttentionAction",
  "listRefundQueueAction",
  "approveRefundToWalletAction", "approveRefundToOriginalMethodAction",
  "adminMarkRefundDoneAction", "rejectRefundAction",
  "importStockAction", "voidStockUnitAction",
  "listInventoryAction", "listStockUnitsAction",
  "listCustomersAction",
  "setCustomerStatusAction", "setCustomerResellerAction",
  "publishTemplateAction", "resetTemplateAction", "readVersionAction",
  "restoreTemplateVersionAction", "sendTestEmailAction",
  "listContentPagesAction", "readContentPageAction", "readContentPageHistoryAction",
  "createContentPageAction", "saveContentPageDraftAction", "publishContentPageAction",
  "unpublishContentPageAction", "restoreContentPageVersionAction",
  "signContentImageUploadAction",
  "getHomeEditorData", "searchHomeProducts", "saveHomeDraft",
  "publishHome", "restoreHomeVersion", "signHomeImageUpload",
]);

function exportedActionNames(): string[] {
  const names: string[] = [];
  for (const entry of readdirSync(ACTIONS_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const source = readFileSync(join(ACTIONS_DIR.pathname, entry.name), "utf8");
    for (const match of source.matchAll(/^export async function\s+(\w+)/gm)) {
      names.push(match[1]);
    }
  }
  return names.sort();
}

test("toda action exportada tiene entrada en la matriz 401/403", () => {
  const actions = exportedActionNames();
  assert.ok(actions.length > 0, "no se encontraron actions exportadas");
  assert.deepEqual(
    actions.filter((name) => !AUTHZ_MATRIX.has(name)),
    [],
    "action sin entrada en la matriz authz",
  );
  assert.deepEqual(
    [...AUTHZ_MATRIX].filter((name) => !actions.includes(name)),
    [],
    "entrada de matriz sin action exportada",
  );
});

test("el layout admin resuelve la sesión en servidor y no usa el mock", () => {
  const layout = readFileSync(new URL("app/(admin)/admin/layout.tsx", SRC), "utf8");
  assert.match(layout, /getSession/, "el layout debe llamar getSession");
  assert.doesNotMatch(layout, /adminMocks/, "el layout no puede leer el mock");
  assert.doesNotMatch(layout, /AdminGuard/, "el guard de cliente no protege el layout");
});

test("el shell admin cierra sesión con la server action real", () => {
  const shell = readFileSync(
    new URL("features/admin/components/admin-shell.tsx", SRC),
    "utf8",
  );
  assert.match(
    shell,
    /import\s*\{[^}]*\blogoutAction\b[^}]*\}\s*from\s*"@\/features\/auth-pages\/actions\/auth-actions"/,
    "admin-shell debe importar logoutAction de auth-pages/actions/auth-actions",
  );
  assert.match(shell, /await\s+logoutAction\(\)/, "el logout debe esperar la server action");
});
