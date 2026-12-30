import assert from "node:assert/strict";
import { test } from "node:test";
import { INPUT_DATA_INVALID } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { validateCheckoutInputData } from "../../src/features/checkout/lib/validate-input-data.ts";

const schema = [
  {
    key: "region",
    label: "Región",
    required: true,
    type: "select",
    options: [
      { value: "latam", label: "Latinoamérica" },
      { value: "eu", label: "Europa" },
    ],
  },
  {
    key: "platform",
    label: "Plataforma",
    required: false,
    type: "select",
    options: [{ value: "ps5", label: "PS5" }],
  },
];

function rejectsWithFields(
  input: unknown,
  rawSchema: unknown,
  options?: { allowNumber?: boolean; validateFormat?: boolean },
) {
  let error: BusinessError | undefined;
  assert.throws(
    () => validateCheckoutInputData(input, rawSchema, options),
    (caught: unknown) => {
      if (!(caught instanceof BusinessError)) return false;
      error = caught;
      return caught.code === INPUT_DATA_INVALID;
    },
  );
  return error?.fields ?? {};
}

test("checkout select: acepta un valor exacto de las opciones y recorta espacios", () => {
  assert.deepEqual(validateCheckoutInputData({ region: " eu " }, schema), { region: "eu" });
  assert.deepEqual(
    validateCheckoutInputData({ region: "latam", platform: "ps5" }, schema),
    { region: "latam", platform: "ps5" },
  );
});

test("checkout select: rechaza valores fuera de opciones, requerido vacío y sigue validando con validateFormat=false", () => {
  assert.deepEqual(rejectsWithFields({ region: "us" }, schema), {
    region: [INPUT_DATA_INVALID],
  });
  assert.deepEqual(rejectsWithFields({ region: "EU" }, schema), {
    region: [INPUT_DATA_INVALID],
  });
  assert.deepEqual(rejectsWithFields({}, schema), {
    region: [INPUT_DATA_INVALID],
  });
  assert.deepEqual(rejectsWithFields({ region: "eu", platform: "xbox" }, schema), {
    platform: [INPUT_DATA_INVALID],
  });
  assert.deepEqual(validateCheckoutInputData({ region: "eu", platform: "  " }, schema), {
    region: "eu",
  });
  assert.deepEqual(
    rejectsWithFields({ region: "us" }, schema, { validateFormat: false }),
    { region: [INPUT_DATA_INVALID] },
  );

  assert.throws(
    () =>
      validateCheckoutInputData(
        { region: "eu" },
        [{ key: "region", label: "Región", required: true, type: "select" }],
      ),
    (caught: unknown) => caught instanceof BusinessError && caught.code === INPUT_DATA_INVALID,
  );
});
