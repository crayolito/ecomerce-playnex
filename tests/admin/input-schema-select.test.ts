import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseInputSchema,
  type InputSchemaFieldV1,
} from "../../src/features/product-detail/lib/input-schema.ts";
import {
  INPUT_FIELD_TYPES,
  inputFieldDraftOf,
  inputSchemaClientError,
  inputSchemaDraftFromFields,
  normalizedInputSchema,
} from "../../src/features/admin/lib/admin-product-draft.ts";
import { loadComponent, React, renderToHtml } from "../home-editable/render-helper.mjs";

const { AdminVariantInputFields } = loadComponent(
  "src/features/admin/components/admin-variant-input-fields.tsx",
);
const { RequiredFieldsForm } = loadComponent(
  "src/features/product-detail/components/required-fields-form.tsx",
);

const selectField = {
  key: "region",
  label: "Región",
  required: true,
  type: "select",
  options: [
    { value: " latam ", label: " Latinoamérica " },
    { value: "eu", label: "Europa" },
  ],
};

test("input_schema v1 select: acepta opciones, las recorta y conserva el tipo", () => {
  const parsed = parseInputSchema([selectField]);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.fields[0].type, "select");
  assert.deepEqual(parsed.fields[0].options, [
    { value: "latam", label: "Latinoamérica" },
    { value: "eu", label: "Europa" },
  ]);
});

test("input_schema v1 select: rechaza select sin opciones válidas, duplicadas, no-select con options y más de 100", () => {
  const invalid: unknown[] = [
    [{ key: "region", label: "Región", required: true, type: "select" }],
    [{ key: "region", label: "Región", required: true, type: "select", options: [] }],
    [
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        options: [{ value: " ", label: "A" }],
      },
    ],
    [
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        options: [{ value: "a", label: " " }],
      },
    ],
    [
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        options: [
          { value: "a", label: "A" },
          { value: " a ", label: "B" },
        ],
      },
    ],
    [
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        options: [{ value: "a", label: "A", extra: 1 }],
      },
    ],
    [
      {
        key: "region",
        label: "Región",
        required: false,
        type: "text",
        options: [{ value: "a", label: "A" }],
      },
    ],
    [
      {
        key: "region",
        label: "Región",
        required: false,
        options: [{ value: "a", label: "A" }],
      },
    ],
    [
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        options: Array.from({ length: 101 }, (_, index) => ({
          value: `v${index}`,
          label: `Opción ${index}`,
        })),
      },
    ],
  ];
  for (const raw of invalid) {
    assert.equal(parseInputSchema(raw).ok, false, JSON.stringify(raw));
  }
});

test("input_schema v1: lo guardado sin options ni select sigue siendo válido", () => {
  const parsed = parseInputSchema([{ key: "uid", label: "ID", required: true }]);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.fields[0].type, "text");
  assert.equal("options" in parsed.fields[0], false);
});

test("draft admin select: roundtrip, normalización, validación cliente y tipo Selección", () => {
  const field: InputSchemaFieldV1 = {
    key: "region",
    label: "Región",
    required: true,
    type: "select",
    options: [{ value: "latam", label: "Latinoamérica" }],
  };
  const draft = inputFieldDraftOf(field);
  assert.equal(draft.type, "select");
  assert.deepEqual(draft.options, [{ value: "latam", label: "Latinoamérica" }]);
  assert.deepEqual(inputSchemaDraftFromFields([field]), [draft]);

  assert.deepEqual(
    normalizedInputSchema([
      {
        ...draft,
        options: [{ value: " latam ", label: " Latinoamérica " }],
      },
    ]),
    [
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        options: [{ value: "latam", label: "Latinoamérica" }],
      },
    ],
  );

  assert.deepEqual(
    normalizedInputSchema([
      {
        key: "uid",
        label: "ID",
        required: true,
        type: "text",
        placeholder: "",
        options: [{ value: "a", label: "A" }],
      },
    ]),
    [{ key: "uid", label: "ID", required: true, type: "text" }],
  );

  assert.match(
    inputSchemaClientError([
      { key: "region", label: "Región", required: true, type: "select", placeholder: "", options: [] },
    ]) ?? "",
    /opci/i,
  );
  assert.match(
    inputSchemaClientError([
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        placeholder: "",
        options: [{ value: "", label: "A" }],
      },
    ]) ?? "",
    /opci/i,
  );
  assert.match(
    inputSchemaClientError([
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        placeholder: "",
        options: [
          { value: "a", label: "A" },
          { value: "a", label: "B" },
        ],
      },
    ]) ?? "",
    /opci/i,
  );
  assert.equal(
    inputSchemaClientError([
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        placeholder: "",
        options: [{ value: "a", label: "A" }],
      },
    ]),
    null,
  );
  assert.ok(INPUT_FIELD_TYPES.some((option) => option.value === "select" && option.label === "Selección"));
});

test("admin: campo select muestra editor de opciones con agregar y quitar", () => {
  const html = renderToHtml(
    React.createElement(AdminVariantInputFields, {
      fields: [
        {
          key: "region",
          label: "Región",
          required: true,
          type: "select",
          placeholder: "",
          options: [{ value: "latam", label: "Latinoamérica" }],
        },
      ],
      onChange: () => {},
      idPrefix: "vf",
      allowNumber: true,
    }),
  );
  assert.match(html, /Selección/);
  assert.match(html, /value="latam"/);
  assert.match(html, /value="Latinoamérica"/);
  assert.match(html, /Agregar opción/);
  assert.match(html, /Quitar opción 1/);
});

test("PDP: campo select renderiza <select> con opciones y opción vacía solo si es opcional", () => {
  const requiredHtml = renderToHtml(
    React.createElement(RequiredFieldsForm, {
      fields: [
        {
          id: "region",
          label: "Región",
          required: true,
          inputType: "select",
          options: [
            { value: "latam", label: "Latinoamérica" },
            { value: "eu", label: "Europa" },
          ],
        },
      ],
      values: { region: "eu" },
      touched: {},
      onChange: () => {},
      onBlur: () => {},
    }),
  );
  assert.match(requiredHtml, /<select/);
  assert.match(requiredHtml, /name="region"/);
  assert.match(requiredHtml, /value="latam"/);
  assert.match(requiredHtml, /Latinoamérica/);
  assert.equal(/<option value="">/.test(requiredHtml), false);

  const optionalHtml = renderToHtml(
    React.createElement(RequiredFieldsForm, {
      fields: [
        {
          id: "region",
          label: "Región",
          required: false,
          inputType: "select",
          options: [{ value: "eu", label: "Europa" }],
        },
      ],
      values: {},
      touched: {},
      onChange: () => {},
      onBlur: () => {},
    }),
  );
  assert.match(optionalHtml, /<select/);
  assert.match(optionalHtml, /<option value=""/);
  assert.match(optionalHtml, /Europa/);
});
