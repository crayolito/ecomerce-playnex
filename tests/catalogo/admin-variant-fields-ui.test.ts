import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  INPUT_SCHEMA_MAX_FIELDS,
  type InputSchemaFieldV1,
} from "../../src/features/product-detail/lib/input-schema.ts";
import type { VariantRowDTO } from "../../src/features/admin/data/catalog-admin-ops.ts";
import {
  VARIANT_INPUT_FIELDS_MAX,
  buildVariantPayload,
  emptyVariantDraft,
  inputSchemaClientError,
  productRowFromCreatedData,
  variantDraftFromRow,
} from "../../src/features/admin/lib/admin-product-draft.ts";
import { loadComponent, React, renderToHtml } from "../home-editable/render-helper.mjs";

const { AdminVariantInputFields } = loadComponent(
  "src/features/admin/components/admin-variant-input-fields.tsx",
);
const { AdminPricingFields } = loadComponent("src/features/admin/components/admin-pricing-fields.tsx");
const { AdminAccountRowsField, AdminCodeLinesField } = loadComponent(
  "src/features/admin/components/admin-import-modal.tsx",
);
const { RequiredFieldsForm } = loadComponent(
  "src/features/product-detail/components/required-fields-form.tsx",
);

function variantRow(overrides: Partial<VariantRowDTO> = {}): VariantRowDTO {
  return {
    id: "v1",
    productId: "p1",
    name: "Recarga 100 WC",
    fulfillmentType: "manual_chat",
    isEnabled: true,
    position: 0,
    isProvider: false,
    provider: null,
    costAmount: "10.0000",
    costCurrency: "BOB",
    stockQuantity: 5,
    availableUnits: null,
    providerStock: null,
    pricing: { baseMode: "manual", baseUsd: "15.00", markups: { boliviaClient: "0", boliviaReseller: "0", foreignClient: "0", foreignReseller: "0" } },
    inputSchema: [],
    updatedAt: "2026-12-16T12:00:00.000Z",
    ...overrides,
  };
}

test("campos requeridos: máximo espeja INPUT_SCHEMA_MAX_FIELDS", () => {
  assert.equal(VARIANT_INPUT_FIELDS_MAX, INPUT_SCHEMA_MAX_FIELDS);
  assert.equal(VARIANT_INPUT_FIELDS_MAX, 10);
});

test("draft de variante: solo datos propios de la variante (sin fulfillmentType/costCurrency/inputSchema legados)", () => {
  const fields: InputSchemaFieldV1[] = [
    { key: "player_id", label: "ID de jugador", required: true, type: "text", placeholder: "Ej: 123456" },
  ];
  const draft = variantDraftFromRow(variantRow({ inputSchema: fields }));
  assert.equal(draft.name, "Recarga 100 WC");
  assert.equal(draft.isEnabled, true);
  assert.equal(draft.stockQuantity, "5");
  assert.deepEqual(draft.pricing, { syncedCost: false, baseUsd: "15.00", markups: { boliviaClient: "0", boliviaReseller: "0", foreignClient: "0", foreignReseller: "0" } });
  assert.equal("fulfillmentType" in draft, false);
  assert.equal("inputSchema" in draft, false);
  assert.equal("costAmount" in draft, false);
  assert.equal("costCurrency" in draft, false);
});

test("payload de variante: costo base, recargos, stock opcional y sin campos legados", () => {
  const draft = emptyVariantDraft();
  draft.name = "  Recarga 100 WC  ";
  draft.isEnabled = true;
  draft.stockQuantity = " 12 ";
  draft.pricing.baseUsd = " 15.00 ";
  draft.pricing.markups.boliviaReseller = " 25 ";

  const built = buildVariantPayload(draft, { withStockQuantity: true });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.payload.name, "Recarga 100 WC");
  assert.equal(built.payload.isEnabled, true);
  assert.equal("costAmount" in built.payload, false);
  assert.equal("costCurrency" in built.payload, false);
  assert.equal(built.payload.stockQuantity, 12);
  assert.deepEqual(built.payload.pricing, { baseUsd: "15.00", markups: { boliviaClient: "", boliviaReseller: "25", foreignClient: "", foreignReseller: "" } });
  assert.equal("fulfillmentType" in built.payload, false);
  assert.equal("inputSchema" in built.payload, false);

  const pricedOnly = emptyVariantDraft();
  pricedOnly.pricing.baseUsd = "10";
  const noFields = buildVariantPayload(pricedOnly);
  assert.equal(noFields.ok, true);
  if (!noFields.ok) return;
  assert.equal(noFields.payload.isEnabled, false);
  assert.equal("slots" in noFields.payload, false);
  assert.equal("stockQuantity" in noFields.payload, false);
});

