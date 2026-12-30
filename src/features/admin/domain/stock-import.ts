/**
 * Parseo del texto pegado para importar stock propio (AC-INV-2..4).
 *
 * Una fila = una unidad. Sin delimitador ⇒ una columna (`Código`); con
 * delimitador y ≥ 2 columnas ⇒ la primera línea es cabecera y define las
 * labels. Comillas RFC 4180 básicas; el contenido nunca sale en el rechazo.
 */
import { StockDomainError } from "./errors";
import {
  validateUnitPayload,
  type UnitPayloadV1,
  type UnitRejectReason,
} from "./stock-payload";

export const DEFAULT_MAX_ROWS = 1000;
/** Techo de entrada (defensa, no dato de negocio): 4 MiB de texto pegado/CSV. */
export const MAX_IMPORT_TEXT_CHARS = 4_000_000;
export const SINGLE_COLUMN_LABEL = "Código";

export type ParsedRow = { row: number; payload: UnitPayloadV1 };
export type RejectedRow = {
  row: number;
  reason: UnitRejectReason | "COLUMNS_MISMATCH" | "SPLIT_CODE";
  detail?: string;
};
export type ParseResult = {
  rows: ParsedRow[];
  rejected: RejectedRow[];
  totalRows: number;
};

type RawRecord = { line: number; fields: string[] };

function firstLineOf(text: string): string {
  const end = text.indexOf("\n");
  return end === -1 ? text : text.slice(0, end);
}

/** Orden documentado en design §4.2: tab > `;` > `,` > una columna. */
function detectDelimiter(text: string): string | null {
  const firstLine = firstLineOf(text);
  if (firstLine.includes("\t")) return "\t";
  if (firstLine.includes(";")) return ";";
  if (firstLine.includes(",")) return ",";
  return null;
}

/**
 * Máquina de estados mínima de CSV: comillas dobles delimitan, `""` escapa una
 * comilla y el delimitador/salto dentro de comillas es contenido. No interpreta
 * fórmulas ni evalúa nada.
 */
function parseDelimited(text: string, delimiter: string): RawRecord[] {
  const records: RawRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  let started = false;

  const endField = () => {
    fields.push(field);
    field = "";
  };
  const endRecord = () => {
    endField();
    records.push({ line: recordLine, fields });
    fields = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (char === "\n") line += 1;
        field += char;
      }
      continue;
    }

    if (!started) {
      started = true;
      recordLine = line;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      endField();
    } else if (char === "\n") {
      if (field.endsWith("\r")) field = field.slice(0, -1);
      endRecord();
      line += 1;
      started = false;
    } else if (char === "\r" && text[i + 1] === "\n") {
      // El salto lo consume el `\n`; el `\r` no forma parte del valor.
    } else {
      field += char;
    }
  }

  if (started || field.length > 0) endRecord();
  return records;
}

const isBlankRecord = (record: RawRecord): boolean =>
  record.fields.length <= 1 && record.fields.every((value) => value.trim() === "");

function headerLabels(record: RawRecord): string[] {
  const labels = record.fields.map((value) => value.trim().normalize("NFC"));
  if (labels.some((label) => label === "")) {
    throw new StockDomainError("STOCK_IMPORT_INVALID", "header has empty labels");
  }
  if (new Set(labels).size !== labels.length) {
    throw new StockDomainError("STOCK_IMPORT_INVALID", "header has duplicate labels");
  }
  return labels;
}

function tooLarge(maxRows: number): never {
  throw new StockDomainError("STOCK_IMPORT_TOO_LARGE", `rows exceed ${maxRows}`);
}

function parseSingleColumn(text: string, maxRows: number): ParseResult {
  const rows: ParsedRow[] = [];
  const rejected: RejectedRow[] = [];
  const lines = text.split("\n");
  let totalRows = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const value = lines[index].replace(/\r$/, "");
    if (value.trim() === "") continue;
    totalRows += 1;
    if (totalRows > maxRows) tooLarge(maxRows);
    const validation = validateUnitPayload([{ label: SINGLE_COLUMN_LABEL, value }]);
    const row = index + 1;
    if (validation.ok) rows.push({ row, payload: validation.payload });
    else rejected.push({ row, reason: validation.reason, detail: validation.detail });
  }

  return { rows, rejected, totalRows };
}

