import "server-only";
import { z } from "zod";
import { signCloudinaryUpload } from "../../../lib/cloudinary/sign-upload";
import { HOME_UPLOAD_UNAVAILABLE } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { runAdminMutation, type ActionResult, type AdminDeps } from "./admin-mutation";

export const HOME_IMAGE_FORMATS = "jpg,png,webp";
export const HOME_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const HOME_IMAGE_TRANSFORMATION = "c_limit,w_2400,h_2400,q_auto:good,f_auto";
export const HOME_IMAGE_SIGN_LIMIT = { limit: 10, windowMs: 60_000 } as const;

export type HomeImageSignature = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  folder: string;
  allowedFormats: string;
  maxBytes: number;
  transformation: string;
  signature: string;
};

const emptyInput = z.undefined();

/**
 * Firma de subida de imágenes del home. Delega el HMAC en el firmador
 * compartido de `paginas-html`; acá solo van authz, rate limit y auditoría
 * acotada (sin firma ni secreto).
 */
export async function signHomeImageUpload(
  deps: AdminDeps,
): Promise<ActionResult<HomeImageSignature>> {
  return runAdminMutation(deps, undefined, {
    action: "home.image_sign",
    entityType: "storefront_page",
    invalidate: null,
    errorCodes: { unavailable: HOME_UPLOAD_UNAVAILABLE },
    rateLimit: {
      key: (session) => `admin:home_image_sign:${session.userId}`,
      limit: HOME_IMAGE_SIGN_LIMIT.limit,
      windowMs: HOME_IMAGE_SIGN_LIMIT.windowMs,
    },
    schema: emptyInput,
    mutate: async () => {
      const signed = signCloudinaryUpload({
        folderSuffix: "home",
        allowedFormats: HOME_IMAGE_FORMATS,
        maxFileSize: HOME_IMAGE_MAX_BYTES,
        transformation: HOME_IMAGE_TRANSFORMATION,
      });
      if (!signed) throw new BusinessError(HOME_UPLOAD_UNAVAILABLE);
      const transformation = signed.transformation ?? HOME_IMAGE_TRANSFORMATION;
      return {
        entityId: null,
        before: null,
        after: {
          folder: signed.folder,
          allowedFormats: signed.allowedFormats,
          maxBytes: signed.maxFileSize,
        },
        data: {
          cloudName: signed.cloudName,
          apiKey: signed.apiKey,
          timestamp: signed.timestamp,
          folder: signed.folder,
          allowedFormats: signed.allowedFormats,
          maxBytes: signed.maxFileSize,
          transformation,
          signature: signed.signature,
        },
      };
    },
  });
}
