# Design — `ImageField` compartido (`admin-image-field`)

- **Spec:** `specs/admin-image-field/spec.md`
- **Explore:** `specs/admin-image-field/explore.md`
- **Estado:** diseño técnico para revisión (NO implementado en este ciclo; solo `specs/**`)
- **Stack verificado:** Next.js `16.4.6`, React `19.3.0`, Tailwind v4 (`@import "tailwindcss"` + `@theme inline` en `src/app/globals.css`), tests `node:test` (`tests/admin/*.test.ts` vía `scripts/run-admin-tests.mjs`). Sin librería de iconos ni RTL/Playwright en `package.json`.

## 1. Decisiones de arquitectura (resumen)

| Decisión | Elección | Por qué |
|---|---|---|
| Ubicación | `src/components/admin/image-field/` | Componente compartido admin; no puede importar `src/features/**` ni `src/app/**` (`.cursor/dependency-cruiser.cjs` → `compartido-no-importa-features`). |
| Preview de imagen | `<img>` nativo con `referrerPolicy="no-referrer"` y `decoding="async"` | No usa el optimizer de Next (`unoptimized`/`remotePatterns`); no requiere configurar hosts externos en `next.config.ts`; cero fetch server-side; compatible con URL externa arbitraria validada y con `blob:` local durante la subida. |
| Subida | Directa navegador → Cloudinary con `XMLHttpRequest` + firma del host | Progreso real (`upload.onprogress`) y cancelación real (`xhr.abort()`); el archivo no pasa por el servidor; reutiliza `src/lib/cloudinary/sign-upload.ts` de `origin/main`. |
| Validación | Módulo isomorfo puro (`validate-image.ts`) sin `"use client"` ni APIs DOM/Node | Lo usan cliente (UX) y servidor (frontera de seguridad) sin duplicar reglas; testeable en Node sin DOM. |
| Contrato de red | `signUpload?: () => Promise<SignUploadResult>` estructuralmente compatible con `ActionResult<CloudinaryUploadSignature>` | El componente no importa `features/admin`; el host envuelve su Server Action con authz/rate-limit/audit existentes. |
| Estado | Controlado por el host (`value`, `alt`, `onChange`) + estado interno de interacción (fase/error/progreso/draft) | Permite preview antes de guardar y conservar el valor previo ante error/cancelación; el host decide cuándo persistir. |
| Dependencias | Cero nuevas | `package.json`/`package-lock.json` intactos (gate `sdd:arch` + AC-IF-15). |
| Iconos | Sin iconos (texto + elementos nativos); no se agrega set ni se usan emojis | El repo no tiene librería de iconos; `status-modal.tsx` usa SVG inline propio. Los botones con texto son suficientes y más accesibles. |

## 2. Archivos y responsabilidades

```text
src/components/admin/image-field/
├── index.ts                  # barrel: re-exporta componente, tipos y validadores
├── types.ts                  # tipos públicos (modo, valor, constraints, props, resultado de firma/upload)
├── codes.ts                  # unión de códigos propios + mapa de copy español
├── validate-image.ts         # PURO/isomorfo: URL, archivo, dimensiones, firma, uploaded image, alt, modo
├── upload-to-cloudinary.ts   # cliente: FormData + XMLHttpRequest, progreso, abort, errores
└── image-field.tsx           # "use client": UI, máquina de estados, preview, a11y, handlers
```

Reglas:

- `validate-image.ts` y `upload-to-cloudinary.ts` **no** llevan `"use client"`; `image-field.tsx` sí. `validate-image.ts` no importa `node:*`, `next/*`, `react` ni DOM; solo `types.ts`/`codes.ts`.
- El host que necesite revalidar en servidor importa directo `@/components/admin/image-field/validate-image` (evita arrastrar el boundary cliente del barrel).
- `upload-to-cloudinary.ts` no importa React ni DOM directo salvo la API global `XMLHttpRequest`/`FormData` en runtime navegador; en tests se stubea `globalThis.XMLHttpRequest`.
- No se toca `src/lib/cloudinary/sign-upload.ts` ni `next.config.ts`.

## 3. Contratos y tipos públicos

```ts
// types.ts
export type ImageFieldMode = "upload-or-url" | "cloudinary-only";

export type CloudinaryImageValue = {
  kind: "cloudinary";
  publicId: string;
  secureUrl: string;
  format: string;          // p. ej. "jpg" | "png" | "webp"
  width: number | null;    // null permitido para valores legados sin dimensiones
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
export type ImageFieldState = { value: ImageFieldValue | null; alt: string };

export type ImageFieldConstraints = {
  allowedFormats?: readonly string[]; // default ["jpg", "jpeg", "png", "webp"]
  maxBytes?: number;                  // default 5 * 1024 * 1024 = 5_242_880
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  maxPixels?: number;                 // width * height <= maxPixels
  maxUrlLength?: number;              // default 2048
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
  /** Nombre accesible del grupo (legend) y prefijo de ids. */
  label: string;
  description?: string;
  value: ImageFieldValue | null;
  alt: string;
  onChange: (next: ImageFieldState) => void;
  mode?: ImageFieldMode;              // default "upload-or-url"
  requireAlt?: boolean;               // default true
  constraints?: ImageFieldConstraints;
  disabled?: boolean;
  /** La action administradora del host; si se omite, subir muestra IMAGE_UPLOAD_NOT_CONFIGURED. */
  signUpload?: () => Promise<SignUploadResult>;
  onBusyChange?: (busy: boolean) => void;
  onValidityChange?: (valid: boolean) => void;
  id?: string;
};
```

```ts
// validate-image.ts — resultados
export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: ImageFieldErrorCode };

export function validateExternalImageUrl(
  raw: string,
  opts?: { maxUrlLength?: number; mode?: ImageFieldMode },
): ValidationResult<string>;

export function validateImageFileMetadata(
  file: { mimeType: string; byteSize: number },
  constraints?: ImageFieldConstraints,
): ValidationResult<{ format: string }>;

export function validateDimensions(
  dims: { width: number | null; height: number | null },
  constraints?: ImageFieldConstraints,
): ValidationResult<{ width: number | null; height: number | null }>;

export function validateAlt(
  alt: string,
  opts: { hasImage: boolean; requireAlt: boolean },
): ValidationResult<string>;

export function validateUploadSignature(result: unknown): ValidationResult<UploadSignature>;

export function validateUploadedImage(
  raw: unknown,
  opts: { cloudName: string; expectedFolder: string; constraints?: ImageFieldConstraints },
): ValidationResult<CloudinaryImageValue>;

export function isValueAllowedForMode(value: ImageFieldValue, mode: ImageFieldMode): boolean;

/** Revalidación server-side de una referencia ya formada. */
export function validateImageReference(
  value: Pick<ImageFieldValue, "kind"> & Record<string, unknown>,
  opts: {
    mode: ImageFieldMode;
    constraints?: ImageFieldConstraints;
    cloudName?: string;
    expectedFolder?: string;
  },
): ValidationResult<ImageFieldValue>;
```

