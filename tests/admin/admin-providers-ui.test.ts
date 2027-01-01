/**
 * S3 — UI del detalle del ítem del proveedor: datos completos, vínculos,
 * pedidos reales con estado vacío explícito y acción "Ver detalle" en la tabla
 * del catálogo.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import type { ProviderVariantDetail } from "../../src/features/vemper/data/provider-variant-detail.ts";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const Module = require("node:module");
const React = require("react");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (
  request: string,
  parent: unknown,
  isMain: boolean,
  options?: unknown,
) {
  const target = request.startsWith("@/") ? resolve(root, "src", request.slice(2)) : request;
  return originalResolveFilename.call(this, target, parent, isMain, options);
};

const originalLoad = Module._load;
Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === "server-only") return {};
  if (request === "@/features/account") {
    return {
      __esModule: true,
      BadgeCheckIcon: () => React.createElement("span", null, "check"),
      BadgeXIcon: () => React.createElement("span", null, "x"),
      StatusBadge: ({ label }: { label: string }) => React.createElement("span", null, label),
    };
  }
  if (request === "@/features/admin") {
    return {
      __esModule: true,
      AdminDrawer: ({
        open,
        title,
        children,
        testId,
      }: {
        open: boolean;
        title: string;
        children: React.ReactNode;
        testId?: string;
      }) =>
        open
          ? React.createElement(
              "div",
              { "data-testid": testId ?? "drawer", role: "dialog", "aria-label": title },
              React.createElement("h2", null, title),
              children,
            )
          : null,
    };
  }
  if (request === "@/features/admin/components/admin-estado-badge") {
    return {
      __esModule: true,
      ORDER_STATUS_LABEL: {
        pending_payment: "Pendiente de pago",
        paid: "Pagado",
        fulfilling: "En entrega",
        completed: "Completado",
        expired: "Expirado",
        cancelled: "Cancelado",
      },
    };
  }
  if (request.endsWith("/actions/get-provider-variant-detail")) {
    return {
      __esModule: true,
      getProviderVariantDetailAction: async () => ({
        ok: true,
        data: null,
      }),
    };
  }
  if (request === "./admin-provider-card") {
    return {
      __esModule: true,
      formatDateTime: (iso: string) => `F(${iso})`,
      money: (amount: string, currency: string) => `${currency} ${amount}`,
    };
  }
  if (request === "./provider-detail-copy") {
    return {
      __esModule: true,
      validationReasonCopy: (code: string) => (code === "COST_MISSING" ? "Falta el costo" : code),
      actionErrorMessage: (code: string) => `Error: ${code}`,
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const compileHook = (
  mod: { _compile: (code: string, filename: string) => void },
  filename: string,
) => {
  const source = readFileSync(filename, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
    fileName: filename,
  });
  mod._compile(outputText, filename);
};
Module._extensions[".ts"] = compileHook;
Module._extensions[".tsx"] = compileHook;

const { renderToStaticMarkup } = require("react-dom/server");
const { ProviderVariantDetailContent } = require(
  "../../src/features/vemper/components/provider-variant-detail-drawer.tsx",
);

const BASE_DETAIL: ProviderVariantDetail = {
  item: {
    id: "0190a000-0000-7000-8000-000000000001",
    provider: "hexz",
    externalPriceId: "price_1",
    externalProductId: "product_1",
    externalTitle: "Plan Uno",
    externalName: "plan uno",
    cost: "5.0000",
    costSourceAmount: "5.0000",
    costSourceCurrency: "USD",
    stock: 7,
    isActive: true,
    missingSince: null,
    categoryExternalIds: ["cat_1"],
    categories: [{ externalId: "cat_1", name: "Juegos" }],
    validationStatus: "invalid",
    validationReasons: [{ code: "COST_MISSING", field: "cost" }],
    validatedAt: "2026-12-31T10:00:00+00:00",
  },
  linkedProducts: [
    {
      productId: "0190a000-0000-7000-8000-000000000002",
      productTitle: "Producto Local",
      variantId: "0190a000-0000-7000-8000-000000000003",
      variantName: "Variante A",
      fulfillmentType: "provider_code",
      isEnabled: true,
    },
  ],
  orders: [
    {
      orderId: "0190a000-0000-7000-8000-000000000010",
      publicCode: "PX-NEW",
      status: "completed",
      createdAt: "2026-12-02T10:00:00+00:00",
      quantity: 2,
      productTitle: "Producto Local",
      variantName: "Variante A",
    },
    {
      orderId: "0190a000-0000-7000-8000-000000000011",
      publicCode: "PX-OLD",
      status: "paid",
      createdAt: "2026-12-01T10:00:00+00:00",
      quantity: 1,
      productTitle: "Producto Local",
      variantName: "Variante A",
    },
  ],
  ordersLimit: 20,
  hasMoreOrders: false,
};

function render(detail: ProviderVariantDetail, credits = false): string {
  return renderToStaticMarkup(
    React.createElement(ProviderVariantDetailContent, { detail, credits }),
  );
}

test("S3: el detalle muestra título, ids, categorías, stock, costo, validación y faltante", () => {
  const html = render({
    ...BASE_DETAIL,
    item: {
      ...BASE_DETAIL.item,
      missingSince: "2026-12-31T12:00:00+00:00",
      validationStatus: "invalid",
    },
  });
  assert.match(html, /Plan Uno/);
  assert.match(html, /ID externo: price_1/);
  assert.match(html, /Producto: product_1/);
  assert.match(html, /Juegos/);
  assert.match(html, /Stock/);
  assert.match(html, />7</);
  assert.match(html, /USD 5\.0000/);
  assert.match(html, /Inválido/);
  assert.match(html, /Falta el costo/);
  assert.match(html, /Faltante desde F\(2026-12-31T12:00:00\+00:00\)/);
  assert.match(html, /Productos locales vinculados/);
  assert.match(html, /Producto Local · Variante A/);
  assert.match(html, /provider_code/);
});

test("S3: pedidos con código público, estado, fecha y cantidad, más reciente primero", () => {
  const html = render(BASE_DETAIL);
  assert.match(html, /Pedidos con este producto/);
  assert.match(html, /PX-NEW/);
  assert.match(html, /Completado/);
  assert.match(html, /F\(2026-12-02T10:00:00\+00:00\)/);
  assert.match(html, />2</);
  assert.match(html, /PX-OLD/);
  assert.match(html, /Pagado/);
  assert.match(html, />1</);
  assert.ok(html.indexOf("PX-NEW") < html.indexOf("PX-OLD"), "orden recibido del servidor");
  assert.equal(html.includes("pedidos más recientes"), false);
});

test("S3: sin vínculo local muestra vacío explícito y no lista pedidos", () => {
  const html = render({
    ...BASE_DETAIL,
    linkedProducts: [],
    orders: [],
  });
  assert.match(html, /Este ítem no está vinculado a ningún producto local/);
  assert.match(html, /Sin vínculo local: no hay pedidos para mostrar/);
  assert.equal(html.includes("provider-detail-orders-table"), false);
  assert.equal(html.includes("PX-NEW"), false);
});

test("S3: con vínculo pero sin pedidos muestra el vacío de pedidos", () => {
  const html = render({
    ...BASE_DETAIL,
    orders: [],
  });
  assert.match(html, /Todavía no hay pedidos con este producto/);
  assert.equal(html.includes("Sin vínculo local"), false);
  assert.equal(html.includes("provider-detail-orders-table"), false);
});

test("S3: pedidos truncados avisan que se muestran los más recientes", () => {
  const html = render({
    ...BASE_DETAIL,
    orders: [BASE_DETAIL.orders[0]],
    hasMoreOrders: true,
  });
  assert.match(html, /Mostrando los 1 pedidos más recientes/);
});

test("S3: proveedor de créditos muestra Plan y datos de créditos", () => {
  const html = render(
    {
      ...BASE_DETAIL,
      item: {
        ...BASE_DETAIL.item,
        externalProductId: "plan_cred_9",
        costSourceCurrency: "CREDITS",
        validationStatus: "valid",
      },
    },
    true,
  );
  assert.match(html, /Plan/);
  assert.match(html, /plan_cred_9/);
  assert.match(html, /Válido/);
  assert.match(html, /CREDITS 5\.0000/);
});

test("S3: la tabla del catálogo ofrece Ver detalle y abre el drawer bajo demanda", () => {
  const catalog = readFileSync(
    "src/features/vemper/components/provider-catalog-panel.tsx",
    "utf8",
  );
  assert.match(catalog, /Ver detalle/);
  assert.match(catalog, /aria-label=\{`Ver detalle de /);
  assert.match(catalog, /useState<ProviderCatalogItem \| null>\(null\)/);
  assert.match(catalog, /<ProviderVariantDetailDrawer/);
  assert.match(catalog, /provider=\{account\.provider\}/);
  assert.match(catalog, /onClose=\{\(\) => setDetailItem\(null\)\}/);

  const drawer = readFileSync(
    "src/features/vemper/components/provider-variant-detail-drawer.tsx",
    "utf8",
  );
  assert.match(drawer, /getProviderVariantDetailAction/);
  assert.match(drawer, /provider,\s*providerVariantId: itemId/);
  assert.match(drawer, /testId="provider-variant-detail-drawer"/);
});
