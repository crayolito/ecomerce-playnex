import type { PoolClient } from "pg";
import { z } from "zod";
import { STOCK_IMPORT_INVALID, STOCK_VARIANT_NOT_OWN_STOCK } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import { finalizeStockBatch, insertStockBatch } from "../data/stock-batches";
import {
  insertStockUnits,
  readExistingContentHashes,
  readImportableVariant,
  type UnitInsert,
} from "../data/stock-units";
import { canonicalizeUnit } from "../domain/stock-canonical";
import { StockDomainError } from "../domain/errors";
import {
  MAX_IMPORT_TEXT_CHARS,
  parseCodePoolImportText,
  parseImportText,
  withAccountLabels,
  type ParseResult,
} from "../domain/stock-import";
import { contentHashFor, encryptUnitPayload } from "../infra/crypto";
import { enforceActionRateLimit } from "../lib/action-rate-limit";

/** `admin:stock-import:*` 20/h por actor (design §8), además del techo global. */
export const STOCK_IMPORT_LIMIT = 20;
export const STOCK_IMPORT_WINDOW_MS = 60 * 60 * 1000;

/** Resultado por allowlist: rechazos sin el valor importado (AC-INV-4). */
export type ImportResultDTO = {
  batchId: string;
  total: number;
  valid: number;
  rejected: number;
  errors: Array<{ row: number; reason: string; detail?: string }>;
};

const inputSchema = z.strictObject({
  variantId: z.uuid(),
  text: z.string().min(1).max(MAX_IMPORT_TEXT_CHARS),
  filename: z.string().trim().min(1).max(200).optional(),
});

/** Error de dominio puro ⇒ código de negocio con su HTTP (spec §8). */
function toBusinessError(error: unknown): never {
  if (error instanceof StockDomainError) throw new BusinessError(error.code);
  throw error;
}

type DuplicateRow = { row: number; reason: "DUPLICATE"; detail: string };
type Candidate = {
  row: number;
  hashHex: string;
  insert: UnitInsert;
};

/**
 * Núcleo de la carga de stock propio, dentro de la TX de quien llama (importación o alta de
 * producto): guard de variante → parseo/validación → cifrado + hash (local, sin escrituras)
 * → lote + unidades ON CONFLICT → contadores finales.
 */