```ts
// upload-to-cloudinary.ts
export function uploadToCloudinary(args: {
  file: File;
  signature: UploadSignature;
  constraints?: ImageFieldConstraints;
  signal?: AbortSignal;
  onProgress?: (percent: number | null) => void;
}): Promise<CloudinaryImageValue>;
```

Nota de compatibilidad: `SignUploadResult` es estructuralmente asignable desde `ActionResult<CloudinaryUploadSignature>` de `src/features/admin/data/admin-mutation.ts:41` (`{ ok: true; data } | { ok: false; error: { code; correlationId; fields?; retryAfterSec? } }`), sin importar la feature. `validateUploadSignature` inspecciona el resultado completo como `unknown` (no confía en el tipo) y acepta solo las claves permitidas.

## 4. Validadores puros (`validate-image.ts`)

### 4.1 Formato / tamaño (`validateImageFileMetadata`)

- Defaults: `allowedFormats = ["jpg","jpeg","png","webp"]`; `maxBytes = 5_242_880` (5 MiB; mismo valor que Cloudinary usa en este repo y que la UI muestra como "5 MB" si el host no cambia `maxBytes`).
- Mapa MIME→format: `image/jpeg → jpg`, `image/png → png`, `image/webp → webp`; extensiones alternativas solo si `allowedFormats` incluye su format (`image/gif`, `image/avif`, `image/heic` no están en el default). `image/svg+xml` **nunca** aceptado salvo que el host lo agregue explícitamente a `allowedFormats` (documentado como riesgo XSS si se renderiza como `<img>` es mitigado por navegador pero se evita por default).
- Orden de chequeo: MIME/format permitido → tamaño (`byteSize > 0`; `byteSize <= maxBytes`). `byteSize` debe ser entero finito >= 1; si no → `IMAGE_EMPTY`.
- `allowedFormats` se normaliza: minúsculas, dedupe, sin vacíos; se serializa a `allowed_formats` comma-separated para Cloudinary y a `accept` (`image/jpeg,image/png,image/webp` derivado de formats + `image/*`? no: `accept` explícito con MIME conocidos y extensiones `.jpg,.jpeg,.png,.webp` para el picker).
- **Límite honesto:** el MIME declarado por el navegador y el tamaño son controles de UX; la verificación real la hace Cloudinary (y la revalidación de la respuesta `bytes`/`format` en `validateUploadedImage`). No se lee el archivo para magic bytes en el cliente.

### 4.2 URL externa (`validateExternalImageUrl`)

Entrada: string crudo **sin trim silencioso** (el componente trimea al pegar/enviar; el validador rechaza espacios para que el contrato server-side sea estricto).

1. `raw.length === 0 || raw.length > (opts.maxUrlLength ?? 2048)` → `IMAGE_URL_INVALID`.
2. Si `opts.mode === "cloudinary-only"` → `IMAGE_URL_NOT_ALLOWED` (antes de parsear).
3. Rechazar cualquier whitespace/control: `/[\s\u0000-\u001F\u007F]/`. Rechazar si no empieza con `https://` (case-insensitive permitido vía URL, pero se exige scheme `https:`; `//host` no es absoluta y cae).
4. `new URL(raw)` dentro de try/catch; si lanza → `IMAGE_URL_INVALID`.
5. `url.protocol === "https:"` (rechaza `http:`, `data:`, `javascript:`, `blob:`, `file:`, `ftp:`). `url.username === "" && url.password === ""` (rechaza userinfo).
6. `host = url.hostname.toLowerCase()`; normalizar: si empieza con `[` y termina con `]` → IPv6 literal (quitar brackets); rechazar vacío, trailing dot, etiquetas vacías (`a..b`), `%` (zone id), backslash.
7. Si `host` es IPv4 literal (4 octetos decimales 0–255, forma canónica; WHATWG URL ya normaliza formas decimal/octal/hex a dotted-quad): rechazar si pertenece a rangos bloqueados:
   - `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10` (CGNAT), `127.0.0.0/8`, `169.254.0.0/16` (incluye metadata `169.254.169.254`), `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `224.0.0.0/4`, `240.0.0.0/4`.
   - IP pública (p. ej. `8.8.8.8`) se acepta.
8. Si `host` contiene `:` o es IPv6 literal: parsear/expandir a 8 hextets con función pura (soporta `::`, IPv4-mapped final `::ffff:a.b.c.d`); rechazar si:
   - es `::` o `::1`;
   - `fc00::/7` (fc/fd), `fe80::/10`, `ff00::/8`, `2001:db8::/32`, `2001:10::/28`, `64:ff9b::/96`;
   - IPv4-mapped (`::ffff:0:0/96`): se rechaza siempre (evita bypass de blocklist y no es un uso esperado para imágenes) — incluye `::ffff:127.0.0.1` y `::ffff:7f00:1`.
9. Si es hostname DNS (no IP): rechazar si no contiene `.` (single-label/intranet), si es `localhost` o termina en `.localhost`, `.local`, `.internal`, `.home.arpa`, `.lan`, `.intranet`, `.test`, `.invalid`; rechazar etiquetas `localhost`? el host exacto `localhost` ya cubierto; etiqueta final vacía ya rechazada. Se permiten punycode `xn--*` y puertos válidos (`url.port`).
10. Devuelve `{ ok: true, value: raw }`.

`isValueAllowedForMode(value, mode)`: `mode === "cloudinary-only"` y `value.kind === "external"` → `false`; resto `true` (la validez de campos de `cloudinary` la cubre `validateImageReference`). `validateExternalImageUrl` en `cloudinary-only` devuelve `IMAGE_URL_NOT_ALLOWED`; si además la URL es inválida, gana `IMAGE_URL_NOT_ALLOWED` (modo primero) para no filtrar detalles de parseo.

### 4.3 Dimensiones (`validateDimensions`)

- Ignora `null` (valor legado/preview sin dimensiones): si ambas son `null` → OK (no inventar medidas).
- Exige dimensiones finitas > 0 y enteras si vienen; si hay constraints: `minWidth/maxWidth/minHeight/maxHeight/maxPixels`, fallo → `IMAGE_DIMENSIONS_INVALID`. Si `naturalWidth`/`naturalHeight` es 0 en `onLoad` (decode raro) se trata como inválido.
- Para upload: si la respuesta de Cloudinary trae width/height, aplica constraints; si faltan en la respuesta → `IMAGE_DIMENSIONS_INVALID` (la respuesta de Cloudinary image/upload los incluye; no se asume).

### 4.4 `alt` (`validateAlt`)

- `hasImage === false` → OK (se permite `alt` vacío sin imagen; el campo puede estar visible o no según diseño de UI: se muestra cuando hay imagen o siempre? ver §5: visible siempre, deshabilitado/opcional sin imagen).
- Con imagen: `value.trim().length === 0 && requireAlt` → `IMAGE_ALT_REQUIRED`; `value.length > 160` (o `.trim().length`? se valida el string crudo: `value.length > 160`) → `IMAGE_ALT_TOO_LONG`. El input además tiene `maxLength={160}`.

### 4.5 Firma (`validateUploadSignature`)

- Toma `unknown`; si no es objeto → `IMAGE_SIGNATURE_INVALID`.
- Si `ok === false`: extrae `error.code` string no vacío; si es `IMAGE_UPLOAD_NOT_CONFIGURED`/`RATE_LIMITED`/`REAUTH_REQUIRED`/`PASSWORD_NOT_SET` u otro code del host, devuelve `{ ok: false, code }` con ese code (el tipo de retorno acepta codes string; ver `codes.ts` amplía a `ImageFieldErrorCode = OwnCode | (string & {})` para no romper discriminación de literales propios). Si `error` no tiene code → `IMAGE_SERVER_ERROR`.
- Si `ok === true`: `data` debe ser objeto con exactamente las claves permitidas: obligatorias `cloudName`, `apiKey`, `timestamp`, `signature`, `folder`, `allowedFormats`, `maxFileSize`; opcional `transformation`. **Cualquier clave extra** (en particular `apiSecret`) → `IMAGE_SIGNATURE_INVALID`.
- Tipos/reglas: `cloudName` string `/^[a-zA-Z0-9_-]{1,80}$/`; `apiKey` string no vacío `/^[0-9]{1,40}$/`? Cloudinary api key es numérica pero para no sobreasumir: string no vacío ≤128 sin whitespace; `timestamp` entero positivo; `signature` `/^[0-9a-f]{40}$/i` (HMAC-SHA1 hex, 40 chars); `folder` string no vacía sin `..`, sin `//`, sin `/` inicial/final; `allowedFormats` `/^[a-z0-9]+(,[a-z0-9]+)*$/` y cada format dentro de `constraints.allowedFormats` (si hay constraints); `maxFileSize` entero positivo <= `constraints.maxBytes` si hay constraints (no confiar en un máximo mayor al pedido); `transformation` opcional string corta sin control chars si viene. Fallo → `IMAGE_SIGNATURE_INVALID`.

