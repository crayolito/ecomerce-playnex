export const IMAGE_EMPTY = "IMAGE_EMPTY";
export const IMAGE_TYPE_NOT_ALLOWED = "IMAGE_TYPE_NOT_ALLOWED";
export const IMAGE_TOO_LARGE = "IMAGE_TOO_LARGE";
export const IMAGE_DIMENSIONS_INVALID = "IMAGE_DIMENSIONS_INVALID";
export const IMAGE_URL_INVALID = "IMAGE_URL_INVALID";
export const IMAGE_URL_NOT_ALLOWED = "IMAGE_URL_NOT_ALLOWED";
export const IMAGE_BROKEN = "IMAGE_BROKEN";
export const IMAGE_ALT_REQUIRED = "IMAGE_ALT_REQUIRED";
export const IMAGE_ALT_TOO_LONG = "IMAGE_ALT_TOO_LONG";
export const IMAGE_SIGNATURE_INVALID = "IMAGE_SIGNATURE_INVALID";
export const IMAGE_UPLOAD_NOT_CONFIGURED = "IMAGE_UPLOAD_NOT_CONFIGURED";
export const IMAGE_UPLOAD_FAILED = "IMAGE_UPLOAD_FAILED";
export const ABORTED = "ABORTED";
export const IMAGE_SERVER_ERROR = "IMAGE_SERVER_ERROR";

export type ImageFieldOwnCode =
  | typeof IMAGE_EMPTY
  | typeof IMAGE_TYPE_NOT_ALLOWED
  | typeof IMAGE_TOO_LARGE
  | typeof IMAGE_DIMENSIONS_INVALID
  | typeof IMAGE_URL_INVALID
  | typeof IMAGE_URL_NOT_ALLOWED
  | typeof IMAGE_BROKEN
  | typeof IMAGE_ALT_REQUIRED
  | typeof IMAGE_ALT_TOO_LONG
  | typeof IMAGE_SIGNATURE_INVALID
  | typeof IMAGE_UPLOAD_NOT_CONFIGURED
  | typeof IMAGE_UPLOAD_FAILED
  | typeof ABORTED
  | typeof IMAGE_SERVER_ERROR;

/** Admite también codes string del host (RATE_LIMITED, REAUTH_REQUIRED, etc.). */
export type ImageFieldErrorCode = ImageFieldOwnCode | (string & {});

const MESSAGES: Record<string, string> = {
  [IMAGE_EMPTY]: "Elegí un archivo de imagen válido.",
  [IMAGE_TYPE_NOT_ALLOWED]: "Ese tipo de archivo no está permitido.",
  [IMAGE_TOO_LARGE]: "La imagen supera el tamaño máximo permitido.",
  [IMAGE_DIMENSIONS_INVALID]: "Las dimensiones de la imagen no son válidas.",
  [IMAGE_URL_INVALID]: "La URL no es una URL HTTPS válida.",
  [IMAGE_URL_NOT_ALLOWED]: "En este campo solo se permite subir la imagen a Cloudinary.",
  [IMAGE_BROKEN]: "No se pudo cargar la imagen desde esa dirección.",
  [IMAGE_ALT_REQUIRED]: "Describí la imagen para lectores de pantalla.",
  [IMAGE_ALT_TOO_LONG]: "El texto alternativo no puede superar los 160 caracteres.",
  [IMAGE_SIGNATURE_INVALID]: "La firma de subida recibida no es válida.",
  [IMAGE_UPLOAD_NOT_CONFIGURED]: "La subida de imágenes no está configurada.",
  [IMAGE_UPLOAD_FAILED]: "No se pudo subir la imagen. Intentá de nuevo.",
  [ABORTED]: "Subida cancelada.",
  [IMAGE_SERVER_ERROR]: "Ocurrió un error al procesar la solicitud.",
  RATE_LIMITED: "Demasiados intentos. Esperá un momento y volvé a intentar.",
  REAUTH_REQUIRED: "Necesitás volver a autenticarte para continuar.",
  PASSWORD_NOT_SET: "Todavía no tenés una contraseña configurada.",
  UNAUTHENTICATED: "Tu sesión expiró. Volvé a iniciar sesión.",
  FORBIDDEN: "No tenés permiso para realizar esta acción.",
  VALIDATION_FAILED: "Los datos enviados no son válidos.",
  INTERNAL_ERROR: "Ocurrió un error interno. Intentá más tarde.",
};

/** Copy español por código; nunca devuelve el `detail` crudo del servidor. */
export function imageFieldErrorMessage(code: ImageFieldErrorCode): string {
  return MESSAGES[code] ?? "Ocurrió un error con la imagen. Intentá de nuevo.";
}

export class ImageFieldFailure extends Error {
  readonly code: ImageFieldErrorCode;

  constructor(code: ImageFieldErrorCode) {
    super(imageFieldErrorMessage(code));
    this.name = "ImageFieldFailure";
    this.code = code;
  }
}
