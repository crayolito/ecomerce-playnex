import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { mapBuyerInputFields } from "../../src/features/entrega/domain/buyer-input-fields.ts";

test("S1: recarga manual usa la etiqueta del input_schema en vez de la clave cruda", () => {
  const schema = [
    { key: "player_id", label: "ID de jugador", required: true, type: "number" },
    { key: "region", label: "Región", required: false, type: "text" },
  ];
  assert.deepEqual(
    mapBuyerInputFields(
      { player_id: "123456", region: "latam", ignorado: 42 },
      schema,
    ),
    [
      { label: "ID de jugador", value: "123456" },
      { label: "Región", value: "latam" },
    ],
  );
});

test("S1: input_schema con label propio (uid) muestra ese label y no la clave", () => {
  const fields = mapBuyerInputFields(
    { uid: "abc-1" },
    [{ key: "uid", label: "ID de jugador", required: true, type: "text" }],
  );
  assert.deepEqual(fields, [{ label: "ID de jugador", value: "abc-1" }]);
});

test("S1: sin schema cae a etiqueta conocida o al nombre del campo", () => {
  assert.deepEqual(
    mapBuyerInputFields({ player_id: "99", region: "latam" }, null),
    [
      { label: "ID de jugador", value: "99" },
      { label: "region", value: "latam" },
    ],
  );
  assert.deepEqual(
    mapBuyerInputFields({ player_id: "99" }, "schema roto"),
    [{ label: "ID de jugador", value: "99" }],
  );
  assert.deepEqual(
    mapBuyerInputFields(
      { player_id: "99" },
      [{ key: "player_id", label: "player_id", required: true, type: "text" }],
    ),
    [{ label: "ID de jugador", value: "99" }],
  );
  assert.deepEqual(mapBuyerInputFields(null, []), []);
});

test("S1: la cola admin lee p.input_schema y mapea solo recargas manuales", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/features/entrega/data/admin-queue.ts"),
    "utf8",
  );
  assert.match(source, /p\.input_schema/);
  assert.match(source, /mapBuyerInputFields\(row\.input_data, row\.input_schema\)/);
  assert.match(
    source,
    /manual_fulfillment_type === "manual_topup"\s*\?\s*mapBuyerInputFields/,
  );
});