### 4.6 Respuesta de Cloudinary (`validateUploadedImage`)

- `raw` debe ser objeto (record) con al menos `public_id`, `secure_url`, `format`, `bytes`, `width`, `height`, `resource_type`.
- Exige `resource_type === "image"`.
- `secure_url` debe ser string `https://res.cloudinary.com/${cloudName}/image/upload/` (prefijo exacto; `cloudName` validado por regex) — evita que un response manipulado apunte a otro host.
- `public_id`: string `<= 200` chars, sin `..`, sin `\`, sin `/` inicial, sin controles; debe empezar con `${expectedFolder}/` (folder normalizado sin `/` final) y tener algo después de la barra; no permite `?`/`#`.
- `format` normalizado lowercase en allowlist de constraints (default `jpg/jpeg/png/webp`); `bytes` entero 1..`maxBytes`; `width`/`height` enteros >0 y `validateDimensions`. Fallo → código específico (`IMAGE_TYPE_NOT_ALLOWED`/`IMAGE_TOO_LARGE`/`IMAGE_DIMENSIONS_INVALID`/`IMAGE_UPLOAD_FAILED` según caso; cualquier estructura inválida → `IMAGE_UPLOAD_FAILED`).
- Devuelve `CloudinaryImageValue` con `publicId`, `secureUrl`, `format`, `width`, `height`, `bytes`.

### 4.7 Revalidación server-side (`validateImageReference`)

Contrato para las actions de los hosts al **guardar**:

- `kind === "external"`: si `mode === "cloudinary-only"` → `IMAGE_URL_NOT_ALLOWED`; si no, `validateExternalImageUrl(value.url, { mode, maxUrlLength })` y devuelve `{ kind:"external", url, width: value.width ?? null, height: value.height ?? null }` (normaliza dimensiones no confiables: solo enteros >0 o `null`; si constraints dimensionales están y hay dimensiones, validar; si no hay dimensiones, la persistencia decide si las exige).
- `kind === "cloudinary"`: si `mode` es cualquiera, valida que `publicId` no vacío ≤200, sin `..`/`\`/`/` inicial/controles, y si `expectedFolder` está: prefijo `${expectedFolder}/`; `format` en allowlist; `bytes` si viene 1..maxBytes; `secureUrl` si viene inicia `https://res.cloudinary.com/${cloudName}/` (si `cloudName` se provee; si no, al menos host `res.cloudinary.com` + protocolo https); dimensiones si vienen dentro de constraints. Devuelve el valor normalizado. Un `kind` desconocido → `IMAGE_UPLOAD_FAILED`.
- Nota: las columnas/formatos de persistencia (p. ej. `product_images` solo guarda `public_id`; home/páginas guardan `{kind,url,...}`) se definen en las enmiendas de cada feature; `ImageField` no impone DB.

## 5. Máquina de estados y UX

### 5.1 Estados

`status: "idle" | "validating" | "signing" | "uploading" | "previewing" | "committed" | "error"`