test("proveedor: el costo sincronizado se muestra y nunca se envía", () => {
  const markups = { boliviaClient: "10", boliviaReseller: "0", foreignClient: "0", foreignReseller: "0" };
  const provider = { isProvider: true, provider: "centralone", costAmount: "4.0000", costCurrency: "USD" as const };
  const tied = variantDraftFromRow(variantRow({ ...provider, pricing: { baseMode: "derived", baseUsd: "4.00", markups } }));
  // An older fixed base is not the cost: the form shows the synced one.
  const fixed = variantDraftFromRow(variantRow({ ...provider, pricing: { baseMode: "manual", baseUsd: "15.00", markups } }));
  for (const draft of [tied, fixed]) {
    assert.deepEqual([draft.pricing.syncedCost, draft.pricing.baseUsd], [true, "4.0000"]);
    const built = buildVariantPayload(draft);
    assert.ok(built.ok);
    assert.deepEqual(built.payload.pricing, { baseMode: "derived", markups });
    const kept = buildVariantPayload(draft, { keepPricing: true });
    assert.ok(kept.ok);
    assert.equal("pricing" in kept.payload, false, "renaming never rewrites the price");
  }
  const unknown = variantDraftFromRow(variantRow({ ...provider, costAmount: null, costCurrency: null, pricing: null }));
  assert.equal(buildVariantPayload(unknown).ok, false);
});

test("payload de variante: costo base inválido o vacío y stock numérico inválido se informan en cliente", () => {
  const draft = emptyVariantDraft();
  draft.name = "Variante";
  for (const baseUsd of ["", "abc", "0", "-1", "1.234"]) {
    draft.pricing.baseUsd = baseUsd;
    const built = buildVariantPayload(draft);
    assert.equal(built.ok, false, baseUsd);
    if (!built.ok) assert.match(built.message, /Costo base obligatorio/);
  }

  const badStock = emptyVariantDraft();
  badStock.name = "Manual";
  badStock.pricing.baseUsd = "10";
  badStock.stockQuantity = "-1";
  assert.equal(buildVariantPayload(badStock, { withStockQuantity: true }).ok, false);
});

test("campos del comprador a nivel producto: inputSchemaClientError valida el esquema del producto", () => {
  const badKey = [{ key: "Bad Key", label: "ID", required: true, type: "text" as const, placeholder: "" }];
  assert.match(inputSchemaClientError(badKey) ?? "", /minúsculas/);

  const duplicate = [
    { key: "uid", label: "ID", required: true, type: "text" as const, placeholder: "" },
    { key: "uid", label: "Otro ID", required: false, type: "text" as const, placeholder: "" },
  ];
  assert.match(inputSchemaClientError(duplicate) ?? "", /repetir/);

  const emptyKey = [{ key: "", label: "ID", required: true, type: "text" as const, placeholder: "" }];
  assert.match(inputSchemaClientError(emptyKey) ?? "", /clave y etiqueta/);

  assert.equal(
    inputSchemaClientError([
      { key: "player_id", label: "ID de jugador", required: true, type: "text", placeholder: "Ej: 123456" },
    ]),
    null,
  );
});

