export type ImageFieldMode = "upload-or-url" | "cloudinary-only";

export type CloudinaryImageValue = {
  kind: "cloudinary";
  publicId: string;
  secureUrl: string;
  format: string;
  width: number | null;
  height: number | null;
  bytes: number | null;
};

export type ExternalImageValue = {
  kind: "external";
  url: string;
  width: number | null;
  height: number | null;
};

export type ImageFieldValue = CloudinaryImageValue | ExternalImageValue;

export type ImageFieldState = {
  value: ImageFieldValue | null;
  alt: string;
};

export type ImageFieldConstraints = {
  allowedFormats?: readonly string[];
  maxBytes?: number;
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  maxPixels?: number;
  maxUrlLength?: number;
};

export type UploadSignature = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  allowedFormats: string;
  maxFileSize: number;
  transformation?: string;
};

export type SignUploadResult =
  | { ok: true; data: UploadSignature }
  | { ok: false; error: { code: string; correlationId?: string } };

export type ImageFieldProps = {
  label: string;
  description?: string;
  value: ImageFieldValue | null;
  alt: string;
  onChange: (next: ImageFieldState) => void;
  mode?: ImageFieldMode;
  requireAlt?: boolean;
  constraints?: ImageFieldConstraints;
  disabled?: boolean;
  signUpload?: () => Promise<SignUploadResult>;
  onBusyChange?: (busy: boolean) => void;
  onValidityChange?: (valid: boolean) => void;
  id?: string;
};

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: import("./codes").ImageFieldErrorCode };