- `busy = status === "validating" || status === "signing" || status === "uploading" || status === "previewing"`.
- `error: { code: string; correlationId?: string } | null` (se muestra copy de `imageFieldErrorMessage(code)` + `code` y `correlationId` si aplican, sin `detail` crudo).
- `progress: number | null` (0..100 o `null` indeterminado).
- `source: "upload" | "url"` (en `cloudinary-only` siempre `"upload"` y el control de fuente no se renderiza).
- Estado "vacío": `value === null && !busy && !error`.
- Estado "reemplazar": `value !== null && !busy` → se muestra preview + acciones `Reemplazar` y `Quitar`; `Reemplazar` despliega el selector de fuente/controles (en `idle` el área de selección está visible si no hay valor; si hay valor, queda detrás de `Reemplazar` para no ocupar espacio).
- Estado "cargando": overlay/spinner en contenedor de preview + texto `role="status"`/`aria-live="polite"`; en upload además barra de progreso y `Cancelar`.
- Estado "error": alerta `role="alert"`; conserva valor/alt previos (si había) y permite reintentar; el borrador inválido se descarta.

### 5.2 Transiciones

| Disparador | Secuencia | Efecto en `onChange` |
|---|---|---|
| Seleccionar archivo | `validating` (metadata → object URL → decode dimensiones) → `signing` → `uploading` → `validateUploadedImage` → `committed` | Si metadata/dimensiones fallan: `error`, no emite; si firma falla/aborta/upload falla: `error`, conserva valor previo. Solo emite `{ value: cloudinaryValue, alt }` al final OK. |
| Cancelar subida | `xhr.abort()` → rechazo `ABORTED` → `error` (o `idle` sin error? decisión: vuelve a `idle`/estado previo con aviso `role="status"` "Subida cancelada", **sin** alerta de error destructiva; se modela `notice` separado) | No emite; conserva valor previo; revoca object URL. |
| Reemplazar | suelta el borrador y muestra selector | No emite hasta confirmar nueva imagen. |
| Quitar | limpia imagen y `alt` | Emite `{ value: null, alt: "" }`; cancela preview/borrador si hubiera (deshabilitado mientras `busy`; primero Cancelar). |
| Elegir "Pegar URL" | muestra input URL + botón `Ver vista previa` (en `upload-or-url`) | — |
| `Ver vista previa` | trim → `validateExternalImageUrl` → `previewing` (token + `<img>` oculto/overlay) → `onLoad` valida dimensiones → `committed` | Emite `{ value: { kind:"external", url, width, height }, alt }` **solo** en `onLoad` OK; `onError` → `error` `IMAGE_BROKEN`, no emite, conserva valor previo. |
| Editar `alt` | actualiza controlado vía host | Emite `{ value, alt: nextAlt }` (máx. 160 por `maxLength`); validez se recalcula. |
| Cambio de modo/valor por props | resetea borrador/error si el valor coincide; si `value` externo llega con modo `cloudinary-only`, se marca error `IMAGE_URL_NOT_ALLOWED` y se permite reemplazar/quitar | — |

- **Guardas de carrera:** `operationSeqRef` (o token local) incrementado en cada inicio/cancelación/unmount; callbacks de XHR/imagen/`signUpload` comparan token antes de mutar estado o emitir. Un preview de URL pendiente se cancela lógicamente al cambiar de fuente o desmontar (se ignora su `onLoad`/`onError`).
- **Cleanup:** `xhrRef` se aborta al desmontar; `objectUrlRef.current` se revoca al reemplazar/fallar/quitar/desmontar; `AbortController` se crea por upload y se aborta en Cancelar/desmontar.
- **Importante sobre `onChange`:** la imagen (`value`) nunca se emite si la validación o la carga de preview falló; `alt` sí se emite mientras se escribe (para input controlado) y `onValidityChange` refleja si el estado combinado es válido. El host debe deshabilitar su submit con `busy || !valid` (o usar `onBusyChange`/`onValidityChange`).

### 5.3 Subida (`upload-to-cloudinary.ts`)

- `const url = \`https://api.cloudinary.com/v1_1/${encodeURIComponent(signature.cloudName)}/image/upload\`` (único endpoint de red del módulo; `cloudName` ya validado).
- `XMLHttpRequest`:
  1. `xhr.open("POST", url, true)`.
  2. `xhr.upload.onprogress = (e) => { onProgress?.(e.lengthComputable ? clamp(Math.round(e.loaded / e.total * 100), 0, 100) : null); }`.
  3. `xhr.onload`: status 2xx y JSON parseable → `validateUploadedImage(json, { cloudName: signature.cloudName, expectedFolder: signature.folder, constraints })`. Si falla la validación, rechaza con `ImageFieldFailure(code)`; si pasa, resuelve con el `CloudinaryImageValue` validado. `onProgress` puede emitir 100 antes de validar; no resuelve valor hasta validar. Status no-2xx o JSON inválido → `IMAGE_UPLOAD_FAILED` (sin body). `status === 0` sin abort → `IMAGE_UPLOAD_FAILED`.
  4. `xhr.onerror` / `xhr.ontimeout` → `IMAGE_UPLOAD_FAILED`; `xhr.onabort` → `ABORTED`.
  5. `signal`: si ya `aborted` → rechaza `ABORTED` sin abrir; si no, `addEventListener("abort", handler, { once: true })`; al terminar (resolve/reject) quita el listener. `handler` llama `xhr.abort()`.
  6. `FormData`: `file`, `api_key`, `timestamp`, `signature`, `folder`, `allowed_formats`, `max_file_size` y `transformation` solo si `signature.transformation !== undefined`. Nunca `api_secret`. Números como string (`String(...)`).
  7. `xhr.responseType = "json"`? Para soportar fakes y parseo robusto: dejar default text y `JSON.parse(xhr.responseText)` en try/catch; si `xhr.response` es objeto en el fake, tolerar object? Definir: `const parsed = typeof xhr.response === "object" && xhr.response !== null ? xhr.response : JSON.parse(xhr.responseText)`; así tests pueden setear uno u otro.
  8. `Promise` con flag `settled` para no resolver/rechazar dos veces; listeners `onabort` del signal limpiados.
- Errores tipados: clase o `ImageFieldFailure extends Error` con `code` (no exponer mensaje del servidor). `image-field.tsx` mapea `failure.code`.

### 5.4 Preview antes de guardar

