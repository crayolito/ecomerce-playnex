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
  "createProductAction", "updateProductAction",
  "setProductCoverAction", "selectProductProviderImageAction", "signProductCoverUploadAction",
  "importProductCoverFromUrlAction", "listProductsAction", "listProductProvidersAction", "getProductAction", "listProductProviderImagesAction",
  "createVariantAction", "updateVariantAction", "deleteVariantAction", "reorderVariantsAction", "listVariantsAction",
  "createCategoryAction", "updateCategoryAction",
  "listCategoriesAction", "listCategoryOptionsAction", "publishFxRateAction", "listFxRatesAction",
  "readFraudSettingsAction", "updateFraudSettingsAction", "listFraudQueueAction",
  "approveFraudHoldAction", "rejectFraudHoldAction",
  "listFraudTopupQueueAction", "approveFraudTopupAction", "rejectFraudTopupAction",
  "listFraudBlockedListsAction",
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
  "listLatePaymentsAction", "resolveLatePaymentAction",
  "listOrdersAction",
  "getOrderAction",
  "clearOrderAttentionAction",
  "createManualOrderAction",
  "searchManualOrderVariantsAction",
  "findManualOrderBuyersAction",
  "listRefundQueueAction",
  "approveRefundToWalletAction", "approveRefundToOriginalMethodAction",
  "adminMarkRefundDoneAction", "rejectRefundAction",
  "refundFailedItemToWalletAction",
  "refundOrderToWalletAction",
  "importStockAction", "voidStockUnitAction",
  "listInventoryAction", "listStockUnitsAction",
  "listCustomersAction",
  "setCustomerStatusAction", "setCustomerResellerAction", "adjustCustomerWalletAction",
  "publishTemplateAction", "resetTemplateAction", "readVersionAction",
  "restoreTemplateVersionAction", "sendTestEmailAction",
  "listContentPagesAction", "readContentPageAction", "readContentPageHistoryAction",
  "createContentPageAction", "saveContentPageDraftAction", "publishContentPageAction",
  "unpublishContentPageAction", "restoreContentPageVersionAction",
  "signContentImageUploadAction",
  "getHomeEditorData", "searchHomeProducts", "saveHomeDraft",
  "publishHome", "restoreHomeVersion", "signHomeImageUpload",
  "getHomePromoProductIds", "toggleHomePromoProduct",
  "publishSiteThemeAction", "restoreSiteThemeAction", "resetSiteThemeAction",
  "readSiteThemeAction", "listSiteThemeVersionsAction",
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
  assert.match(
    layout,
    /if \(!session\) redirect\("\/login\?next=\/admin"\)/,
    "sin sesión, /admin debe conservar el destino de retorno en el login",
  );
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

test("G4: /admin/tema tiene guard en servidor, force-dynamic y carga directa", () => {
  const page = readFileSync(
    new URL("app/(admin)/admin/tema/page.tsx", SRC),
    "utf8",
  );
  assert.match(page, /export const dynamic = "force-dynamic"/);
  assert.match(page, /await getSession\(\)/);
  assert.match(page, /if \(!session\) redirect\("\/login"\)/);
  assert.match(page, /if \(session\.role !== "admin"\) redirect\("\/"\)/);
  assert.match(page, /readSiteTheme\(deps, \{\}\)/);
  assert.match(page, /listSiteThemeVersions\(deps, \{ limit: 50 \}\)/);
  assert.match(page, /<AdminThemeView/);
  assert.match(page, /error\.code/);
  assert.match(page, /error\.correlationId/);
});

test("G4: layout admin fija paleta base sin leer el tema activo y nav apunta a /admin/tema", () => {
  const layout = readFileSync(
    new URL("app/(admin)/admin/layout.tsx", SRC),
    "utf8",
  );
  assert.match(layout, /from "@\/lib\/theme\/emission"/);
  assert.match(layout, /buildThemeStyle/);
  assert.match(layout, /DEFAULT_SNAPSHOT/);
  assert.match(layout, /style=\{buildThemeStyle\(DEFAULT_SNAPSHOT\)\}/);
  assert.doesNotMatch(layout, /lib\/theme\/read/);
  assert.doesNotMatch(layout, /getActiveTheme/);

  const sidebar = readFileSync(
    new URL("features/admin/components/admin-sidebar.tsx", SRC),
    "utf8",
  );
  assert.match(sidebar, /label: "Tema del sitio"/);
  assert.match(sidebar, /href: "\/admin\/tema"/);
  assert.match(sidebar, /AdminThemeIcon/);
  assert.doesNotMatch(sidebar, /lib\/theme\/read/);

  const icons = readFileSync(
    new URL("features/admin/components/admin-nav-icons.tsx", SRC),
    "utf8",
  );
  assert.match(icons, /export function AdminThemeIcon/);
  assert.doesNotMatch(icons, /lib\/theme\/read/);
});
