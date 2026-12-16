import { z } from "zod";
import { getPool } from "../../../../lib/db/pool";
import { BusinessError } from "../../../../lib/errors/problem";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { UNAUTHENTICATED, VALIDATION_FAILED } from "../../../../lib/errors/codes";
import { getSession } from "../../../../lib/session/get-session";
import { updateAccountProfile } from "../../../../lib/account/queries/account-profile";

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
  try {
    const pool = getPool();
    const session = await getSession({ pool });
    if (!session) {
      return toProblemResponseForRequest({
        error: new BusinessError(UNAUTHENTICATED),
        request: req,
        instance: INSTANCE,
        event: "account.profile.update.failed",
      });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return toProblemResponseForRequest({
        error: new BusinessError(VALIDATION_FAILED, "Body inválido"),
        request: req,
        instance: INSTANCE,
        event: "account.profile.update.failed",
      });
    }
    const parsed = BodySchema.safeParse(body);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() || "_";
        fields[key] = fields[key] ? [...fields[key], issue.code] : [issue.code];
      }
      return toProblemResponseForRequest({
        error: new BusinessError(VALIDATION_FAILED, "Datos inválidos", undefined, fields),
        request: req,
        instance: INSTANCE,
        event: "account.profile.update.failed",
      });
    }
    if (parsed.data.fullName === undefined && parsed.data.phone === undefined) {
      return toProblemResponseForRequest({
        error: new BusinessError(VALIDATION_FAILED, "Nada para actualizar"),
        request: req,
        instance: INSTANCE,
        event: "account.profile.update.failed",
      });
    }

    const updated = await updateAccountProfile(pool, session.userId, {
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
    });
    if (!updated) {
      return toProblemResponseForRequest({
        error: new BusinessError(UNAUTHENTICATED),
        request: req,
        instance: INSTANCE,
        event: "account.profile.update.failed",
      });
    }

    return withRequestCorrelation(
      Response.json(
        { data: { fullName: updated.fullName, phone: updated.phone } },
        { headers: { "Cache-Control": "no-store" } },
      ),
      req,
    );
  } catch (error) {
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "account.profile.update.failed",
    });
  }
}