- **Archivo:** object URL local (`URL.createObjectURL(file)`) renderizado en el `<img>` de preview con overlay de carga/progreso; se decodifica dimensiones con `new Image()` (limpiar `onload/onerror`, revocar URL en error) antes de pedir firma. Al subir OK, la preview pasa a `secure_url` y se revoca el object URL.
- **URL externa:** al pulsar `Ver vista previa`, se valida el string; se renderiza el `<img>` pendiente (`src=pendingUrl`) con overlay de spinner; la preview se considera confirmada solo en `onLoad` (dimensiones validadas) y recién ahí se emite valor; `onError` muestra alerta "No se pudo cargar la imagen desde esa URL…" y conserva la imagen previa.
- **`<img>` de preview final:** `src={value.kind === "cloudinary" ? value.secureUrl : value.url}`, `alt={alt}` (vacío si el usuario no puso alt; el error de alt requerido es visual/aria, la imagen no inventa alt), `referrerPolicy="no-referrer"`, `decoding="async"`, sin `loading="lazy"` en admin (feedback inmediato; ocupa pocas unidades), `className="h-full w-full object-contain"`. No `next/image`, no `remotePatterns`.
- **URL rota de una imagen ya guardada:** si la preview del `value` inicial falla en `onError` (link muerto), se muestra el contenedor con mensaje `IMAGE_BROKEN` y acciones Reemplazar/Quitar; no se llama `onChange` automáticamente (no se destruye el valor persistido sin acción del usuario; la pantalla que lista puede decidir fallback). Se documenta como mitigación de dead links.

### 5.5 Modos

- `upload-or-url`: toggle de fuente con dos botones (`aria-pressed`) "Subir archivo" (primario/default) y "Pegar URL"; solo uno de los dos paneles está montado a la vez. Ayuda de privacidad visible al elegir URL.
- `cloudinary-only`: no se renderiza el toggle ni el panel URL; el bloque de subida está visible (con `Reemplazar` si ya hay imagen); copy "Solo se permite subir a Cloudinary." Si llega `value.kind === "external"` por props, se muestra error de configuración `IMAGE_URL_NOT_ALLOWED` en `role="alert"` (no se renderiza la URL externa como preview? Se renderiza marca de error y acciones Quitar/Reemplazar; **no** se hace request al host externo para evitar cargar una URL no permitida en un campo sensible — importante para QR). Para el valor cloudinary se previsualiza normal.
- El host del QR envuelve su action de firma con re-auth fresca (ver `specs/pagos-config-admin/spec.md`) y mapea `REAUTH_REQUIRED`/`PASSWORD_NOT_SET`/`RATE_LIMITED` en `SignUploadResult`; `image-field.tsx` muestra copy específica y conserva el estado.

## 6. Accesibilidad y móvil primero (piso + conformidad)

- **Estructura:** `<fieldset>` con `<legend>{label}</legend>` (o `aria-labelledby` si el host ya tiene heading; el default es fieldset/legend), `description` con `id` referenciado por `aria-describedby` en el grupo/inputs, error activo con `role="alert"` e `id` incluido en `aria-describedby`. Sin imagen, no se requiere `alt`; el input `alt` se muestra igualmente (label "Texto alternativo", ayuda "Describí la imagen para lectores de pantalla") para que el admin lo complete antes/después; `aria-invalid` en `alt`/URL cuando su error está activo.
- **Teclado:** todos los controles son `<button type="button">`, `<input type="file">`, `<input type="url">`, `<input type="text">`; orden DOM lógico; sin `tabIndex` positivo ni `onKeyDown` custom para activar botones; Enter/Space nativos. El input file se mantiene enfocable: se estiliza visualmente oculto (`sr-only`) asociado a un `<label htmlFor>` con apariencia de botón (`min-h-11`, `cursor-pointer`) y anillo visible con `peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-action` sobre el label; al seleccionar se resetea `event.currentTarget.value = ""` para permitir re-elegir el mismo archivo.
- **Anuncios:** contenedor de estado con `aria-live="polite"` para "Subiendo…", "Vista previa lista", "Subida cancelada"; errores con `role="alert"` (assertive implícito) y texto específico. `role="progressbar"` con `aria-valuemin={0}`, `aria-valuemax={100}`, `aria-valuenow={progress ?? undefined}` y `aria-label` (p. ej. "Subiendo imagen"); si `null`, sin `aria-valuenow` y texto "Procesando…".
- **Fuente:** grupo `role="group"` `aria-label="Origen de la imagen"` con botones `aria-pressed={source === "upload" | "url"}`; `disabled` deshabilita ambos.
- **Touch/mobile:** base una columna (`flex flex-col gap-3`), preview `aspect-square w-full max-w-64` (contenedor con ratio fijo, sin CLS; `object-contain`), acciones en `flex flex-wrap gap-2` (no se rompen a 320px); mejoras `sm:flex-row sm:items-start sm:gap-4` solo como enhancement. Controles principales `min-h-11` (44px) y `min-w-11` en icon-only (no hay icon-only); inputs `w-full`.
- **Superficies del navegador:** ya tematizadas globalmente (`::selection` brand, `:focus-visible` action en `globals.css:47-55`); el componente usa `caret-action`, `placeholder:text-muted`, `tabular-nums` en porcentaje de progreso.
- **Conformidad elevada (UI existente):** se replican como constantes locales en `image-field.tsx` (no se importa `features/admin/lib/admin-ui.ts` por la regla `compartido-no-importa-features`) los valores vigentes leídos de `src/features/admin/lib/admin-ui.ts:4-13`:
  - CTA primaria: `"elevate-interactive inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-5 py-2.5 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"`.
  - CTA secundaria: igual pero `border border-surface bg-bg`.
  - Input: `"min-h-11 w-full rounded-lg border border-surface bg-bg px-3 py-2.5 text-sm text-text placeholder:text-muted caret-action transition-[border-color,filter] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"`.
  - Quitar usa secundaria + `border-danger text-danger hover:brightness-100 hover:bg-danger/10` (token de color, sin literales).
  - Preview container: `relative aspect-square w-full max-w-64 overflow-hidden rounded-xl border border-surface bg-bg`; estado vacío con borde discontinuo (`border-dashed`) y texto muted (sin iconos).
  - Toggle de fuente: botones con secundaria; activo `border-action bg-action/15 text-text` (tokens), inactivo secundaria.
  - Progreso: track `h-2 w-full overflow-hidden rounded-full bg-surface`; barra `h-full rounded-full bg-action transition-[width] duration-150 ease-out motion-reduce:transition-none` con `style={{ width: `${progress ?? 0}%` }}` (único inline style permitido, dinámico).
  - Motion: `duration-150 ease-out` (≤200ms) y `motion-reduce:transition-none`/`motion-reduce:animate-none`; nunca `transition-all`. Sin sombras literales (usar `elevate-interactive` de `globals.css:85-111` donde aplique).
