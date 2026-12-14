import "server-only";
import { z } from "zod";
import {
  IMAGE_UPLOAD_NOT_CONFIGURED,
  RATE_LIMITED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { consumeReauthProof } from "../../../lib/auth/reauth";
import {
  readCloudinaryUploadConfig,
  signCloudinaryUpload,
  type CloudinaryUploadSignature,
} from "../../../lib/cloudinary/sign-upload";
import { PAYMENT_QR_MAX_BYTES } from "../../payments/domain/qr-image-validation";
import type { ActionResult } from "../data/admin-mutation";
import { requireReauthProofId } from "./payment-config-reauth";
import {
  actionFailure,
  authorizePaymentAdmin,
  enforcePaymentRateLimits,
  validationFailure,
  type PaymentActionDepsBase,
} from "./payment-config-action-guard";

const ACTION = "payment_config.qr.sign_upload";
const UPLOAD_RATE_LIMIT = 10;
const UPLOAD_RATE_WINDOW_MS = 60_000;

const signSchema = z
  .object({
    reauthProofId: z.string().uuid().optional(),
  })
  .strict();

export type SignPaymentQrUploadDeps = PaymentActionDepsBase & {
  env?: Record<string, string | undefined>;
  signer?: typeof signCloudinaryUpload;
};

/**
 * Firma subida de QR (U5.1, AC-PC-15): authz admin → rate limits (global 30/min
 * + propio 10/min) → Zod strict → proof scope `payment_qr:upload` consumido →
 * firmador compartido con allowlist payments, solo jpg/png y 5 MB.
 */
export async function signPaymentQrUpload(
  raw: unknown,
  deps: SignPaymentQrUploadDeps,
): Promise<ActionResult<CloudinaryUploadSignature>> {
  try {
    const ctx = await authorizePaymentAdmin(deps, ACTION);
    enforcePaymentRateLimits(ctx, {
      action: ACTION,
      ownKey: `payment_qr:upload:${ctx.session.userId}`,
      ownLimit: UPLOAD_RATE_LIMIT,
      ownWindowMs: UPLOAD_RATE_WINDOW_MS,
      clock: deps.clock,
    });
    const parsed = signSchema.safeParse(raw ?? {});
    if (!parsed.success) throw validationFailure(parsed.error);
    const proofId = requireReauthProofId(parsed.data);

    const env = deps.env ?? process.env;
    if (!readCloudinaryUploadConfig(env)) {
      throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);
    }
    const signer = deps.signer ?? signCloudinaryUpload;
    const signature = signer(
      {
        folderSuffix: "payments",
        allowedFormats: "jpg,png",
        maxFileSize: PAYMENT_QR_MAX_BYTES,
      },
      env as NodeJS.ProcessEnv,
    );
    if (!signature) throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);

    const client = await deps.pool.connect();
    try {
      await client.query("BEGIN");
      try {
        await consumeReauthProof(client, {
          proofId,
          userId: ctx.session.userId,
          sessionId: ctx.sessionId,
          scope: "payment_qr:upload",
          now: ctx.now,
        });
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    } finally {
      client.release();
    }

    // Allowlist explícita de campos públicos: nunca apiSecret.
    return {
      ok: true,
      data: {
        cloudName: signature.cloudName,
        apiKey: signature.apiKey,
        timestamp: signature.timestamp,
        signature: signature.signature,
        folder: signature.folder,
        allowedFormats: signature.allowedFormats,
        maxFileSize: signature.maxFileSize,
        ...(signature.transformation !== undefined
          ? { transformation: signature.transformation }
          : {}),
      },
    };
  } catch (error) {
    if (error instanceof BusinessError && error.code === RATE_LIMITED) {
      return actionFailure(error, ACTION);
    }
    return actionFailure(error, ACTION);
  }
}
