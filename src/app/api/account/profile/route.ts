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
import {
  loadUserAvatar,
  loadUserProfile,
  updateUserAvatar,
} from "../../../../features/account/server/user-avatar";
import { MICHI_AVATAR_SRCS } from "../../../../features/account/lib/michi-avatars";

export const runtime = "nodejs";

const INSTANCE = "/api/account/profile";

/**
 * Allowlist estricta (AC-P9/U12 + S15): solo `fullName`, `phone` y `avatar`.
 * `email`, `role` y `status` se rechazan con `VALIDATION_FAILED` si vienen.
 * `avatar` solo acepta los presets `/michis/michiN.jpg` o `null` (default).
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
    avatar: z.enum(MICHI_AVATAR_SRCS).nullable().optional(),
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
    const hasProfileFields =
      parsed.data.fullName !== undefined || parsed.data.phone !== undefined;
    const hasAvatar = parsed.data.avatar !== undefined;
    if (!hasProfileFields && !hasAvatar) {
      return toProblemResponseForRequest({
        error: new BusinessError(VALIDATION_FAILED, "Nada para actualizar"),
        request: req,
        instance: INSTANCE,
        event: "account.profile.update.failed",
      });
    }

    let updatedProfile:
      | { fullName: string | null; phone: string | null }
      | null = null;
    if (hasProfileFields) {
      updatedProfile = await updateAccountProfile(pool, session.userId, {
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
      });
      if (!updatedProfile) {
        return toProblemResponseForRequest({
          error: new BusinessError(UNAUTHENTICATED),
          request: req,
          instance: INSTANCE,
          event: "account.profile.update.failed",
        });
      }
    }

    let avatar: string | null;
    if (hasAvatar) {
      const updatedAvatar = await updateUserAvatar(
        pool,
        session.userId,
        parsed.data.avatar ?? null,
      );
      if (!updatedAvatar) {
        return toProblemResponseForRequest({
          error: new BusinessError(UNAUTHENTICATED),
          request: req,
          instance: INSTANCE,
          event: "account.profile.update.failed",
        });
      }
      avatar = updatedAvatar.avatar;
    } else {
      avatar = await loadUserAvatar(pool, session.userId);
    }

    const profile = updatedProfile ?? (await loadUserProfile(pool, session.userId));
    if (!profile) {
      return toProblemResponseForRequest({
        error: new BusinessError(UNAUTHENTICATED),
        request: req,
        instance: INSTANCE,
        event: "account.profile.update.failed",
      });
    }

    return withRequestCorrelation(
      Response.json(
        {
          data: {
            fullName: profile.fullName,
            phone: profile.phone,
            avatar,
          },
        },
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