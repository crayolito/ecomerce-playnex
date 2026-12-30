/**
 * U2 — contratos puros de stock (AC-INV-1..4, AC-INV-12).
 *
 * Bordes exactos: 20/21 campos, 40/41 label, 2000/2001 value, 4096/4097 blob,
 * 1000/1001 filas. Los rechazos nunca exponen el contenido de la fila.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_FIELDS,
  MAX_LABEL_LENGTH,
  MAX_PAYLOAD_BYTES,
  MAX_VALUE_LENGTH,
  utf8ByteLength,
  validateUnitPayload,
} from "../../src/features/admin/domain/stock-payload.ts";
import { canonicalizeUnit } from "../../src/features/admin/domain/stock-canonical.ts";
import {
  DEFAULT_MAX_ROWS,
  parseImportText,
  parseCodePoolImportText,
  SINGLE_COLUMN_LABEL,
  withAccountLabels,
} from "../../src/features/admin/domain/stock-import.ts";
import { StockDomainError } from "../../src/features/admin/domain/errors.ts";
import {
  canVoid,
  MAX_VOID_REASON_LENGTH,
  planVoidUnit,
} from "../../src/features/admin/domain/stock-state.ts";

const repeat = (char: string, length: number): string => char.repeat(length);

test("payload: límites de campos 20/21 (AC-INV-1)", () => {
  const atLimit = Array.from({ length: MAX_FIELDS }, (_, i) => ({
    label: `L${i + 1}`,
    value: "v",
  }));
  const ok = validateUnitPayload(atLimit);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.payload.v, 1);
    assert.equal(ok.payload.fields.length, MAX_FIELDS);
  }

  const over = [...atLimit, { label: "L21", value: "v" }];
  assert.deepEqual(validateUnitPayload(over), {
    ok: false,
    reason: "TOO_MANY_FIELDS",
    detail: "field count 21",
  });
});

test("payload: sin campos y campo vacío se rechazan", () => {
  const empty = validateUnitPayload([]);
  assert.deepEqual(empty, { ok: false, reason: "EMPTY_PAYLOAD", detail: "no fields" });

  const blankLabel = validateUnitPayload([{ label: "   ", value: "x" }]);
  assert.deepEqual(blankLabel, {
    ok: false,
    reason: "FIELD_INVALID",
    detail: "field 1 label is empty",
  });

  const blankValue = validateUnitPayload([{ label: "Usuario", value: "  " }]);
  assert.deepEqual(blankValue, {
    ok: false,
    reason: "FIELD_INVALID",
    detail: "field 1 value is empty",
  });

  const notTextLabel = validateUnitPayload([{ label: 42, value: "x" }]);
  assert.deepEqual(notTextLabel, {
    ok: false,
    reason: "FIELD_INVALID",
    detail: "field 1 is not text",
  });

  const notTextValue = validateUnitPayload([{ label: "Usuario", value: 42 }]);
  assert.deepEqual(notTextValue, {
    ok: false,
    reason: "FIELD_INVALID",
    detail: "field 1 is not text",
  });
});

test("payload: label 40/41 y value 2000/2001 (AC-INV-1)", () => {
  const labelAtLimit = validateUnitPayload([
    { label: "Usuario", value: "v" },
    { label: repeat("a", MAX_LABEL_LENGTH), value: "v" },
  ]);
  assert.equal(labelAtLimit.ok, true);

  const labelOver = validateUnitPayload([
    { label: "Usuario", value: "v" },
    { label: repeat("a", MAX_LABEL_LENGTH + 1), value: "v" },
  ]);
  assert.deepEqual(labelOver, {
    ok: false,
    reason: "LABEL_TOO_LONG",
    detail: "field 2 label length 41",
  });

  const valueAtLimit = validateUnitPayload([
    { label: "Usuario", value: "v" },
    { label: "Clave", value: repeat("v", MAX_VALUE_LENGTH) },
  ]);
  assert.equal(valueAtLimit.ok, true);

  const valueOver = validateUnitPayload([
    { label: "Usuario", value: "v" },
    { label: "Clave", value: repeat("v", MAX_VALUE_LENGTH + 1) },
  ]);
  assert.deepEqual(valueOver, {
    ok: false,
    reason: "VALUE_TOO_LONG",
    detail: "field 2 value length 2001",
  });
});

test("payload: trim + NFC normalizan antes de medir", () => {
  const padded = validateUnitPayload([{ label: "  Usuario  ", value: "  ana  " }]);
  assert.equal(padded.ok, true);
  if (padded.ok) {
    assert.deepEqual(padded.payload.fields, [{ label: "Usuario", value: "ana" }]);
  }

  // "e" + combining accent (2 puntos de código) normaliza a "é" (1).
  const decomposed = validateUnitPayload([
    { label: "Usuario", value: `a${"e\u0301".repeat(1000)}` },
  ]);
  assert.equal(decomposed.ok, true);
  if (decomposed.ok) {
    assert.equal(utf8ByteLength(decomposed.payload.fields[0].value), 2001);
    assert.equal(decomposed.payload.fields[0].value.length, 1001);
  }
});

test("payload: blob 4096/4097 bytes (AC-INV-1)", () => {
  // Reparte el presupuesto de bytes entre 3 campos respetando el máximo de cada
  // `value`, así el JSON serializado cae exacto en el byte pedido.
  const payloadOfBytes = (target: number) => {
    const fields = [
      { label: "A", value: "" },
      { label: "B", value: "" },
      { label: "C", value: "" },
    ];
    let remaining = target - utf8ByteLength(JSON.stringify({ v: 1, fields }));
    for (const field of fields) {
      const take = Math.min(MAX_VALUE_LENGTH, remaining);
      field.value = repeat("v", take);
      remaining -= take;
    }
    assert.equal(remaining, 0);
    return fields;
  };

  const atLimit = validateUnitPayload(payloadOfBytes(MAX_PAYLOAD_BYTES));
  assert.equal(atLimit.ok, true);
  if (atLimit.ok) {
    assert.equal(utf8ByteLength(JSON.stringify(atLimit.payload)), MAX_PAYLOAD_BYTES);
  }

  const overLimit = validateUnitPayload(payloadOfBytes(MAX_PAYLOAD_BYTES + 1));
  assert.equal(overLimit.ok, false);
  if (!overLimit.ok) {
    assert.equal(overLimit.reason, "BLOB_TOO_LARGE");
    assert.match(overLimit.detail, /bytes 4097/);
  }
});

test("canonical: trim + NFC + orden por (label, value)", () => {
  const a = canonicalizeUnit({
    v: 1,
    fields: [
      { label: " Usuario ", value: " ana " },
      { label: "Clave", value: "x" },
    ],
  });
  const b = canonicalizeUnit({
    v: 1,
    fields: [
      { label: "Clave", value: "x" },
      { label: "Usuario", value: "ana" },
    ],
  });
  assert.equal(a, b);

  const ordered = JSON.parse(a) as { fields: Array<{ label: string; value: string }> };
  assert.deepEqual(ordered.fields.map((field) => field.label), ["Clave", "Usuario"]);

  // Misma label, distinto value: el desempate es por value, no por orden de entrada.
  assert.equal(
    canonicalizeUnit({
      v: 1,
      fields: [
        { label: "X", value: "b" },
        { label: "X", value: "a" },
      ],
    }),
    JSON.stringify({
      v: 1,
      fields: [
        { label: "X", value: "a" },
        { label: "X", value: "b" },
      ],
    }),
  );

  const decomposed = canonicalizeUnit({
    v: 1,
    fields: [{ label: "Usuario", value: "Jose\u0301" }],
  });
  const composed = canonicalizeUnit({
    v: 1,
    fields: [{ label: "Usuario", value: "Jos\u00e9" }],
  });
  assert.equal(decomposed, composed);
});

test("import: una columna sin delimitador ⇒ label Código (AC-INV-2)", () => {
  const result = parseImportText("alpha\n\n  beta  \n");
  assert.equal(result.totalRows, 2);
  assert.equal(result.rejected.length, 0);
  assert.deepEqual(result.rows[0].payload.fields, [
    { label: SINGLE_COLUMN_LABEL, value: "alpha" },
  ]);
  assert.deepEqual(result.rows[1].payload.fields, [
    { label: SINGLE_COLUMN_LABEL, value: "beta" },
  ]);
  // Row = línea física del texto.
  assert.equal(result.rows[0].row, 1);
  assert.equal(result.rows[1].row, 3);

  // Sin salto final: la última línea también es una unidad.
  const noTrailingNewline = parseImportText("solo");
  assert.equal(noTrailingNewline.totalRows, 1);
  assert.equal(noTrailingNewline.rows[0].payload.fields[0].value, "solo");
  assert.equal(noTrailingNewline.rows[0].row, 1);
});

test("import: una columna rechaza la fila inválida sin abortar (AC-INV-4)", () => {
  const longValue = repeat("v", MAX_VALUE_LENGTH + 1);
  const result = parseImportText(`ok1\n${longValue}\nok2`);
  assert.equal(result.totalRows, 3);
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.rejected, [
    { row: 2, reason: "VALUE_TOO_LONG", detail: "field 1 value length 2001" },
  ]);
});

test("import: CSV con cabecera (AC-INV-3)", () => {
  const result = parseImportText("Usuario,Clave\nana,pw1\nluis,pw2\n");
  assert.equal(result.totalRows, 2);
  assert.equal(result.rejected.length, 0);
  assert.deepEqual(result.rows[0].payload.fields, [
    { label: "Usuario", value: "ana" },
    { label: "Clave", value: "pw1" },
  ]);
  assert.equal(result.rows[1].row, 3);

  // La cabecera se recorta (trim) antes de usarse como label.
  const padded = parseImportText(" Usuario , Clave \nana,pw\n");
  assert.deepEqual(
    padded.rows[0].payload.fields.map((field) => field.label),
    ["Usuario", "Clave"],
  );

  // Sin salto final el último registro tampoco se pierde.
  const noTrailingNewline = parseImportText("Usuario,Clave\nana,pw");
  assert.equal(noTrailingNewline.rows.length, 1);
});

test("import: CRLF y comillas (AC-INV-3)", () => {
  const crlf = parseImportText("Usuario,Clave\r\nana,pw\r\nluis,px\r\n");
  assert.equal(crlf.rows.length, 2);
  assert.deepEqual(crlf.rows[1].payload.fields, [
    { label: "Usuario", value: "luis" },
    { label: "Clave", value: "px" },
  ]);
  assert.equal(crlf.rows[1].row, 3);

  // Un `\r` que no precede a `\n` es contenido, no un salto.
  const loneCr = parseImportText("Usuario,Clave\na\rb,c\n");
  assert.equal(loneCr.rows[0].payload.fields[0].value, "a\rb");

  // Registro con salto dentro de comillas: `row` es la línea donde arranca.
  const quoted = parseImportText('Usuario,Nota\nana,"x\ny"\npepe,pz\n');
  assert.equal(quoted.rows[0].row, 2);
  assert.equal(quoted.rows[1].row, 4);
  assert.equal(quoted.rows[0].payload.fields[1].value, "x\ny");

  // Delimitador únicamente dentro de comillas: celda única ⇒ una columna.
  const quotedSingle = parseImportText('"a,b"');
  assert.equal(quotedSingle.totalRows, 1);
  assert.equal(quotedSingle.rows[0].payload.fields[0].value, '"a,b"');

  // Línea en blanco entre registros: se ignora, no es un rechazo.
  const withBlank = parseImportText("Usuario,Clave\nana,pw\n\nluis,px\n");
  assert.equal(withBlank.totalRows, 2);
  assert.deepEqual(withBlank.rejected, []);

  // Delimitador final: el registro existe con el último campo vacío (se rechaza)
  // y no se pierde la fila.
  const trailingDelimiter = parseImportText("Usuario,Clave\nana,");
  assert.equal(trailingDelimiter.totalRows, 1);
  assert.equal(trailingDelimiter.rows.length, 0);
  assert.deepEqual(trailingDelimiter.rejected, [
    { row: 2, reason: "FIELD_INVALID", detail: "field 2 value is empty" },
  ]);
});

test("import: delimitador tab y punto y coma", () => {
  const tsv = parseImportText("Usuario\tClave\nana\tpw\n");
  assert.deepEqual(tsv.rows[0].payload.fields.map((field) => field.label), ["Usuario", "Clave"]);

  const semi = parseImportText("Usuario;Clave\nana;pw\n");
  assert.equal(semi.rows.length, 1);

  // El tab gana sobre `;` y `,` en la misma cabecera.
  const mixed = parseImportText("Usuario\tClave;Extra\nana\tpw;x\n");
  assert.deepEqual(mixed.rows[0].payload.fields.map((field) => field.label), ["Usuario", "Clave;Extra"]);
});

test("import: comillas RFC 4180 básicas (coma, salto y comilla escapada)", () => {
  const csv = 'Usuario,Nota\nana,"hola, mundo"\nluis,"linea1\nlinea2"\npepe,"dijo ""ok"""\n';
  const result = parseImportText(csv);
  assert.equal(result.rejected.length, 0);
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows[0].payload.fields[1].value, "hola, mundo");
  assert.equal(result.rows[1].payload.fields[1].value, "linea1\nlinea2");
  assert.equal(result.rows[2].payload.fields[1].value, 'dijo "ok"');
  // La tercera fila arranca en la línea 5 (el salto va dentro de las comillas).
  assert.equal(result.rows[2].row, 5);
});

test("import: filas inválidas se rechazan sin abortar el lote (AC-INV-4)", () => {
  const longValue = repeat("v", MAX_VALUE_LENGTH + 1);
  const csv = [
    "Usuario,Clave",
    "ana,pw1",
    ",vacio",
    `luis,${longValue}`,
    "pepe",
    "carla,pw3",
  ].join("\n");

  const result = parseImportText(csv);
  assert.equal(result.totalRows, 5);
  assert.equal(result.rows.length, 2);
  assert.equal(result.rejected.length, 3);
  assert.equal(result.rows.length + result.rejected.length, result.totalRows);
  assert.deepEqual(result.rejected, [
    { row: 3, reason: "FIELD_INVALID", detail: "field 1 value is empty" },
    { row: 4, reason: "VALUE_TOO_LONG", detail: "field 2 value length 2001" },
    { row: 5, reason: "COLUMNS_MISMATCH", detail: "expected 2 columns, got 1" },
  ]);
  // Nada del contenido de la fila viaja en el rechazo.
  for (const rejected of result.rejected) {
    assert.equal(rejected.detail?.includes("luis"), false);
    assert.equal(rejected.detail?.includes(longValue.slice(0, 20)), false);
  }
});

test("import: cabecera vacía o duplicada invalida el lote (AC-INV-3)", () => {
  assert.throws(
    () => parseImportText("Usuario,\nana,pw"),
    (error: unknown) =>
      error instanceof StockDomainError &&
      error.code === "STOCK_IMPORT_INVALID" &&
      error.message === "header has empty labels",
  );
  assert.throws(
    () => parseImportText("Usuario,Usuario\nana,pw"),
    (error: unknown) =>
      error instanceof StockDomainError &&
      error.code === "STOCK_IMPORT_INVALID" &&
      error.message === "header has duplicate labels",
  );
});

test("import: 1000 filas pasan, 1001 se rechazan completas (AC-INV-9)", () => {
  assert.equal(DEFAULT_MAX_ROWS, 1000);

  const atLimit = Array.from({ length: DEFAULT_MAX_ROWS }, (_, i) => `u${i + 1}`).join("\n");
  assert.equal(parseImportText(atLimit).rows.length, DEFAULT_MAX_ROWS);

  const overLimit = Array.from({ length: DEFAULT_MAX_ROWS + 1 }, (_, i) => `u${i + 1}`).join("\n");
  assert.throws(
    () => parseImportText(overLimit),
    (error: unknown) =>
      error instanceof StockDomainError &&
      error.code === "STOCK_IMPORT_TOO_LARGE" &&
      error.message === "rows exceed 1000",
  );

  const csvAtLimit = [
    "Usuario,Clave",
    ...Array.from({ length: DEFAULT_MAX_ROWS }, (_, i) => `u${i},pw`),
  ].join("\n");
  assert.equal(parseImportText(csvAtLimit).rows.length, DEFAULT_MAX_ROWS);

  const csvOver = ["Usuario,Clave", ...Array.from({ length: DEFAULT_MAX_ROWS + 1 }, (_, i) => `u${i},pw`)].join("\n");
  assert.throws(
    () => parseImportText(csvOver),
    (error: unknown) =>
      error instanceof StockDomainError && error.code === "STOCK_IMPORT_TOO_LARGE",
  );
});

test("estado: solo available puede anularse (AC-INV-12)", () => {
  assert.equal(canVoid("available"), true);
  assert.equal(canVoid("reserved"), false);
  assert.equal(canVoid("delivered"), false);
  assert.equal(canVoid("void"), false);

  assert.deepEqual(planVoidUnit({ status: "available", reason: "  rota  " }), {
    ok: true,
    status: "void",
    reason: "rota",
  });

  for (const status of ["reserved", "delivered", "void"] as const) {
    const plan = planVoidUnit({ status, reason: "rota" });
    assert.equal(plan.ok, false);
    if (!plan.ok) assert.equal(plan.code, "STOCK_UNIT_NOT_VOIDABLE");
  }
});

test("estado: motivo obligatorio y ≤ 500 (AC-INV-12)", () => {
  for (const reason of ["", "   "]) {
    const plan = planVoidUnit({ status: "available", reason });
    assert.equal(plan.ok, false);
    if (!plan.ok) assert.equal(plan.code, "STOCK_VOID_REASON_REQUIRED");
  }

  const atLimit = planVoidUnit({
    status: "available",
    reason: repeat("r", MAX_VOID_REASON_LENGTH),
  });
  assert.equal(atLimit.ok, true);

  const overLimit = planVoidUnit({
    status: "available",
    reason: repeat("r", MAX_VOID_REASON_LENGTH + 1),
  });
  assert.equal(overLimit.ok, false);
  if (!overLimit.ok) assert.equal(overLimit.code, "STOCK_VOID_REASON_REQUIRED");
});


test("code_pool: each non-empty line is one code; a split line is rejected without its content", () => {
  const batch = parseCodePoolImportText(" CÓD-1 \n\n CÓD-2 \n CÓD-1 , CÓD-3 \n CÓD-4\tCÓD-5 ; CÓD-6 ");
  assert.equal(batch.totalRows, 4);
  assert.deepEqual(
    batch.rows.map((row) => row.payload.fields[0].value),
    ["CÓD-1", "CÓD-2"],
  );
  assert.deepEqual(
    batch.rejected.map((row) => ({ row: row.row, reason: row.reason })),
    [
      { row: 4, reason: "SPLIT_CODE" },
      { row: 5, reason: "SPLIT_CODE" },
    ],
  );
  assert.doesNotMatch(JSON.stringify(batch.rejected), /CÓD-/);

  const withHeader = parseCodePoolImportText("Código\nLIC-1\nLIC-2");
  assert.deepEqual(
    withHeader.rows.map((row) => row.payload.fields[0].value),
    ["LIC-1", "LIC-2"],
  );

  const commaHeader = parseCodePoolImportText("Código,LIC-1,LIC-2");
  assert.equal(commaHeader.rows.length, 0);
  assert.equal(commaHeader.rejected[0]?.reason, "SPLIT_CODE");
  assert.doesNotMatch(JSON.stringify(commaHeader), /LIC-1|LIC-2/);
});

test("code_pool: CSV de varias columnas sigue rechazándose por forma", () => {
  const table = parseCodePoolImportText("Código,Extra\nLICENSE-1,EXTRA-SECRET\n");
  assert.equal(table.totalRows, 1);
  assert.equal(table.rows[0].payload.fields.length, 2);
});

test("withAccountLabels: fixes labels and order for known account headers", () => {
  const fields = [
    { label: "PASSWORD", value: "clave1" },
    { label: "Email", value: "a@test.local" },
  ];
  assert.deepEqual(withAccountLabels({ v: 1, fields }), {
    v: 1,
    fields: [
      { label: "Correo", value: "a@test.local" },
      { label: "Contraseña", value: "clave1" },
    ],
  });
});

test("withAccountLabels: any unknown header is rejected", () => {
  for (const [first, second] of [["foo", "bar"], ["Correo", "foo"], ["foo", "clave"]]) {
    assert.throws(
      () => withAccountLabels({ v: 1, fields: [{ label: first, value: "a" }, { label: second, value: "b" }] }),
      (error: unknown) =>
        error instanceof StockDomainError &&
        error.code === "STOCK_IMPORT_INVALID" &&
        error.message === "unknown account header",
    );
  }
});