export function parseImportText(
  text: string,
  maxRows: number = DEFAULT_MAX_ROWS,
): ParseResult {
  const delimiter = detectDelimiter(text);
  if (delimiter === null) return parseSingleColumn(text, maxRows);

  const records = parseDelimited(text, delimiter).filter((record) => !isBlankRecord(record));

  // Una "cabecera" de una sola celda no es cabecera: el delimitador estaba
  // entre comillas y el texto es de una columna (design §4.2: header con ≥ 2).
  if (records[0].fields.length < 2) return parseSingleColumn(text, maxRows);

  const labels = headerLabels(records[0]);
  const dataRecords = records.slice(1);
  if (dataRecords.length > maxRows) tooLarge(maxRows);

  const rows: ParsedRow[] = [];
  const rejected: RejectedRow[] = [];
  for (const record of dataRecords) {
    if (record.fields.length !== labels.length) {
      rejected.push({
        row: record.line,
        reason: "COLUMNS_MISMATCH",
        detail: `expected ${labels.length} columns, got ${record.fields.length}`,
      });
      continue;
    }
    const validation = validateUnitPayload(
      labels.map((label, index) => ({ label, value: record.fields[index] })),
    );
    if (validation.ok) rows.push({ row: record.line, payload: validation.payload });
    else {
      rejected.push({
        row: record.line,
        reason: validation.reason,
        detail: validation.detail,
      });
    }
  }

  return { rows, rejected, totalRows: dataRecords.length };
}


const CODE_HEADER_RE = /^(c[oó]digo(s)?|code(s)?|licencia(s)?|license(s)?|usuario|correo|email|clave|contrase[nñ]a|extra)$/i;

function delimiterTokenCount(line: string, delimiter: string): number {
  // Conteo simple de campos por línea para decidir si es una tabla CSV de códigos.
  return line.split(delimiter).length;
}

const CODE_SPLIT_RE = /[,;\t]/;

/**
 * `code_pool`: one non-empty line is one code. A line that still carries a comma,
 * semicolon or tab is rejected whole, so one code is never stored as two units.
 * The first content line may be a header such as `Código`.
 */
function parseCodeLines(text: string, maxRows: number): ParseResult {
  const rows: ParsedRow[] = [];
  const rejected: RejectedRow[] = [];
  const lines = text.split(/\r?\n/);
  let totalRows = 0;
  let seenContent = false;

  for (let index = 0; index < lines.length; index += 1) {
    const value = lines[index].trim();
    if (value === "") continue;
    const row = index + 1;
    if (!seenContent) {
      seenContent = true;
      if (CODE_HEADER_RE.test(value)) continue;
    }
    totalRows += 1;
    if (totalRows > maxRows) tooLarge(maxRows);
    if (CODE_SPLIT_RE.test(value)) {
      rejected.push({ row, reason: "SPLIT_CODE", detail: "one code per line" });
      continue;
    }
    const validation = validateUnitPayload([{ label: SINGLE_COLUMN_LABEL, value }]);
    if (validation.ok) rows.push({ row, payload: validation.payload });
    else rejected.push({ row, reason: validation.reason, detail: validation.detail });
  }

  return { rows, rejected, totalRows };
}

/**
 * Parser específico para variantes `code_pool`: si el texto pegado es una tabla
 * CSV de varias columnas (p. ej. `Código,Extra`) mantiene el rechazo por forma;
 * si no, cada línea es un código.
 */
export function parseCodePoolImportText(
  text: string,
  maxRows: number = DEFAULT_MAX_ROWS,
): ParseResult {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
  if (lines.length >= 2) {
    const firstDelimiter = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : lines[0].includes(",") ? "," : null;
    if (firstDelimiter !== null) {
      const firstCount = delimiterTokenCount(lines[0], firstDelimiter);
      const consistentTable =
        firstCount >= 2 &&
        lines.every((line) => delimiterTokenCount(line, firstDelimiter) === firstCount);
      if (consistentTable && CODE_HEADER_RE.test(lines[0].split(firstDelimiter)[0].trim())) {
        return parseImportText(text, maxRows);
      }
    }
  }
  return parseCodeLines(text, maxRows);
}

const ACCOUNT_EMAIL_LABEL = "Correo";
const ACCOUNT_PASSWORD_LABEL = "Contraseña";
const EMAIL_HEADER_RE = /^(correo( electr[oó]nico)?|e-?mail|usuario|user(name)?)$/i;
const PASSWORD_HEADER_RE = /^(contrase[nñ]a|clave|password|pass)$/i;

/**
 * Fija las etiquetas de una fila de dos columnas de `account_pool`: el comprador ve siempre
 * Correo/Contraseña y la misma cuenta da el mismo hash. Una cabecera desconocida suele ser una
 * cuenta sin cabecera, así que se rechaza antes de guardar una credencial como etiqueta.
 */
export function withAccountLabels(payload: UnitPayloadV1): UnitPayloadV1 {
  const email = payload.fields.find((field) => EMAIL_HEADER_RE.test(field.label));
  const password = payload.fields.find((field) => PASSWORD_HEADER_RE.test(field.label));
  if (!email || !password) {
    throw new StockDomainError("STOCK_IMPORT_INVALID", "unknown account header");
  }
  return {
    v: 1,
    fields: [
      { label: ACCOUNT_EMAIL_LABEL, value: email.value },
      { label: ACCOUNT_PASSWORD_LABEL, value: password.value },
    ],
  };
}
