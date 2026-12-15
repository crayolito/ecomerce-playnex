import "server-only";
import { z } from "zod";
import {
  IMAGE_UPLOAD_NOT_CONFIGURED,
  PAYMENT_ALERT_NOT_CONFIGURED,
  PAYMENT_CONFIG_CONFLICT,
  PAYMENT_QR_INVALID,
} from "../../../lib/errors/codes";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { BusinessError } from "../../../lib/errors/problem";
import { consumeReauthProof } from "../../../lib/auth/reauth";
import { readCloudinaryUploadConfig } from "../../../lib/cloudinary/sign-upload";
import { invalidatePublishedPaymentQr } from "../../payments/application/published-payment-qr-cache";
import { validateImageReference } from "../../../components/admin/image-field/validate-image";
import {
  PAYMENT_QR_MAX_BYTES,
  PAYMENT_QR_MAX_DIMENSION,
  PAYMENT_QR_MAX_PIXELS,
  PAYMENT_QR_MIN_DIMENSION,
  validatePaymentQrMetadata,
} from "../../payments/domain/qr-image-validation";
import {
  PAYMENT_CONFIG_ALERT_TYPE,
  paymentConfigAlertDedupKey,
  paymentConfigAlertPayloadSchema,
} from "../../../lib/email/payment-config-alert-contract";
import type { ActionResult } from "../data/admin-mutation";
import {
  insertAuditLog,
  insertEmailJob,
  insertPaymentQrVersion,
  lockPaymentQrMethod,
  nextPaymentQrVersion,
  readSupportEmail,
} from "../data/payment-config-repository";
import { requireReauthProofId } from "./payment-config-reauth";
import {
  actionFailure,
  authorizePaymentAdmin,
  enforcePaymentRateLimits,
  isPgUniqueViolation,
  validationFailure,
  type PaymentActionDepsBase,
} from "./payment-config-action-guard";
import {
  toPaymentQrVersionDTO,
  type PaymentQrVersionDTO,
} from "./payment-qr-dto";

const ACTION = "payments.qr.version.create";
const ATTACH_RATE_LIMIT = 30;
const ATTACH_RATE_WINDOW_MS = 60_000;

const attachSchema = z
  .object({
    methodCode: z.enum(["binance_pay"]),
    publicId: z.string().min(1).max(512),
    format: z.string().min(1).max(16),
    width: z.number().int(),
    height: z.number().int(),
    bytes: z.number().int(),
    sha256: z.string().min(1).max(128),
    reauthProofId: z.string().uuid().optional(),
  })
  .strict();

export type AttachPaymentQrVersionDeps = PaymentActionDepsBase & {
  env?: Record<string, string | undefined>;
  invalidateQr?: (methodCode: string) => void;
};

/**
 * Adjunta una versión borrador (U5.2, AC-PC-16/17): sin fetch de red, valida
 * metadata con dominio QR + ImageField, crea draft max+1 en TX con audit/job.
 */
export async function attachPaymentQrVersion(
  raw: unknown,
  deps: AttachPaymentQrVersionDeps,
): Promise<ActionResult<PaymentQrVersionDTO>> {
  try {
    const ctx = await authorizePaymentAdmin(deps, ACTION);
    enforcePaymentRateLimits(ctx, {
      action: ACTION,
      ownKey: `payment_qr:attach:${ctx.session.userId}`,
      ownLimit: ATTACH_RATE_LIMIT,
      ownWindowMs: ATTACH_RATE_WINDOW_MS,
      clock: deps.clock,
    });
    const parsed = attachSchema.safeParse(raw ?? {});
    if (!parsed.success) throw validationFailure(parsed.error);
    const proofId = requireReauthProofId(parsed.data);
    const input = parsed.data;

    const env = deps.env ?? process.env;
    const config = readCloudinaryUploadConfig(env);
    if (!config) throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);

    const metadata = validatePaymentQrMetadata(
      {
        publicId: input.publicId,
        format: input.format,
        width: input.width,
        height: input.height,
        bytes: input.bytes,
        sha256: input.sha256,
      },
      { uploadFolder: config.uploadFolder },
    );
    if (!metadata.ok) throw new BusinessError(PAYMENT_QR_INVALID, metadata.reason);

    const formatLower = input.format.toLowerCase();
    const imageFieldCheck = validateImageReference(
      {
        kind: "cloudinary",
        publicId: input.publicId,
        format: formatLower,
        width: input.width,
        height: input.height,
        bytes: input.bytes,
      },
      {
        mode: "cloudinary-only",
        constraints: {
          allowedFormats: ["jpg", "jpeg", "png"],
          maxBytes: PAYMENT_QR_MAX_BYTES,
          minWidth: PAYMENT_QR_MIN_DIMENSION,
          maxWidth: PAYMENT_QR_MAX_DIMENSION,
          minHeight: PAYMENT_QR_MIN_DIMENSION,
          maxHeight: PAYMENT_QR_MAX_DIMENSION,
          maxPixels: PAYMENT_QR_MAX_PIXELS,
        },
        cloudName: config.cloudName,
        expectedFolder: `${config.uploadFolder}/payments`,
      },
    );
    if (!imageFieldCheck.ok) throw new BusinessError(PAYMENT_QR_INVALID, imageFieldCheck.code);

    const sha256Hex = input.sha256.toLowerCase();
    const correlationId = ctx.correlationId ?? newCorrelationId();

    const client = await deps.pool.connect();
    let dto: PaymentQrVersionDTO;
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
        const supportEmail = await readSupportEmail(client);
        if (!supportEmail) throw new BusinessError(PAYMENT_ALERT_NOT_CONFIGURED);

        await lockPaymentQrMethod(client, input.methodCode);
        const nextVersion = await nextPaymentQrVersion(client, input.methodCode);
        const created = await insertPaymentQrVersion(client, {
          methodCode: input.methodCode,
          version: nextVersion,
          status: "draft",
          publicId: input.publicId,
          format: formatLower,
          width: input.width,
          height: input.height,
          bytes: input.bytes,
          sha256: Buffer.from(sha256Hex, "hex"),
          createdBy: ctx.session.userId,
          createdAt: ctx.at,
        });

        const auditId = await insertAuditLog(client, {
          actorUserId: ctx.session.userId,
          action: ACTION,
          entityType: "payment_qr_version",
          entityId: created.id,
          before: null,
          after: {
            status: "draft",
            version: created.version,
            publicId: created.publicId,
            format: created.format,
            width: created.width,
            height: created.height,
            bytes: created.bytes,
            sha256: created.sha256Hex,
          },
          ip: ctx.ip,
          nowIso: ctx.at,
          correlationId,
        });

        await insertEmailJob(client, {
          type: PAYMENT_CONFIG_ALERT_TYPE,
          payload: paymentConfigAlertPayloadSchema.parse({
            methodCode: input.methodCode,
            entityKind: "qr",
            version: created.version,
            change: "created",
            sha256: created.sha256Hex,
            actorUserId: ctx.session.userId,
            at: ctx.at,
            correlationId,
          }),
          dedupKey: paymentConfigAlertDedupKey(auditId),
          nowIso: ctx.at,
        });

        await client.query("COMMIT");
        dto = toPaymentQrVersionDTO(created);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        if (isPgUniqueViolation(error)) {
          throw new BusinessError(PAYMENT_CONFIG_CONFLICT);
        }
        throw error;
      }
    } finally {
      client.release();
    }

    (deps.invalidateQr ?? invalidatePublishedPaymentQr)(input.methodCode);
    return { ok: true, data: dto };
  } catch (error) {
    return actionFailure(error, ACTION);
  }
}