- **Tokens usados (fuente única `src/app/globals.css:4-32`):** `bg-bg`, `bg-surface`, `text-text`, `text-muted`, `bg-action`, `border-surface`, `border-action`, `text-danger`, `border-danger`, `bg-danger/10`, `bg-action/15`, `outline-action`, `rounded-lg`/`rounded-xl`, `shadow-elevate-*` (vía `elevate-interactive`), `font-sans` global. No se agregan tokens: si una adopción necesita uno nuevo (p. ej. color de overlay), se evalúa en su enmienda (regla del pedido incompleto). El overlay de carga puede ser `bg-bg/70` con spinner CSS `animate-spin` (`motion-reduce:animate-none`) usando `border-surface border-t-action` (tokens, sin colores literales).

## 7. Seguridad (frontera y render)

- **Cliente = UX; servidor = decisión.** Las actions de firma y guardado del host DEBEN:
  1. autenticar/authorize admin y aplicar rate limit/audit con el orquestador existente (`runAdminMutation`/`runAdminRead` o el guard admin vigente) — patrón en `src/features/admin/data/admin-mutation.ts`;
  2. revalidar el archivo en la action de firma (o al menos parámetros) con `validateImageFileMetadata`/constraints; la firma se emite con los valores permitidos del servidor (nunca los del cliente en crudo) llamando a `signCloudinaryUpload` de `src/lib/cloudinary/sign-upload.ts`;
  3. revalidar al guardar con `validateImageReference` (modo, URL externa/cloudinary, `publicId`/folder/formato/tamaño, `alt`); en `cloudinary-only` rechazar `external` aunque el cliente manipule el payload;
  4. devolver `{ ok:false, error:{ code, correlationId } }` con los codes del repo (mapear `RATE_LIMITED`, `REAUTH_REQUIRED`, `PASSWORD_NOT_SET`, `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_FAILED`, `INTERNAL_ERROR`) sin filtrar detalles internos.
- **Firma:** el cliente nunca recibe `apiSecret`; `validateUploadSignature` rechaza objetos con claves inesperadas. El endpoint y parámetros firmados son los de `sign-upload.ts` (`allowed_formats`, `folder`, `max_file_size`, `timestamp`, `transformation`); el `FormData` envía los mismos valores. Si el cliente altera `allowed_formats`/`folder`/`max_file_size`, la firma HMAC no coincide y Cloudinary rechaza. El límite de tamaño efectivo lo aplica Cloudinary; el chequeo de `bytes`/`format` de la respuesta se revalida server-side antes de persistir.
- **URL externa:** validación léxica pura; el servidor nunca descarga ni resuelve DNS; la preview la hace el navegador. `referrerPolicy="no-referrer"` evita enviar URL de la página admin como referrer; **no** oculta la IP del cliente al host externo (documentado en UI y trade-offs). `noopener` no aplica (no hay navegación); no se renderiza la URL como link clicable.
- **Render/XSS:** React escapa texto; prohibido `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `Function`; `secureUrl`/`url` solo se usan en atributos `src` validados (https); no se muestran `detail` crudos ni bodies de error; sin `console.*` de URLs/archivos/errores.
- **Logs:** el componente no loguea nada; el host loguea eventos de seguridad en el servidor (authz denegada, rate limit, validación de URL rechazada si su política lo pide) con IP/timestamp/userId según constitución.
- **Modo QR (`cloudinary-only`):** no se carga ninguna URL externa pasada por props (ni siquiera preview), no se ofrece input URL, y la action debe rechazar valores externos; la firma envuelve re-auth fresca del admin (contrato de `pagos-config-admin`), y el host valida dimensiones del QR (256..4096, ≤16 MP) antes de guardar y en la respuesta de Cloudinary.

## 8. Trade-offs explícitos

### 8.1 `next/image` + `remotePatterns` vs `unoptimized` / `<img>` nativo

- **Estado real del repo (verificado en `origin/main`):** `next.config.ts` no define `images.remotePatterns` ni `unoptimized` global. Hay 13 archivos que importan `next/image`; **11 elementos `<Image>` usan `unoptimized`** (checkout `payment-method-card.tsx:81`, account `account-product-logo.tsx:32` y `account-round-avatar.tsx:45`, cart `product-tile.tsx:32`, PDP `product-tile-mini.tsx:26` y `product-hero.tsx:28,55`, home `hero-carousel.tsx:182`, `payment-methods.tsx:33`, `product-card.tsx:30`, admin `admin-product-drawer.tsx:326`). El resto son logos locales estáticos (`store-header.tsx`, `store-footer.tsx`, `auth-brand-logo.tsx`). Next.js `16.4.6` con `unoptimized` no llama a `/_next/image` y emite el `src` directo (sin fetch del servidor).
- **Si se usara `next/image` optimizado con URL externa:** Next exige `remotePatterns`; un patrón comodín (`https://**`) haría que el servidor descargue URLs arbitrarias → **SSRF** (incluye hosts internos/metadatos si no se filtra en el optimizer) y costo de ancho de banda/caché; un allowlist fijo no sirve para URLs externas arbitrarias pegadas por el admin. Además el optimizer internamente hace fetch server-side de la URL remota.
- **Si se usara `next/image` con `unoptimized` en el componente:** requiere que el `src` sea conocido/configurado (Next sigue validando `remotePatterns` para hosts externos aun con `unoptimized` en algunas versiones; para `blob:`/URLs arbitrarias obliga a configuración global y complica tests), y no aporta optimización. `<img>` nativo es más simple, no requiere tocar `next.config.ts`, soporta `blob:` de preview y URL externa validada, y es consistente con `admin-product-table.tsx`/email que ya usan `<img>`.
- **Decisión:** preview del componente con `<img>` nativo (`referrerPolicy="no-referrer"`, `decoding="async"`). No se agrega `remotePatterns` ni se cambia `unoptimized` en storefront en esta feature. El storefront mantiene `next/image unoptimized`; si en el futuro se aceptan URLs externas en superficies públicas, se evaluará en la spec de seguridad/CSP (F5) si conviene un allowlist o mantener `unoptimized`.
- **Costo aceptado:** `<img>` no genera AVIF/WebP ni srcset responsive; las imágenes ya se sirven optimizadas por Cloudinary (o el host externo), y en admin la preview es de un solo tamaño. Sin `priority`/LCP optimization (no crítico en admin).

