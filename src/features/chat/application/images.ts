import "server-only";
import {
  CHAT_CONVERSATION_CLOSED,
  CHAT_IMAGE_INVALID,
  IMAGE_UPLOAD_NOT_CONFIGURED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import {
  cloudinaryUploadFolder,
  readCloudinaryUploadConfig,
  signCloudinaryUpload,
  type CloudinaryUploadSignature,
} from "../../../lib/cloudinary/sign-upload";
import {
  DEFAULT_ALLOWED_FORMATS,
  DEFAULT_MAX_BYTES,
  validateImageReference,
} from "../../../components/admin/image-field/validate-image";
import type { Queryable } from "../../entrega/data/db";
import type { ChatViewer } from "../domain/types";
import { ChatRateLimitedError } from "../domain/errors";
import { requireConversationAccess } from "./access";

export const CHAT_IMAGE_MAX_BYTES = DEFAULT_MAX_BYTES;
export const CHAT_IMAGE_ALLOWED_FORMATS = DEFAULT_ALLOWED_FORMATS;
/** Lo que se firma en Cloudinary: JPG cubre jpeg. */
export const CHAT_IMAGE_SIGN_FORMATS = "jpg,png,webp";
export const CHAT_IMAGE_SIGN_LIMIT = 30;
export const CHAT_IMAGE_SIGN_WINDOW_MS = 60_000;

export type ChatImageAttachment = {
  publicId: string;
  version: number;
  width: number;
  height: number;
  format: string;
  bytes: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * Valida el adjunto que manda el cliente al crear el mensaje. Allowlist de
 * campos (no `secure_url` ni URLs arbitrarias), formato JPG/PNG/WebP, ≤5 MB,
 * dimensiones > 0 y prefijo de carpeta Cloudinary esperado (`<folder>/chat/`).
 */
export function normalizeChatImageAttachment(
  raw: unknown,
  env: Record<string, string | undefined> = process.env,
): ChatImageAttachment | null {
  if (!isRecord(raw)) return null;
  const allowedKeys = new Set(["publicId", "version", "width", "height", "format", "bytes"]);
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key)) return null;
  }
  const version = positiveInt(raw.version);
  const width = positiveInt(raw.width);
  const height = positiveInt(raw.height);
  const bytes = positiveInt(raw.bytes);
  if (version === null || width === null || height === null || bytes === null) return null;
  if (typeof raw.publicId !== "string" || typeof raw.format !== "string") return null;

  const expectedFolder = `${cloudinaryUploadFolder(env)}/chat`;
  const checked = validateImageReference(
    {
      kind: "cloudinary",
      publicId: raw.publicId,
      format: raw.format,
      width,
      height,
      bytes,
    },
    {
      mode: "cloudinary-only",
      constraints: {
        allowedFormats: [...CHAT_IMAGE_ALLOWED_FORMATS],
        maxBytes: CHAT_IMAGE_MAX_BYTES,
      },
      expectedFolder,
    },
  );
  if (!checked.ok || checked.value.kind !== "cloudinary") return null;
  const value = checked.value;
  if (value.width === null || value.height === null || value.bytes === null) return null;
  return {
    publicId: value.publicId,
    version,
    width: value.width,
    height: value.height,
    format: value.format,
    bytes: value.bytes,
  };
}

export type ChatImageSignatureDTO = Pick<
  CloudinaryUploadSignature,
  | "cloudName"
  | "apiKey"
  | "timestamp"
  | "signature"
  | "folder"
  | "allowedFormats"
  | "maxFileSize"
>;

/**
 * Firma de subida para imágenes del chat: autoriza viewer de la conversación
 * abierta (sesión dueño/admin o token invitado/order), rate limit por actor y
 * firma con sufijo `chat`. Nunca devuelve `apiSecret`.
 */
export async function signChatImageUpload(
  db: Queryable,
  input: {
    conversationId: string;
    viewer: ChatViewer;
    env?: Record<string, string | undefined>;
  },
): Promise<ChatImageSignatureDTO> {
  const row = await requireConversationAccess(db, input.conversationId, input.viewer);
  if (row.status !== "open") throw new BusinessError(CHAT_CONVERSATION_CLOSED);

  const actor =
    input.viewer.kind === "user"
      ? `chat:image-sign:${row.id}:user:${input.viewer.userId}`
      : `chat:image-sign:${row.id}:guest`;
  const limit = checkRateLimit({
    key: actor,
    limit: CHAT_IMAGE_SIGN_LIMIT,
    windowMs: CHAT_IMAGE_SIGN_WINDOW_MS,
  });
  if (!limit.allowed) throw new ChatRateLimitedError(limit.retryAfterSec);

  const env = input.env ?? process.env;
  if (!readCloudinaryUploadConfig(env)) {
    throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);
  }
  const signed = signCloudinaryUpload(
    {
      folderSuffix: "chat",
      allowedFormats: CHAT_IMAGE_SIGN_FORMATS,
      maxFileSize: CHAT_IMAGE_MAX_BYTES,
    },
    env,
  );
  if (!signed) throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);

  return {
    cloudName: signed.cloudName,
    apiKey: signed.apiKey,
    timestamp: signed.timestamp,
    signature: signed.signature,
    folder: signed.folder,
    allowedFormats: signed.allowedFormats,
    maxFileSize: signed.maxFileSize,
  };
}

export function assertChatImage(attachment: ChatImageAttachment | null): ChatImageAttachment {
  if (!attachment) throw new BusinessError(CHAT_IMAGE_INVALID);
  return attachment;
}
