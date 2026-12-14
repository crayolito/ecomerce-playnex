import "server-only";
import { z } from "zod";
import {
  IMAGE_UPLOAD_NOT_CONFIGURED,
  PAYMENT_QR_INVALID,
  PAYMENT_QR_NOT_FOUND,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { readCloudinaryUploadConfig } from "../../../lib/cloudinary/sign-upload";
import type { ReadDb } from "../data/payment-config-repository";
import {
  readLatestQrVersion,
  readQrVersionByVersion,
} from "../data/payment-config-repository";
import { buildPaymentQrImageUrl } from "../../payments/domain/payment-qr-url";
import type { ActionResult } from "../data/admin-mutation";
import {
  actionFailure,
  authorizePaymentAdmin,
  validationFailure,
  type PaymentActionDepsBase,
} from "./payment-config-action-guard";

const ACTION = "payment_config.qr.preview";

const previewSchema = z
  .object({
    methodCode: z.enum(["binance_pay"]),
    version: z
      .union([
        z.number().int().min(1).max(1_000_000),
        z
          .string()
          .regex(/^\d+$/)
          .transform((value) => Number(value))
          .refine((n) => Number.isInteger(n) && n >= 1 && n <= 1_000_000),
      ])
      .optional(),
  })
  .strict();

export type ServePaymentQrPreviewDeps = Pick<
  PaymentActionDepsBase,
  "getSessionContext" | "getIp" | "clock" | "securitySink"
> & {
  db: ReadDb;
  env?: Record<string, string | undefined>;
};

export type PaymentQrPreviewDTO = {
  id: string;
  methodCode: string;
  version: number;
  status: "draft" | "published" | "archived";
  url: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
  sha256Hex: string;
};

/**
 * Preview admin-only (U5.5, AC-PC-17): valida sesión admin y versión del
 * método; construye URL determinística server-side con `cloudName` validado.
 * No descarga ni verifica bytes (la verificación ocurre al publicar/rollback).
 */
export async function servePaymentQrPreview(
  raw: unknown,
  deps: ServePaymentQrPreviewDeps,
): Promise<ActionResult<PaymentQrPreviewDTO>> {
  try {
    await authorizePaymentAdmin(
      {
        getSessionContext: deps.getSessionContext,
        getIp: deps.getIp,
        clock: deps.clock,
        securitySink: deps.securitySink,
      },
      ACTION,
    );
    const parsed = previewSchema.safeParse(raw ?? {});
    if (!parsed.success) throw validationFailure(parsed.error);
    const env = deps.env ?? process.env;
    const config = readCloudinaryUploadConfig(env);
    if (!config) throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);

    const version =
      parsed.data.version === undefined
        ? await readLatestQrVersion(deps.db, parsed.data.methodCode)
        : await readQrVersionByVersion(
            deps.db,
            parsed.data.methodCode,
            parsed.data.version,
          );
    if (!version) throw new BusinessError(PAYMENT_QR_NOT_FOUND);
    const url = buildPaymentQrImageUrl({
      cloudName: config.cloudName,
      version: version.version,
      publicId: version.publicId,
      format: version.format,
    });
    if (!url) throw new BusinessError(PAYMENT_QR_INVALID);
    return {
      ok: true,
      data: {
        id: version.id,
        methodCode: version.methodCode,
        version: version.version,
        status: version.status,
        url,
        format: version.format,
        width: version.width,
        height: version.height,
        bytes: version.bytes,
        sha256Hex: version.sha256Hex,
      },
    };
  } catch (error) {
    return actionFailure(error, ACTION);
  }
}
