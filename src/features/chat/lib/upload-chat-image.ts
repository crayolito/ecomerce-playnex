import {
  IMAGE_TOO_LARGE,
  IMAGE_TYPE_NOT_ALLOWED,
  IMAGE_UPLOAD_FAILED,
  ImageFieldFailure,
  imageFieldErrorMessage,
} from "@/components/admin/image-field/codes";
import type { ImageFieldConstraints, UploadSignature } from "@/components/admin/image-field/types";
import {
  validateImageFileMetadata,
  validateUploadSignature,
} from "@/components/admin/image-field/validate-image";
import { uploadToCloudinaryWithVersion } from "@/components/admin/image-field/upload-to-cloudinary";
import {
  CHAT_IMAGE_ALLOWED_FORMATS,
  CHAT_IMAGE_MAX_BYTES,
  chatApiErrorMessage,
} from "./chat-ui";

export const CHAT_IMAGE_CONSTRAINTS: ImageFieldConstraints = {
  allowedFormats: [...CHAT_IMAGE_ALLOWED_FORMATS],
  maxBytes: CHAT_IMAGE_MAX_BYTES,
};

export type ChatImageAttachmentInput = {
  publicId: string;
  version: number;
  width: number;
  height: number;
  format: string;
  bytes: number;
};

export type ChatImageFileCheck =
  | { ok: true; format: string }
  | { ok: false; message: string };

/** Valida tipo MIME y tamaño (≤ 5 MB) antes de crear la vista previa. */
export function validateChatImageFile(file: {
  type: string;
  size: number;
}): ChatImageFileCheck {
  const checked = validateImageFileMetadata(
    { mimeType: file.type, byteSize: file.size },
    CHAT_IMAGE_CONSTRAINTS,
  );
  if (!checked.ok) {
    if (checked.code === IMAGE_TOO_LARGE) {
      return { ok: false, message: "La imagen supera los 5 MB permitidos." };
    }
    if (checked.code === IMAGE_TYPE_NOT_ALLOWED) {
      return { ok: false, message: "Solo se permiten imágenes JPG, PNG o WebP." };
    }
    return { ok: false, message: imageFieldErrorMessage(checked.code) };
  }
  return { ok: true, format: checked.value.format };
}

function imageErrorCopy(code: string, detail: string | null = null): string {
  switch (code) {
    case "CHAT_RATE_LIMITED":
    case "CHAT_CONVERSATION_CLOSED":
    case "CHAT_NOT_PARTICIPANT":
    case "CHAT_ORDER_ACCESS_DENIED":
    case "CHAT_CONVERSATION_NOT_FOUND":
    case "IMAGE_UPLOAD_NOT_CONFIGURED":
    case "VALIDATION_FAILED":
      return chatApiErrorMessage(code, detail);
    case "IMAGE_TOO_LARGE":
      return "La imagen supera los 5 MB permitidos.";
    case "IMAGE_TYPE_NOT_ALLOWED":
      return "Solo se permiten imágenes JPG, PNG o WebP.";
    case "IMAGE_EMPTY":
      return "Elegí un archivo de imagen válido.";
    case "IMAGE_SIGNATURE_INVALID":
      return "No pudimos validar la firma de subida. Intenta de nuevo.";
    default:
      return imageFieldErrorMessage(code);
  }
}

type SignatureRequestResult =
  | { ok: true; signature: UploadSignature }
  | { ok: false; message: string };

async function requestChatImageSignature(
  conversationId: string,
  headers: HeadersInit,
): Promise<SignatureRequestResult> {
  try {
    const res = await fetch(
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/image-sign`,
      {
        method: "POST",
        headers,
        cache: "no-store",
      },
    );
    const body = (await res.json().catch(() => ({}))) as {
      data?: unknown;
      code?: string;
      detail?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        message: imageErrorCopy(body.code ?? "IMAGE_UPLOAD_FAILED", body.detail ?? null),
      };
    }
    if (body.data === undefined) {
      return { ok: false, message: imageFieldErrorMessage(IMAGE_UPLOAD_FAILED) };
    }
    const checked = validateUploadSignature(
      { ok: true, data: body.data },
      CHAT_IMAGE_CONSTRAINTS,
    );
    if (!checked.ok) {
      return { ok: false, message: imageErrorCopy(checked.code) };
    }
    return { ok: true, signature: checked.value };
  } catch {
    return {
      ok: false,
      message: "No pudimos conectar con el servidor para subir la imagen.",
    };
  }
}

export type ChatImageUploadResult =
  | { ok: true; attachment: ChatImageAttachmentInput }
  | { ok: false; message: string };

/**
 * Flujo de adjunto del chat: valida metadata local, pide la firma a
 * `POST /api/chat/conversations/[id]/image-sign`, sube directo a Cloudinary con
 * el helper del repo y devuelve el adjunto allowlist que espera el POST de
 * mensajes (`{ publicId, version, width, height, format, bytes }`).
 */
export async function uploadChatImage(args: {
  conversationId: string;
  file: File;
  headers: HeadersInit;
}): Promise<ChatImageUploadResult> {
  const metadata = validateChatImageFile(args.file);
  if (!metadata.ok) return { ok: false, message: metadata.message };

  const signed = await requestChatImageSignature(args.conversationId, args.headers);
  if (!signed.ok) return signed;

  try {
    const uploaded = await uploadToCloudinaryWithVersion({
      file: args.file,
      signature: signed.signature,
      constraints: CHAT_IMAGE_CONSTRAINTS,
    });
    if (
      uploaded.width === null ||
      uploaded.height === null ||
      uploaded.bytes === null ||
      uploaded.width <= 0 ||
      uploaded.height <= 0 ||
      uploaded.bytes <= 0
    ) {
      return { ok: false, message: imageFieldErrorMessage(IMAGE_UPLOAD_FAILED) };
    }
    return {
      ok: true,
      attachment: {
        publicId: uploaded.publicId,
        version: uploaded.version,
        width: uploaded.width,
        height: uploaded.height,
        format: uploaded.format,
        bytes: uploaded.bytes,
      },
    };
  } catch (error) {
    if (error instanceof ImageFieldFailure) {
      return { ok: false, message: imageErrorCopy(error.code) };
    }
    return { ok: false, message: imageFieldErrorMessage(IMAGE_UPLOAD_FAILED) };
  }
}
