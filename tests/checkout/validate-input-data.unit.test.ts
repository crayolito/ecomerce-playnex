import assert from "node:assert/strict";
import { test } from "node:test";
import { INPUT_DATA_INVALID } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { validateCheckoutInputData } from "../../src/features/checkout/lib/validate-input-data.ts";

const providerSchema = [
  { key: "player_id", label: "ID de jugador", required: true, type: "text" },
  { key: "server_id", label: "Servidor", required: false, type: "text" },
  { key: "contact_email", label: "Correo", required: false, type: "email" },
];

function rejectsWithFields(
  input: unknown,
  schema: unknown,
  options?: { allowNumber?: boolean; validateFormat?: boolean },
) {
  let error: BusinessError | undefined;
  assert.throws(
    () => validateCheckoutInputData(input, schema, options),
    (caught: unknown) => {
      if (!(caught instanceof BusinessError)) return false;
      error = caught;
      return caught.code === INPUT_DATA_INVALID;
    },
  );
  return error?.fields ?? {};
}

test("valida campos de proveedor: requeridos, email, extras y recorte", () => {
  assert.deepEqual(
    validateCheckoutInputData(
      { player_id: " 123 ", server_id: "", contact_email: " buyer@example.com " },
      providerSchema,
    ),
    { player_id: "123", contact_email: "buyer@example.com" },
  );

  assert.deepEqual(rejectsWithFields({ server_id: "EU" }, providerSchema), {
    player_id: [INPUT_DATA_INVALID],
  });
  assert.deepEqual(
    rejectsWithFields({ player_id: "123", contact_email: "no-email" }, providerSchema),
    { contact_email: [INPUT_DATA_INVALID] },
  );
  assert.deepEqual(
    rejectsWithFields({ player_id: "123", extra: "x" }, providerSchema),
    { extra: [INPUT_DATA_INVALID] },
  );
  assert.deepEqual(rejectsWithFields({ player_id: 123 }, providerSchema), {
    player_id: [INPUT_DATA_INVALID],
  });
});

test("sin schema solo acepta input_data vacío; schema inválido o número fuera de topup se rechaza", () => {
  assert.deepEqual(validateCheckoutInputData({}, []), {});
  assert.deepEqual(rejectsWithFields({ unexpected: "x" }, []), {
    unexpected: [INPUT_DATA_INVALID],
  });
  assert.throws(
    () =>
      validateCheckoutInputData({ player_id: "123" }, [
        { key: "player_id", label: "ID", required: true, type: "number" },
      ]),
    (caught: unknown) => caught instanceof BusinessError && caught.code === INPUT_DATA_INVALID,
  );
});

test("topup permite número y exige schema válido; input_data no-objeto se rechaza", () => {
  const schema = [{ key: "amount", label: "Monto", required: true, type: "number" }];
  assert.deepEqual(
    validateCheckoutInputData({ amount: " 12.5 " }, schema, { allowNumber: true }),
    { amount: "12.5" },
  );
  assert.throws(
    () => validateCheckoutInputData({ amount: "12.5" }, schema),
    (caught: unknown) => caught instanceof BusinessError && caught.code === INPUT_DATA_INVALID,
  );
  assert.throws(
    () => validateCheckoutInputData([], []),
    (caught: unknown) => caught instanceof BusinessError && caught.code === INPUT_DATA_INVALID,
  );
  assert.throws(
    () => validateCheckoutInputData({ player_id: "1" }, [{ key: "Bad Key", label: "x", required: true }]),
    (caught: unknown) => caught instanceof BusinessError && caught.code === INPUT_DATA_INVALID,
  );
});

test("manual (validateFormat:false): exige requeridos y claves, sin validar email ni número", () => {
  const manualSchema = [
    { key: "contact_email", label: "Correo", required: true, type: "email" },
    { key: "amount", label: "Monto", required: true, type: "number" },
    { key: "note", label: "Nota", required: false, type: "text" },
  ];
  const options = { allowNumber: true, validateFormat: false };

  assert.deepEqual(
    validateCheckoutInputData(
      { contact_email: "correo-no-valido", amount: "doce", note: "   " },
      manualSchema,
      options,
    ),
    { contact_email: "correo-no-valido", amount: "doce" },
  );
  assert.deepEqual(
    rejectsWithFields({ contact_email: "correo-no-valido" }, manualSchema, options),
    { amount: [INPUT_DATA_INVALID] },
  );
  assert.deepEqual(
    rejectsWithFields({ contact_email: "   ", amount: "doce" }, manualSchema, options),
    { contact_email: [INPUT_DATA_INVALID] },
  );
  assert.deepEqual(
    rejectsWithFields(
      { contact_email: "x", amount: "1", extra: "no" },
      manualSchema,
      options,
    ),
    { extra: [INPUT_DATA_INVALID] },
  );
  assert.deepEqual(rejectsWithFields({ contact_email: 123, amount: "1" }, manualSchema, options), {
    contact_email: [INPUT_DATA_INVALID],
  });

  // Proveedor (default validateFormat=true) sí rechaza formato inválido.
  const providerSchemaWithNumber = [
    { key: "contact_email", label: "Correo", required: true, type: "email" },
    { key: "amount", label: "Monto", required: true, type: "number" },
  ];
  assert.deepEqual(
    rejectsWithFields(
      { contact_email: "correo-no-valido", amount: "12" },
      providerSchemaWithNumber,
      { allowNumber: true },
    ),
    { contact_email: [INPUT_DATA_INVALID] },
  );
  assert.deepEqual(
    rejectsWithFields(
      { contact_email: "ok@example.com", amount: "doce" },
      providerSchemaWithNumber,
      { allowNumber: true },
    ),
    { amount: [INPUT_DATA_INVALID] },
  );
  assert.deepEqual(
    validateCheckoutInputData(
      { contact_email: " ok@example.com ", amount: "12" },
      providerSchemaWithNumber,
      { allowNumber: true },
    ),
    { contact_email: "ok@example.com", amount: "12" },
  );
});
