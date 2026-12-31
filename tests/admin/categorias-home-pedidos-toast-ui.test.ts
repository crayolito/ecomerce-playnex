import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  deliveryOriginFor,
  groupOrderItemsByOrigin,
} from "../../src/features/admin/lib/order-delivery-groups.ts";

const read = (path: string): string => readFileSync(path, "utf8");

test("S1/S2/S3: /admin/categorias con toggles Activa/Home, origen y sin Archivar", () => {
  const view = read("src/features/admin/components/admin-categories-view.tsx");
  const tableStart = view.indexOf("Categorías del catálogo");
  const tableEnd = view.indexOf("</table>", tableStart);
  const table = tableStart >= 0 && tableEnd > tableStart ? view.slice(tableStart, tableEnd) : "";

  assert.ok(table.length > 0);
  assert.match(table, /Categoría y proveedor/);
  assert.doesNotMatch(table, />Posición</);
  assert.doesNotMatch(table, /Archivar/);
  assert.match(view, /function StatusPill/);
  assert.match(view, /toggleStatus/);
  assert.match(view, /toggleHomeFeatured/);
  assert.match(view, /isHomeFeatured/);
  assert.match(view, /originLabel/);
  assert.match(view, /Sin dato/);
  assert.match(view, /aria-pressed/);
  assert.doesNotMatch(view, /Archivar/);
  assert.doesNotMatch(view, /deleteCategoryAction/);

  const manager = read("src/features/admin/components/admin-category-manager.tsx");
  assert.doesNotMatch(manager, /Archivar/);
  assert.doesNotMatch(manager, /deleteCategoryAction/);

  const actions = read("src/features/admin/actions/category-actions.ts");
  assert.doesNotMatch(actions, /deleteCategoryAction/);
});

test("S2: home operativo muestra destacadas sin tope de 6 y sin exigir productos", () => {
  const source = read("src/features/shop-home/data/home-operational.ts");
  assert.match(source, /c\.is_home_featured/);
  assert.doesNotMatch(source, /CATEGORY_TILE_LIMIT/);
  assert.match(
    source,
    /c\.status = 'active' AND c\.is_home_featured\s+ORDER BY c\.position, lower\(c\.name\), c\.id/,
  );
});

test("S5: agrupado mixto Admin/Proveedor por fulfillment type", () => {
  assert.equal(deliveryOriginFor("manual_chat"), "admin");
  assert.equal(deliveryOriginFor("own_stock"), "admin");
  assert.equal(deliveryOriginFor("provider_code"), "provider");
  assert.equal(deliveryOriginFor("provider_topup"), "provider");

  const items = [
    { id: "a", fulfillmentType: "manual_chat" },
    { id: "b", fulfillmentType: "own_stock" },
    { id: "c", fulfillmentType: "provider_code" },
    { id: "d", fulfillmentType: "provider_topup" },
  ];
  const grouped = groupOrderItemsByOrigin(items);
  assert.deepEqual(grouped.admin.map((item) => item.id), ["a", "b"]);
  assert.deepEqual(grouped.provider.map((item) => item.id), ["c", "d"]);
});

test("S5: tabla de pedidos compacta con modal centrado y detalle con fulfillment/provider", () => {
  const table = read("src/features/admin/components/admin-orders-table.tsx");
  assert.doesNotMatch(table, /row\.deliveryItems\.map/);
  assert.match(table, /Ver \/ Entregar/);
  assert.match(table, /function AdminOrderDeliveryModal/);
  assert.match(table, /admin-order-delivery-modal/);
  assert.match(table, /delivery-group-/);
  assert.match(table, /groupOrderItemsByOrigin/);
  assert.match(table, /AdminDeliveryActions/);
  assert.match(table, /Escape/);

  const detail = read("src/features/admin/data/order-detail.ts");
  assert.match(detail, /fulfillmentType/);
  assert.match(detail, /provider_variants/);
  assert.match(detail, /THEN prv\.provider/);

  const dto = read("src/features/admin/application/get-order.ts");
  assert.match(dto, /fulfillmentType/);
  assert.match(dto, /provider: string \| null/);
});

test("S6: toast alineado, barra de duración y pausa por hover/focus", () => {
  const context = read("src/components/toast/toast-context.tsx");
  assert.match(context, /pause/);
  assert.match(context, /resume/);
  assert.match(context, /remaining/);

  const viewport = read("src/components/toast/toast-viewport.tsx");
  assert.match(viewport, /onPointerEnter/);
  assert.match(viewport, /onPointerLeave/);
  assert.match(viewport, /onFocusCapture/);
  assert.match(viewport, /onBlurCapture/);
  assert.match(viewport, /items-center gap-2\.5/);
  assert.match(viewport, /data-testid="toast-progress"/);
  assert.match(viewport, /animationPlayState/);
  assert.match(viewport, /pns-toast-progress/);

  const css = read("src/app/globals.css");
  assert.match(css, /@keyframes pns-toast-progress/);
});
