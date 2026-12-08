import { z } from "zod";
import { getPool } from "../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../lib/errors/problem";
import { UNAUTHENTICATED, VALIDATION_FAILED } from "../../../../lib/errors/codes";
import { getSession } from "../../../../lib/session/get-session";

export const runtime = "nodejs";

const INSTANCE = "/api/account/profile";

/**
 * Allowlist estricta (AC-P9/U12): solo `fullName` y `phone`. `email`, `role` y
 * `status` se rechazan con `VALIDATION_FAILED` si vienen en el body.
 */
const BodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^[+0-9()\s-]{6,20}$/)
      .nullable()
      .optional(),
  })
  .strict();

export async function PATCH(req: Request): Promise<Response> {
  const pool = getPool();
  const session = await getSession({ pool });
  if (!session) {
    return toProblemResponse(new BusinessError(UNAUTHENTICATED), { instance: INSTANCE });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return toProblemResponse(new BusinessError(VALIDATION_FAILED, "Body inválido"), {
      instance: INSTANCE,
    });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() || "_";
      fields[key] = fields[key] ? [...fields[key], issue.code] : [issue.code];
    }
    return toProblemResponse(
      new BusinessError(VALIDATION_FAILED, "Datos inválidos", undefined, fields),
      { instance: INSTANCE },
    );
  }
  if (parsed.data.fullName === undefined && parsed.data.phone === undefined) {
    return toProblemResponse(
      new BusinessError(VALIDATION_FAILED, "Nada para actualizar"),
      { instance: INSTANCE },
    );
  }

  const result = await pool.query<{ full_name: string | null; phone: string | null }>(
    `UPDATE users
        SET full_name = COALESCE($2, full_name),
            phone = CASE WHEN $3::boolean THEN $4 ELSE phone END,
            updated_at = now()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING full_name, phone`,
    [
      session.userId,
      parsed.data.fullName ?? null,
      parsed.data.phone !== undefined,
      parsed.data.phone ?? null,
    ],
  );
  const row = result.rows[0];
  if (!row) {
    return toProblemResponse(new BusinessError(UNAUTHENTICATED), { instance: INSTANCE });
  }

  return Response.json(
    { data: { fullName: row.full_name, phone: row.phone } },
    { headers: { "Cache-Control": "no-store" } },
  );
}