export async function loadStockUnits(
  deps: AdminDeps,
  client: PoolClient,
  input: { variantId: string; text: string; filename: string | null; actorUserId: string },
): Promise<ImportResultDTO> {
  enforceActionRateLimit(deps, {
    key: `admin:stock-import:${input.actorUserId}`,
    limit: STOCK_IMPORT_LIMIT,
    windowMs: STOCK_IMPORT_WINDOW_MS,
  });

  const variant = await readImportableVariant(client, input.variantId);
  if (!variant) throw new BusinessError(STOCK_VARIANT_NOT_OWN_STOCK);

  let parsed: ParseResult;
  try {
    parsed =
      variant.manualFulfillmentType === "code_pool"
        ? parseCodePoolImportText(input.text)
        : parseImportText(input.text);
  } catch (error) {
    toBusinessError(error);
  }
  if (parsed.totalRows === 0) throw new BusinessError(STOCK_IMPORT_INVALID);

  const requiredFieldCount =
    variant.manualFulfillmentType === "account_pool"
      ? 2
      : variant.manualFulfillmentType === "code_pool"
        ? 1
        : null;
  const shapeRejected: ParseResult["rejected"] = [];
  const importRows =
    requiredFieldCount === null
      ? parsed.rows
      : parsed.rows.filter((row) => {
          if (row.payload.fields.length === requiredFieldCount) return true;
          shapeRejected.push({
            row: row.row,
            reason: "COLUMNS_MISMATCH",
            detail: `expected ${requiredFieldCount} columns, got ${row.payload.fields.length}`,
          });
          return false;
        });
  let labeledRows = importRows;
  if (variant.manualFulfillmentType === "account_pool") {
    try {
      labeledRows = importRows.map((row) => ({ ...row, payload: withAccountLabels(row.payload) }));
    } catch (error) {
      toBusinessError(error);
    }
  }

  // Cifrado y hash ANTES de la primera escritura: un keyring ausente/inválido
  // deja cero unidades y cero lotes (AC-INV-5).
  const candidates: Candidate[] = [];
  const duplicates: DuplicateRow[] = [];
  const seen = new Set<string>();
  for (const row of labeledRows) {
    const canonical = canonicalizeUnit(row.payload);
    const hashHex = contentHashFor(canonical).toString("hex");
    // Duplicado dentro del mismo lote: gana la primera fila.
    if (seen.has(hashHex)) {
      duplicates.push({ row: row.row, reason: "DUPLICATE", detail: "same content in batch" });
      continue;
    }
    seen.add(hashHex);
    candidates.push({
      row: row.row,
      hashHex,
      insert: { contentHash: Buffer.from(hashHex, "hex"), payloadEnc: encryptUnitPayload(canonical) },
    });
  }

  // Duplicados contra lo ya cargado en la variante (entre lotes).
  const existing = await readExistingContentHashes(
    client,
    input.variantId,
    candidates.map((candidate) => candidate.hashHex),
  );
  const fresh: Candidate[] = [];
  for (const candidate of candidates) {
    if (existing.has(candidate.hashHex)) {
      duplicates.push({ row: candidate.row, reason: "DUPLICATE", detail: "already in variant" });
    } else {
      fresh.push(candidate);
    }
  }

  const batch = await insertStockBatch(client, {
    variantId: input.variantId,
    filename: input.filename,
    actorUserId: input.actorUserId,
  });
  const inserted = await insertStockUnits(client, {
    variantId: input.variantId,
    batchId: batch.id,
    units: fresh.map((candidate) => candidate.insert),
  });

  // Una carrera con otra importación puede ganar el UNIQUE: la fila no vuelve
  // en RETURNING y se reporta como duplicado, nunca como error de validación.
  for (const candidate of fresh) {
    if (!inserted.has(candidate.hashHex)) {
      duplicates.push({ row: candidate.row, reason: "DUPLICATE", detail: "conflict with concurrent import" });
    }
  }

  const errors: ImportResultDTO["errors"] = [
    ...parsed.rejected.map((row) => ({
      row: row.row,
      reason: row.reason,
      ...(row.detail ? { detail: row.detail } : {}),
    })),
    ...shapeRejected.map((row) => ({
      row: row.row,
      reason: row.reason,
      ...(row.detail ? { detail: row.detail } : {}),
    })),
    ...duplicates.map((row) => ({
      row: row.row,
      reason: row.reason,
      ...(row.detail ? { detail: row.detail } : {}),
    })),
  ].sort((a, b) => a.row - b.row);

  const total = parsed.totalRows;
  const valid = inserted.size;
  const rejected = total - valid;

  await finalizeStockBatch(client, batch.id, {
    totalRows: total,
    validRows: valid,
    rejectedRows: rejected,
    errors,
  });

  return { batchId: batch.id, total, valid, rejected, errors };
}

/** U3.2 — importación de stock propio (AC-INV-5..9). */
export function importStock(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ImportResultDTO>> {
  return runAdminMutation(deps, raw, {
    action: "stock.import",
    entityType: "stock_batch",
    invalidate: null,
    schema: inputSchema,
    mutate: async (client, input, actor) => {
      const data = await loadStockUnits(deps, client, {
        variantId: input.variantId,
        text: input.text,
        filename: input.filename ?? null,
        actorUserId: actor.userId,
      });
      return {
        entityId: data.batchId,
        before: null,
        // Contadores e ids: nunca contenido, hashes ni valores importados.
        after: { total_rows: data.total, valid_rows: data.valid, rejected_rows: data.rejected },
        data,
      };
    },
  });
}