### 8.2 Privacidad de la URL externa

- Al renderizar una imagen de un host de terceros, el **navegador del visitante/admin** hace la request directa: el host externo ve IP, User-Agent, headers del navegador, timing y puede rastrear visitas; `referrerPolicy="no-referrer"` solo evita el header `Referer` (no oculta la IP ni el UA) y no impide cookies de terceros si el host las usa (el navegador aplica su política de cookies; `crossOrigin` no se usa para no romper hosts sin CORS). En el admin el tráfico es de un admin autenticado: el aviso debe explicarlo.
- **Decisión:** Cloudinary es el camino primario/por defecto (mismo dominio de confianza, permite transformaciones y no depende de terceros arbitrarios); la URL externa es una alternativa explícita con aviso de privacidad visible. No se hace proxy de imágenes (un proxy server-side reintroduciría SSRF y costo). En storefront, la evaluación de privacidad/consentimiento y CSP queda para F5; documentado como deuda.

### 8.3 Enlaces que mueren (dead links)

- Una URL externa puede desaparecer o cambiar después de guardada: la vista previa del admin falla (`IMAGE_BROKEN`), el storefront mostraría una imagen rota. Como el servidor **no** hace fetch/health-check (anti-SSRF y sin costo de red en cada render), no hay verificación proactiva de disponibilidad.
- **Decisión:** (a) en el admin, preview con `onError` y estado de error visible + acciones Reemplazar/Quitar, sin destruir el valor guardado automáticamente; (b) al persistir, el host debería preferir Cloudinary por defecto; (c) en storefront, las features de adopción deben contemplar fallback visual (`onError` o placeholder) y/o una verificación periódica opcional fuera de esta feature; no se implementa job de health-check acá.
- **Costo aceptado:** enlaces rotos pueden persistir hasta que un admin o el storefront los detecte; se mitiga con el aviso "Para evitar enlaces que se rompan, subí la imagen a Cloudinary".

### 8.4 CSP futura (`img-src`, `connect-src`)

- Hoy `src/proxy.ts` no emite CSP (verificado en explore). Cuando se configure:
  - `img-src`: debe permitir `'self'` + `https://res.cloudinary.com` para el camino Cloudinary y `blob:` si se usa preview local en admin? (`blob:` solo necesario si la CSP cubre el admin durante la subida; sí, la preview local usa `blob:` → agregar `blob:` en admin o evitar preview blob; se recomienda documentarlo). Para URLs externas arbitrarias, `img-src https:` amplio debilita la CSP (permite exfiltrar por imágenes a cualquier host) → recomendación: allowlist de hosts por campo o restringir superficies públicas a Cloudinary; si se mantiene URL externa, considerar `img-src` con allowlist configurable y aceptar la deuda.
  - `connect-src`: `'self'` + `https://api.cloudinary.com` para que el XHR de subida funcione (necesario aunque solo se use Cloudinary; no requiere `res.cloudinary.com` para `img-src`? sí para mostrar previews de Cloudinary en admin y storefront: `img-src 'self' https://res.cloudinary.com` y `connect-src 'self' https://api.cloudinary.com`).
  - `referrer-policy: no-referrer` global es opcional (el componente ya lo aplica en la preview); `style-src`/`script-src` no cambian.
- **Decisión:** no se toca CSP en esta feature; se deja documentado el requisito exacto para la spec de seguridad/CSP (F5). El componente no introduce inline scripts; el único `style` inline es el ancho dinámico de la barra de progreso (requiere `style-src 'unsafe-inline'` o nonce si se endurece CSP; alternativa futura: usar variable CSS con `<progress>` nativo, evaluar en F5).

### 8.5 Recomendación: Cloudinary como camino por defecto

- UI: "Subir archivo" es la fuente primaria/default; "Pegar URL" es secundaria y muestra aviso de privacidad/enlaces rotos. Copy del estado vacío: "Subí una imagen a Cloudinary o pegá una URL HTTPS." con el botón de subida primero.
- Hosts: usar `upload-or-url` solo donde el contrato de datos y el render del storefront soporten `external` (home/páginas); para catálogo/QR evaluar `cloudinary-only` hasta resolver migración/allowlist/CSP. La decisión final de cada host está en las preguntas abiertas de `spec.md`.
- No se bloquea la URL externa en `upload-or-url` (es requisito del dev), pero se desalienta con jerarquía visual, aviso y validación estricta.

## 9. Integración esperada en cada host (contratos, no implementados acá)

| Host | `ImageField` propuesta | `signUpload` (host) | Revalidación al guardar (host) | Persistencia (feature de adopción) |
|---|---|---|---|---|
| Producto (portada) | `mode="upload-or-url"` (o `cloudinary-only` según Q1), `constraints` default, `requireAlt` según Q2 | action admin `signCloudinaryUpload({ folderSuffix: "content" \| "catalog"?, allowedFormats, maxFileSize })`; requiere ampliar folder permitido en `sign-upload.ts` (enmienda `paginas-html`) | `validateImageReference` + validar folder | `product_images` (hoy `public_id`) + external/alt (migración aditiva) |
| Categoría | idem producto | idem | idem | `categories.image_public_id` existe; external/alt requieren migración en F1 |
| Home editable | `mode="upload-or-url"`, `maxUrlLength=500` (contrato `home-editable`) | `signHomeImageUpload` existente/planificado mapeado a `SignUploadResult` (`maxFileSize`) | `validateImageReference` + validación de sección | `home_content` JSON (ya contempla cloudinary/external en spec) |
| Páginas HTML | `mode="upload-or-url"` | action con `folderSuffix: "content"` | `validateImageReference`; sanitizador HTML alineado a allowlist | `html_content`; sanitizador al guardar |
| QR de pago | `mode="cloudinary-only"`, `constraints={{ minWidth:256, maxWidth:4096, minHeight:256, maxHeight:4096, maxPixels:16_000_000, maxBytes:5*1024*1024, allowedFormats:["jpg","jpeg","png","webp"] }}` | action con re-auth fresca + `folderSuffix:"payments"` (ampliar `sign-upload.ts`), mapea `REAUTH_REQUIRED`/`PASSWORD_NOT_SET`/`RATE_LIMITED` | `validateImageReference` con `mode:"cloudinary-only"` + constraints + folder `payments` | config de pagos existente |

## 10. Testing (plan para el apply; este ciclo no escribe tests)

