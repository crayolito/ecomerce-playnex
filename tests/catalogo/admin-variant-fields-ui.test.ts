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
    slots: { clientBob: { mode: "manual", amount: "15.00" }, clientUsd: null, resellerBob: null, resellerUsd: null },
    inputSchema: [],
    updatedAt: "2026-12-16T12:00:00.000Z",
    ...overrides,
  };
}

test("campos requeridos: máximo espeja INPUT_SCHEMA_MAX_FIELDS", () => {
  assert.equal(VARIANT_INPUT_FIELDS_MAX, INPUT_SCHEMA_MAX_FIELDS);
  assert.equal(VARIANT_INPUT_FIELDS_MAX, 10);
});

test("draft de variante: mapea inputSchema v1 guardado y conserva el resto de los slots", () => {
  const fields: InputSchemaFieldV1[] = [
    { key: "player_id", label: "ID de jugador", required: true, type: "text", placeholder: "Ej: 123456" },
    { key: "amount", label: "Monto", required: true, type: "number" },
    { key: "nota", label: "Nota", required: false, type: "textarea" },
  ];
  const draft = variantDraftFromRow(variantRow({ inputSchema: fields }));
  assert.deepEqual(draft.inputSchema, [
    { key: "player_id", label: "ID de jugador", required: true, type: "text", placeholder: "Ej: 123456" },
    { key: "amount", label: "Monto", required: true, type: "number", placeholder: "" },
    { key: "nota", label: "Nota", required: false, type: "textarea", placeholder: "" },
  ]);
  assert.equal(draft.name, "Recarga 100 WC");
  assert.equal(draft.fulfillmentType, "manual_chat");
  assert.equal(draft.stockQuantity, "5");
  assert.deepEqual(draft.slots.clientBob, { mode: "manual", amount: "15.00", marginPct: "" });
  assert.deepEqual(draft.slots.clientUsd, { mode: "none", amount: "", marginPct: "" });
});

test("payload de variante: normaliza inputSchema, omite placeholder vacío y mantiene el arreglo vacío", () => {
  const draft = emptyVariantDraft();
  draft.name = "  Recarga 100 WC  ";
  draft.fulfillmentType = "manual_chat";
  draft.isEnabled = true;
  draft.costAmount = " 10.0000 ";
  draft.costCurrency = "BOB";
  draft.stockQuantity = " 12 ";
  draft.slots.clientBob = { mode: "manual", amount: " 15.00 ", marginPct: "" };
  draft.inputSchema = [
    { key: " player_id ", label: " ID de jugador ", required: true, type: "text", placeholder: "  Ej: 123456  " },
    { key: "server", label: "Servidor", required: false, type: "text", placeholder: "   " },
  ];

  const built = buildVariantPayload(draft);
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.payload.name, "Recarga 100 WC");
  assert.equal(built.payload.fulfillmentType, "manual_chat");
  assert.equal(built.payload.stockQuantity, 12);
  assert.deepEqual(built.payload.slots, { clientBob: { mode: "manual", amount: "15.00" } });
  assert.deepEqual(built.payload.inputSchema, [
    { key: "player_id", label: "ID de jugador", required: true, type: "text", placeholder: "Ej: 123456" },
    { key: "server", label: "Servidor", required: false, type: "text" },
  ]);

  const noFields = buildVariantPayload(emptyVariantDraft());
  assert.equal(noFields.ok, true);
  if (!noFields.ok) return;
  assert.deepEqual(noFields.payload.inputSchema, []);
  assert.equal(noFields.payload.costAmount, null);
  assert.equal(noFields.payload.costCurrency, null);
  assert.equal("slots" in noFields.payload, false);
  assert.equal("stockQuantity" in noFields.payload, false);
});

test("payload de variante: costo y moneda van juntos; inputSchema inválido se informa en cliente", () => {
  const draft = emptyVariantDraft();
  draft.costAmount = "10";
  assert.deepEqual(buildVariantPayload(draft), { ok: false, message: "Costo y moneda van juntos o ambos vacíos." });

  const clean = emptyVariantDraft();
  clean.inputSchema = [{ key: "Bad Key", label: "ID", required: true, type: "text", placeholder: "" }];
  assert.match(inputSchemaClientError(clean.inputSchema) ?? "", /minúsculas/);
  assert.equal(buildVariantPayload(clean).ok, false);

  const duplicate = emptyVariantDraft();
  duplicate.inputSchema = [
    { key: "uid", label: "ID", required: true, type: "text", placeholder: "" },
    { key: "uid", label: "Otro ID", required: false, type: "text", placeholder: "" },
  ];
  assert.match(inputSchemaClientError(duplicate.inputSchema) ?? "", /repetir/);

  const emptyKey = emptyVariantDraft();
  emptyKey.inputSchema = [{ key: "", label: "ID", required: true, type: "text", placeholder: "" }];
  assert.match(inputSchemaClientError(emptyKey.inputSchema) ?? "", /clave y etiqueta/);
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
    updatedAt: "2026-12-16T12:00:00.000Z",
  });
  assert.equal(productRowFromCreatedData({ id: 1 }, { categoryName: null }), null);
});

test("payload manual_chat: stock vacío es null; own_stock no envía stockQuantity", () => {
  const manual = emptyVariantDraft();
  manual.name = "Manual";
  manual.fulfillmentType = "manual_chat";
  manual.stockQuantity = "";
  const builtManual = buildVariantPayload(manual);
  assert.equal(builtManual.ok, true);
  if (!builtManual.ok) return;
  assert.equal(builtManual.payload.stockQuantity, null);

  const bad = emptyVariantDraft();
  bad.name = "Manual";
  bad.fulfillmentType = "manual_chat";
  bad.stockQuantity = "-1";
  assert.equal(buildVariantPayload(bad).ok, false);

  const own = emptyVariantDraft();
  own.name = "Own";
  own.fulfillmentType = "own_stock";
  own.stockQuantity = "9";
  const builtOwn = buildVariantPayload(own);
  assert.equal(builtOwn.ok, true);
  if (!builtOwn.ok) return;
  assert.equal("stockQuantity" in builtOwn.payload, false);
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

test("drawer y variantes: alta queda en Variantes y el editor de campos se usa en el formulario", () => {
  const drawer = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
  assert.match(drawer, /productRowFromCreatedData/);
  assert.match(drawer, /setTab\("variants"\)/);
  assert.match(drawer, /onCreated/);
  assert.match(drawer, /useUnsavedChangesGuard/);
  assert.match(drawer, /AdminUnsavedChangesGuard/);
  assert.match(drawer, /beforeClose/);

  const variants = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");
  assert.match(variants, /AdminVariantInputFields/);
  assert.match(variants, /buildVariantPayload/);
  assert.match(variants, /inputSchema/);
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
  assert.match(variants, /disabled=\{pending \|\| isProviderEditing\}/);
  assert.match(variants, /editing\.provider === "vemper"/);
});
