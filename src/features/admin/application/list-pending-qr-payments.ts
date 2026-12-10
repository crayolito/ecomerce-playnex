import { z } from "zod";
import {
  AdminValidationError,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  countPendingQrPayments,
  readPendingQrPayments,
  type PendingQrCursor,
} from "../data/pending-qr";

/** Allowlist design §8: nunca `qr_payload`, `raw_confirmation`, `amount_received` ni email. */
export type PendingQrPaymentDTO = {
  paymentId: string;
  orderId: string;
  publicCode: string;
  amountExpected: string;
  currency: string;
  status: string;
  createdAt: string;
  expiresAt: string | null;
  isExpired: boolean;
};

export type PendingQrPaymentsDTO = {
  items: PendingQrPaymentDTO[];
  nextCursor: string | null;
  total: number;
};

const inputSchema = z.strictObject({
  cursor: z.string().max(120).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

/**
 * Borde de la lectura: `connection()` saca la consulta del prerender y equivale a
 * `no-store`; el patrón es el mismo de `get-dashboard-metrics.ts` (hook inyectable
 * para que `node:test` no resuelva el subpath ESM de Next).
 */
async function defaultEnterRequestScope(): Promise<void> {
  const { connection } = await import("next/server");
  await connection();
}

/** Cursor opaco `${created_at}|${id}`; malformado ⇒ `VALIDATION_FAILED`, nunca SQL raro. */
function encodeCursor(cursor: PendingQrCursor): string {
  return `${cursor.createdAt}|${cursor.id}`;
}

function decodeCursor(raw: string): PendingQrCursor {
  const [createdAt, id] = raw.split("|");
  if (!createdAt || !id || Number.isNaN(Date.parse(createdAt)) || !z.uuid().safeParse(id).success) {
    throw new AdminValidationError({ cursor: ["invalid"] });
  }
  return { createdAt, id };
}

export async function listPendingQrPayments(
  deps: AdminDeps & { enterRequestScope?: () => Promise<void> },
  input: { cursor?: string; limit?: number } = {},
): Promise<ActionResult<PendingQrPaymentsDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "payments.qr.list", async (db) => {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_";
        (fields[key] ??= []).push(issue.code);
      }
      throw new AdminValidationError(fields);
    }
    const cursor = parsed.data.cursor ? decodeCursor(parsed.data.cursor) : undefined;
    const page = await readPendingQrPayments(db, { cursor, limit: parsed.data.limit });
    const now = (deps.clock?.now() ?? new Date()).getTime();
    const items: PendingQrPaymentDTO[] = page.items.map((row) => ({
      paymentId: row.paymentId,
      orderId: row.orderId,
      publicCode: row.publicCode,
      amountExpected: row.amountExpected,
      currency: row.currency,
      status: row.status,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      // Vencido es solo copy: el estado real lo cambia el cron de Pagos.
      isExpired: row.expiresAt !== null && Date.parse(row.expiresAt) <= now,
    }));
    return {
      items,
      nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
      total: await countPendingQrPayments(db),
    };
  });
}