- `tests/admin/image-field-validation.test.ts` — `node:test` + `node:assert/strict`, importa `src/components/admin/image-field/validate-image.ts` y `types.ts` directamente. Casos: AC-IF-03 (matriz MIME/tamaño/boundaries), AC-IF-06 (tabla URL: acepta/rechaza, `cloudinary-only`), AC-IF-07/11 dimensiones, `validateAlt`, `validateUploadSignature` (ok/falso, claves extra/`apiSecret`, formatos), `validateUploadedImage` (folder, esquema, URL, bytes, dimensiones, `resource_type`), `validateImageReference` por modo. Incluye aserción estática de que `validate-image.ts` no tiene `"use client"`, `window`, `document`, `fetch`, `XMLHttpRequest`, `node:`.
- `tests/admin/image-field-upload.test.ts` — fake `XMLHttpRequest` global + fake `AbortSignal`/`AbortController` nativos de Node; `FormData` real de Node para inspeccionar campos (o fake con `get`/`forEach` si el runtime no lo expone; Node 20+ lo expone). Casos AC-IF-04/05: campos exactos, nunca `api_secret`, URL de endpoint, progreso con/sin `lengthComputable`, `abort()` en cancelación y en `AbortSignal`, `ABORTED`, error HTTP/red, respuesta inválida, limpieza de listeners.
- `tests/admin/image-field-ui.test.ts` — aserciones estáticas sobre `image-field.tsx` (sin DOM): AC-IF-02 (textos/acciones/type=button/disabled), AC-IF-07 (`<img` + `referrerPolicy="no-referrer"` + `decoding="async"`, ausencia de `next/image`, `dangerouslySetInnerHTML`, fetch a URL externa), AC-IF-08/09 (labels/ids/aria/role/alert/progressbar/aria-pressed/min-h-11/focus-visible/mobile-first), AC-IF-10 (sin hex/rgb/hsl, sin `transition-all`, style solo progreso), AC-IF-12 (rama `cloudinary-only` sin input URL), AC-IF-16 (sin `console.`, sin `detail` crudo). Verifica también la lista de exports del barrel y ausencia de imports `features/`/`app/`.
- Ejecución: `node --test tests/admin/image-field-validation.test.ts tests/admin/image-field-upload.test.ts tests/admin/image-field-ui.test.ts` o `npm run test:admin-suite` (descubre `image-field*.test.ts` top-level). Sin red ni credenciales.
- **Deuda de testing:** sin jsdom/RTL/Playwright no se ejecutan interacciones reales (foco, teclado, file picker, `onLoad`/`onError` de imagen real, upload real a Cloudinary). Se cubren con checklist manual de QA en staging + tests puros/estáticos; se recomienda spec de infra de tests UI/E2E como seguimiento.

## 11. Checklist manual de QA (para el apply/verify)

- [ ] 360px y desktop: layout de una columna, sin overflow horizontal, botones ≥44px, preview sin saltos.
- [ ] Teclado: Tab alcanza toggle, input file (anillo visible en label), URL, Probar, Reemplazar, Quitar, alt; Enter/Space funcionan; orden lógico; Escape no necesario.
- [ ] Lector de pantalla: legend/label anunciados; errores `role=alert`; progreso anuncia avance; cancelación anuncia estado.
- [ ] Archivo: tipo inválido/tamaño inválido/dimensiones inválidas → error sin firmar ni subir; subida OK → preview Cloudinary; Cancelar a mitad → sin cambio de valor, sin leak de object URL; re-elegir mismo archivo funciona.
- [ ] URL: http/data/javascript/localhost/10.x/169.254.169.254/etc. → rechazo con mensaje; URL HTTPS válida → preview antes de commit; URL 404/no imagen → error y valor previo intacto; sin peticiones desde el servidor (Network tab del navegador solamente).
- [ ] `cloudinary-only`: sin input URL; valor externo inyectado por props no dispara request; intento de acción server con external rechazado.
- [ ] `alt`: vacío con `requireAlt` → error y `onValidityChange(false)`; `Quitar` limpia imagen y alt; 160 chars limitan.
- [ ] `disabled` deshabilita todos los controles; `onBusyChange` bloquea Guardar del host durante subida/preview.

## 12. Riesgos y deuda declarada

- **Sin RTL/E2E:** comportamiento real de teclado/foco/imagen/upload no corre en CI; se mitiga con estáticos + checklist manual.
- **Firmador limitado a `content|home`:** los hosts de pagos/productos/categorías requerirán ampliar la allowlist (enmienda `paginas-html`/`pagos-config-admin`) antes de su apply; no se toca acá.
- **`max_file_size` como parámetro firmado de Cloudinary:** no verificado con credenciales reales en este ciclo; el host deberá confirmarlo en staging (deuda ya existente en specs de pagos/páginas). Si Cloudinary no aplica `max_file_size` en unsigned/signed upload, la revalidación server de `bytes` de la respuesta + upload preset firmado equivalente son el respaldo (el contrato del componente no cambia).
- **CSP futura:** `img-src` con URL externas arbitrarias y el `style` inline del progreso obligan a decisiones en F5; documentado en §8.4.
- **Persistencia de external/alt:** fuera de este componente; cada adopción define migraciones aditivas y actualiza el render del storefront (`resolveCover`, consultas, PDP/tarjetas/home) con fallback de dead link; no se hace en esta spec.

## Decisiones 2026-12-14 (dev)

- **Q1 — Modo por superficie:** catálogo (productos y categorías) en v1 usa `mode="cloudinary-only"`; home y páginas usan `mode="upload-or-url"` ("subir o URL"). El componente soporta ambos modos; la adopción real en cada pantalla es posterior (enmiendas de adopción) y no forma parte de este apply.
- **Q2 — `alt` obligatorio configurable:** `requireAlt` es parámetro del componente (`requireAlt?: boolean`, default `true`). Obligatorio en home, páginas y QR de pago; en producto y categoría se usa el nombre como respaldo (el host podrá pasar `requireAlt={false}` y persistir el fallback).
- **Q3 — CSP futura (entrada para Hardening de seguridad web):** el componente no depende de la CSP. La recomendación para ese ciclo es `img-src 'self' data: https:` (una política más estricta rompería las imágenes externas del home y la vista previa del admin); el QR de pago queda protegido por la regla **Cloudinary-only** de la aplicación, no por la CSP. Reevaluar también `blob:` de la preview local y el `style` inline de la barra de progreso según §8.4.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
