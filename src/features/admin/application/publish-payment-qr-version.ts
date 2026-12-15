import "server-only";
import { z } from "zod";
import {
  IMAGE_UPLOAD_NOT_CONFIGURED,
  PAYMENT_ALERT_NOT_CONFIGURED,
  PAYMENT_CONFIG_CONFLICT,
  PAYMENT_QR_INVALID,
  PAYMENT_QR_NOT_FOUND,
} from "../../../lib/errors/codes";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { BusinessError } from "../../../lib/errors/problem";
import { consumeReauthProof } from "../../../lib/auth/reauth";
import { invalidatePublishedPaymentQr } from "../../payments/application/published-payment-qr-cache";
import {
  PAYMENT_CONFIG_ALERT_TYPE,
  paymentConfigAlertDedupKey,
  paymentConfigAlertPayloadSchema,
} from "../../../lib/email/payment-config-alert-contract";
import type { ActionResult } from "../data/admin-mutation";
import {
  archivePublishedQrVersion,
  insertAuditLog,
  insertEmailJob,
  lockPaymentQrMethod,
  publishQrDraftVersion,
  readPublishedQrVersionForUpdate,
  readQrVersionById,
  readQrVersionForUpdate,
  readSupportEmail,
} from "../data/payment-config-repository";
import {
  verifyPaymentQrBytes,
  type VerifyPaymentQrBytesDeps,
  type VerifyPaymentQrBytesResult,
} from "./verify-payment-qr-bytes";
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

const ACTION = "payments.qr.publish";
const PUBLISH_RATE_LIMIT = 20;
const PUBLISH_RATE_WINDOW_MS = 60_000;

const publishSchema = z
  .object({
    methodCode: z.enum(["binance_pay"]),
    versionId: z.string().uuid(),
    expectedVersion: z.number().int().min(0).max(1_000_000),
    reauthProofId: z.string().uuid().optional(),
  })
  .strict();

export type PublishPaymentQrVersionDeps = PaymentActionDepsBase & {
  env?: Record<string, string | undefined>;
  fetchImpl?: VerifyPaymentQrBytesDeps["fetchImpl"];
  timeoutMs?: number;
  verifyQr?: (input: {
    publicId: string;
    expectedSha256: string;
    format: string;
  }) => Promise<VerifyPaymentQrBytesResult>;
  invalidateQr?: (methodCode: string) => void;
};

/**
 * Publica un draft (U5.3, AC-PC-18/30): verifica bytes ANTES de consumir proof
 * o mutar; luego TX con lock, expectedVersion, archivo de la publicada actual,
 * publicación, audit y job outbox.
 */
export async function publishPaymentQrVersion(
  raw: unknown,
  deps: PublishPaymentQrVersionDeps,
): Promise<ActionResult<PaymentQrVersionDTO>> {
  try {
    const ctx = await authorizePaymentAdmin(deps, ACTION);
    enforcePaymentRateLimits(ctx, {
      action: ACTION,
      ownKey: `payment_qr:publish:${ctx.session.userId}`,
      ownLimit: PUBLISH_RATE_LIMIT,
      ownWindowMs: PUBLISH_RATE_WINDOW_MS,
      clock: deps.clock,
    });
    const parsed = publishSchema.safeParse(raw ?? {});
    if (!parsed.success) throw validationFailure(parsed.error);
    const proofId = requireReauthProofId(parsed.data);
    const input = parsed.data;

    const candidate = await readQrVersionById(
      deps.pool,
      input.methodCode,
      input.versionId,
    );
    if (!candidate) throw new BusinessError(PAYMENT_QR_NOT_FOUND);
    if (candidate.status !== "draft") {
      throw new BusinessError(PAYMENT_CONFIG_CONFLICT);
    }

    const verify =
      deps.verifyQr ??
      ((verifyInput) =>
        verifyPaymentQrBytes(verifyInput, {
          env: deps.env,
          fetchImpl: deps.fetchImpl,
          timeoutMs: deps.timeoutMs,
        }));
    const verified = await verify({
      publicId: candidate.publicId,
      expectedSha256: candidate.sha256Hex,
      format: candidate.format,
    });
    if (!verified.ok) {
      if (verified.code === IMAGE_UPLOAD_NOT_CONFIGURED) {
        throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);
      }
      throw new BusinessError(PAYMENT_QR_INVALID, verified.reason);
    }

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
          scope: "payment_qr:publish",
          now: ctx.now,
        });
        const supportEmail = await readSupportEmail(client);
        if (!supportEmail) throw new BusinessError(PAYMENT_ALERT_NOT_CONFIGURED);

        await lockPaymentQrMethod(client, input.methodCode);
        const target = await readQrVersionForUpdate(
          client,
          input.methodCode,
          input.versionId,
        );
        if (!target) throw new BusinessError(PAYMENT_QR_NOT_FOUND);
        if (target.status !== "draft") {
          throw new BusinessError(PAYMENT_CONFIG_CONFLICT);
        }
        const current = await readPublishedQrVersionForUpdate(
          client,
          input.methodCode,
        );
        const currentPublishedVersion = current?.version ?? 0;
        if (currentPublishedVersion !== input.expectedVersion) {
          throw new BusinessError(PAYMENT_CONFIG_CONFLICT);
        }

        if (current) {
          await archivePublishedQrVersion(client, input.methodCode, ctx.at);
        }
        const published = await publishQrDraftVersion(client, {
          methodCode: input.methodCode,
          versionId: target.id,
          publishedBy: ctx.session.userId,
          publishedAt: ctx.at,
        });
        if (!published) throw new BusinessError(PAYMENT_CONFIG_CONFLICT);

        const auditId = await insertAuditLog(client, {
          actorUserId: ctx.session.userId,
          action: ACTION,
          entityType: "payment_qr_version",
          entityId: published.id,
          before: {
            status: "draft",
            version: target.version,
            publicId: target.publicId,
            format: target.format,
            sha256: target.sha256Hex,
          },
          after: {
            status: "published",
            version: published.version,
            previousPublishedVersion: current?.version ?? null,
            publicId: published.publicId,
            format: published.format,
            sha256: published.sha256Hex,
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
            version: published.version,
            change: "published",
            sha256: published.sha256Hex,
            actorUserId: ctx.session.userId,
            at: ctx.at,
            correlationId,
          }),
          dedupKey: paymentConfigAlertDedupKey(auditId),
          nowIso: ctx.at,
        });

        await client.query("COMMIT");
        dto = toPaymentQrVersionDTO(published);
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
