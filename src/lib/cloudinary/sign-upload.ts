import "server-only";
import { createHash } from "node:crypto";

export type CloudinaryUploadConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  uploadFolder: string;
};

export type CloudinaryUploadParams = {
  folderSuffix: "chat" | "content" | "home" | "payments" | "products";
  allowedFormats: string;
  maxFileSize: number;
  publicId?: string;
  transformation?: string;
  timestamp?: number;
};

export type CloudinaryUploadSignature = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  allowedFormats: string;
  maxFileSize: number;
  publicId?: string;
  transformation?: string;
};

const ALLOWED_FOLDER_SUFFIXES: ReadonlySet<string> = new Set(["chat", "content", "home", "payments", "products"]);
const DEFAULT_UPLOAD_FOLDER = "playnexstore";

function nonEmptyEnv(value: string | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? value : null;
}

export function cloudinaryUploadFolder(
  env: Record<string, string | undefined> = process.env,
): string {
  const rawFolder = env.CLOUDINARY_UPLOAD_FOLDER?.trim();
  return rawFolder && rawFolder.length > 0 ? rawFolder : DEFAULT_UPLOAD_FOLDER;
}

export function readCloudinaryUploadConfig(
  env: Record<string, string | undefined> = process.env,
): CloudinaryUploadConfig | null {
  const cloudName = nonEmptyEnv(env.CLOUDINARY_CLOUD_NAME);
  const apiKey = nonEmptyEnv(env.CLOUDINARY_API_KEY);
  const apiSecret = nonEmptyEnv(env.CLOUDINARY_API_SECRET);
  if (!cloudName || !apiKey || !apiSecret) return null;
  return {
    cloudName,
    apiKey,
    apiSecret,
    uploadFolder: cloudinaryUploadFolder(env),
  };
}

export function signCloudinaryUpload(
  params: CloudinaryUploadParams,
  env: Record<string, string | undefined> = process.env,
): CloudinaryUploadSignature | null {
  if (!ALLOWED_FOLDER_SUFFIXES.has(params.folderSuffix)) return null;
  const config = readCloudinaryUploadConfig(env);
  if (!config) return null;

  const folder = `${config.uploadFolder}/${params.folderSuffix}`;
  const timestamp = params.timestamp ?? Math.floor(Date.now() / 1000);
  // `max_file_size` no es parámetro firmable de Cloudinary: viaja en el form pero
  // queda fuera del string que se firma (si entra, Cloudinary responde 401).
  const fields: Record<string, string> = {
    allowed_formats: params.allowedFormats,
    folder,
    timestamp: String(timestamp),
  };
  if (params.publicId !== undefined) {
    fields.public_id = params.publicId;
  }
  if (params.transformation !== undefined) {
    fields.transformation = params.transformation;
  }
  const toSign = Object.keys(fields)
    .sort()
    .map((key) => `${key}=${fields[key]}`)
    .join("&");
  // Cloudinary firma con SHA1(toSign + api_secret), no HMAC-SHA1.
  const signature = createHash("sha1").update(`${toSign}${config.apiSecret}`).digest("hex");

  return {
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    timestamp,
    signature,
    folder,
    allowedFormats: params.allowedFormats,
    maxFileSize: params.maxFileSize,
    ...(params.publicId !== undefined ? { publicId: params.publicId } : {}),
    ...(params.transformation !== undefined ? { transformation: params.transformation } : {}),
  };
}