test("producto creado: la fila del servidor se mapea al DTO editable del drawer", () => {
  const row = productRowFromCreatedData(
    {
      id: "p1",
      category_id: "c1",
      title: "Recargas",
      slug: "recargas",
      description: "Texto",
      description_html: "<p>Texto</p>",
      requirements: null,
      instructions: "Enviar",
      is_featured: true,
      position: 3,
      status: "hidden",
      manual_fulfillment_type: null,
    },
    { categoryName: "Juegos", now: "2026-12-16T12:00:00.000Z" },
  );
  assert.deepEqual(row, {
    id: "p1",
    title: "Recargas",
    slug: "recargas",
    status: "hidden",
    manualFulfillmentType: null,
    categoryId: "c1",
    categoryName: "Juegos",
    categoryIds: ["c1"],
    categories: [],
    coverCategoryId: "c1",
    inputSchema: [],
    provider: null,
    buyerFieldsMode: "none",
    isFeatured: true,
    position: 3,
    description: "Texto",
    descriptionHtml: "<p>Texto</p>",
    requirements: null,
    requirementsHtml: null,
    requirementsTitle: null,
    instructions: "Enviar",
    instructionsHtml: null,
    instructionsTitle: null,
    variantCount: 0,
    stockAvailable: null,
    coverSrc: null,
    productImageSrc: null,
    updatedAt: "2026-12-16T12:00:00.000Z",
  });
  assert.equal(productRowFromCreatedData({ id: 1 }, { categoryName: null }), null);

  const withOptions = productRowFromCreatedData(
    {
      id: "p2",
      category_id: null,
      title: "Recarga",
      slug: "recarga",
      status: "hidden",
      is_featured: false,
      position: 0,
      manual_fulfillment_type: "manual_topup",
    },
    {
      categoryName: "Recargas",
      categoryIds: ["c1", "c2"],
      categories: [
        { id: "c1", name: "Recargas", slug: "recargas", imageUrl: "https://example.test/c1.jpg" },
        { id: "c2", name: "Gaming", slug: "gaming", imageUrl: null },
      ],
      coverCategoryId: "c2",
      inputSchema: [{ key: "player_id", label: "ID de jugador", required: true, type: "text" }],
      provider: null,
      now: "2026-12-16T12:00:00.000Z",
    },
  );
  assert.ok(withOptions);
  assert.deepEqual(withOptions.categoryIds, ["c1", "c2"]);
  assert.equal(withOptions.categoryId, "c1");
  assert.equal(withOptions.coverCategoryId, "c2");
  assert.equal(withOptions.buyerFieldsMode, "manual_topup");
  assert.equal(withOptions.inputSchema.length, 1);
});

test("editor de campos requeridos: estados vacío, campos y tope de 10", () => {
  const empty = renderToHtml(
    React.createElement(AdminVariantInputFields, {
      fields: [],
      onChange: () => {},
      idPrefix: "vf",
    }),
  );
  assert.match(empty, /Campos que debe completar el comprador/);
  assert.match(empty, /Sin campos requeridos/);
  assert.match(empty, /Agregar campo/);
  assert.equal(/Quitar campo/.test(empty), false);

  const html = renderToHtml(
    React.createElement(AdminVariantInputFields, {
      fields: [
        { key: "player_id", label: "ID de jugador", required: true, type: "text", placeholder: "Ej: 123456" },
      ],
      onChange: () => {},
      idPrefix: "vf",
      allowNumber: true,
    }),
  );
  assert.match(html, /value="player_id"/);
  assert.match(html, /value="ID de jugador"/);
  assert.match(html, /value="Ej: 123456"/);
  assert.match(html, /Obligatorio/);
  assert.match(html, /Quitar campo 1/);
  assert.match(html, /<select/);
  assert.match(html, /Texto largo/);
  assert.match(html, /Número/);
  assert.match(html, /1\/10/);

  const providerHtml = renderToHtml(
    React.createElement(AdminVariantInputFields, {
      fields: [
        { key: "player_id", label: "ID de jugador", required: true, type: "text", placeholder: "" },
      ],
      onChange: () => {},
      idPrefix: "provider-vf",
    }),
  );
  assert.doesNotMatch(providerHtml, /Número/);

  const full = renderToHtml(
    React.createElement(AdminVariantInputFields, {
      fields: Array.from({ length: 10 }, (_, i) => ({
        key: `field_${i}`,
        label: `Campo ${i}`,
        required: i === 0,
        type: "text" as const,
        placeholder: "",
      })),
      onChange: () => {},
      idPrefix: "vf",
    }),
  );
  assert.match(full, /<button[^>]*disabled=""[^>]*>Agregar campo/);
});

test("PDP: un campo numérico usa un input nativo number", () => {
  const html = renderToHtml(
    React.createElement(RequiredFieldsForm, {
      fields: [
        { id: "amount", label: "Monto", required: true, inputType: "number" },
      ],
      values: { amount: "12.5" },
      touched: {},
      onChange: () => {},
      onBlur: () => {},
    }),
  );
  assert.match(html, /<input[^>]*type="number"/);
  assert.match(html, /for="field-amount"/);
});

test("drawer y variantes: campos del comprador en el producto, no en el formulario de variante", () => {
  const drawer = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
  assert.match(drawer, /productRowFromCreatedData/);
  assert.match(drawer, /setTab\("variants"\)/);
  assert.match(drawer, /onCreated/);
  assert.match(drawer, /useUnsavedChangesGuard/);
  assert.match(drawer, /AdminUnsavedChangesGuard/);
  assert.match(drawer, /beforeClose/);
  assert.match(drawer, /AdminVariantInputFields/);
  assert.match(drawer, /buyerFieldsMode/);
  assert.match(drawer, /inputSchema/);

  const variants = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");
  assert.doesNotMatch(variants, /AdminVariantInputFields/);
  assert.doesNotMatch(variants, /inputSchema/);
  assert.match(variants, /buildVariantPayload/);
  assert.match(variants, /stockQuantity/);
  assert.match(variants, /AdminStockUnitsModal/);
  assert.match(variants, /AdminImportModal/);
});

test("variantes proveedor: edición disponible, sin link ni badge duplicado, y datos derivados bloqueados", () => {
  const variants = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");
  assert.doesNotMatch(variants, /Ver en Proveedores/);
  assert.doesNotMatch(
    variants,
    /rounded-full border border-action bg-bg px-2 py-0\.5 text-xs font-medium text-action-text">Proveedor/,
  );
  assert.match(variants, /onClick=\{\(\) => openEdit\(variant\)\}/);
  const pricing = readFileSync("src/features/admin/components/admin-pricing-fields.tsx", "utf8");
  assert.match(pricing, /readOnly=\{value\.syncedCost\}/);
  assert.match(variants, /const isProviderEditing = editing !== null && editing !== "new" && editing\.isProvider/);
});

test("precio en pantalla: un solo costo base, cuatro % y el final calculado", () => {
  const markups = { boliviaClient: "10", boliviaReseller: "", foreignClient: "20.5", foreignReseller: "2" };
  const render = (syncedCost: boolean, baseUsd: string) =>
    renderToHtml(
      React.createElement(AdminPricingFields, {
        value: { syncedCost, baseUsd, markups },
        onChange: () => {},
        usdToBobRate: "10",
        disabled: false,
        testIdPrefix: "p",
      }),
    );
  const admin = render(false, "100");
  assert.equal(admin.match(/<input/g)?.length, 5, "one cost base plus four percentages");
  assert.equal(admin.match(/<select/g), null);
  assert.match(admin, /Costo base \(USD\)/);
  assert.doesNotMatch(admin, /readonly/i);
  for (const final of ["110.00", "100.00", "120.50", "102.00"]) assert.ok(admin.includes(`US$ ${final}`), final);

  const provider = render(true, "4.0000");
  assert.match(provider, /<input[^>]*readonly[^>]*value="4\.0000"|<input[^>]*value="4\.0000"[^>]*readonly/i);
  assert.match(provider, /lo actualiza el proveedor/);
  assert.match(render(false, ""), /Cargá el costo base/);
});

test("credenciales en pantalla: cuentas por fila y códigos por línea con su conteo", () => {
  const accounts = renderToHtml(
    React.createElement(AdminAccountRowsField, {
      rows: [{ correo: "a@test.local", contrasena: "x" }, { correo: "b@test.local", contrasena: "" }],
      onChange: () => {},
      disabled: false,
    }),
  );
  assert.equal(accounts.match(/<input/g)?.length, 4);
  assert.match(accounts, /Completá correo y contraseña/);
  const codes = renderToHtml(
    React.createElement(AdminCodeLinesField, { value: "A-1\n\nA-2", onChange: () => {}, disabled: false }),
  );
  assert.match(codes, /<textarea/);
  assert.match(codes.replace(/<!-- -->/g, ""), /= 2 códigos/);
});
