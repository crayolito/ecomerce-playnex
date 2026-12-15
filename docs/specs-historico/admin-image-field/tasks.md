# Tasks — `admin-image-field` (`ImageField` compartido)

- **Spec:** `specs/admin-image-field/spec.md`
- **Diseño:** `specs/admin-image-field/design.md`
- **Alcance del apply (otra unidad):** solo `src/components/admin/image-field/**` y `tests/admin/image-field*.test.ts`.
- **Fuera de alcance:** consumidores (`features/admin/**`, `features/shop-home/**`), `src/lib/cloudinary/sign-upload.ts`, `next.config.ts`, `package.json`/`package-lock.json`, migraciones/DB, tests existentes.
- **Convención de tests:** archivos planos `tests/admin/image-field*.test.ts` (el runner `scripts/run-admin-tests.mjs:22-25` no es recursivo). Sin DOM/RTL/Playwright: tests puros + fakes + aserciones estáticas.
- **Regla de unidades:** cada unidad debe dejar el repo verde (typecheck/lint/tests de la unidad) y **< 400 líneas cambiadas**. Si una unidad se acerca a 400, se parte en dos antes de cerrar (no se usa `SDD_SIZE_EXCEPTION`).

## Mapa de cobertura de ACs

| Unidad | ACs cubiertos |
|---|---|
| U1 | AC-IF-01 (parcial: tipos/codes/validadores URL/modo), AC-IF-06, AC-IF-11 (validadores URL/alt/modo) |
| U2 | AC-IF-03, AC-IF-04 (validación de firma), AC-IF-07/08/11 (validadores dimensiones/alt/upload/reference) |
| U3 | AC-IF-04 (FormData), AC-IF-05 |
| U4 | AC-IF-01 (exports completos), AC-IF-02, AC-IF-07 (render `<img>`), AC-IF-09, AC-IF-10, AC-IF-12, AC-IF-16 |
| U5 | AC-IF-02/07/08/09/10/11/12/14/16 (aserciones estáticas y ejecución de la suite) |
| U6 | AC-IF-13, AC-IF-14, AC-IF-15 + gates de verificación |

## U1 — Contratos base + validadores puros de URL, alt y modo

**Depende de:** nada.
**Archivos (estimado ~320 líneas cambiadas):**

- `src/components/admin/image-field/types.ts` — `ImageFieldMode`, `CloudinaryImageValue`, `ExternalImageValue`, `ImageFieldValue`, `ImageFieldState`, `ImageFieldConstraints`, `UploadSignature`, `SignUploadResult`, `ImageFieldProps`, `ValidationResult`, `ImageFieldFailure` (o `codes.ts`).
- `src/components/admin/image-field/codes.ts` — unión de códigos propios (`IMAGE_EMPTY`, `IMAGE_TYPE_NOT_ALLOWED`, `IMAGE_TOO_LARGE`, `IMAGE_DIMENSIONS_INVALID`, `IMAGE_URL_INVALID`, `IMAGE_URL_NOT_ALLOWED`, `IMAGE_BROKEN`, `IMAGE_ALT_REQUIRED`, `IMAGE_ALT_TOO_LONG`, `IMAGE_SIGNATURE_INVALID`, `IMAGE_UPLOAD_NOT_CONFIGURED`, `IMAGE_UPLOAD_FAILED`, `ABORTED`, `IMAGE_SERVER_ERROR`), tipo `ImageFieldErrorCode` que admite codes string del host, `imageFieldErrorMessage(code)` con copy español (sin `detail` crudo).
- `src/components/admin/image-field/validate-image.ts` — por ahora `validateExternalImageUrl` (protocolo https, longitud, whitespace/control, userinfo, host local/IP privada IPv4/IPv6, IPv4-mapped, IDF/zonas, puertos/DNS), `isValueAllowedForMode`, `validateAlt`; helpers internos puros de parseo IPv4/IPv6 (sin `node:*` ni DOM).
- `tests/admin/image-field-validation.test.ts` — casos URL/alt/modo (tabla de AC-IF-06 y bordes AC-IF-08; comprobar que el módulo no tiene `"use client"`/`window`/`document`/`fetch`/`XMLHttpRequest`/`node:`).

**Pasos:**

1. Definir tipos exactamente como `design.md` §3 (sin `any`; `unknown` solo en validadores de entrada y con narrowing).
2. Implementar `validateExternalImageUrl` en el orden del diseño §4.2 (modo primero, luego length, luego `new URL`, etc.).
3. Implementar `validateAlt` (hasImage/requireAlt/160) e `isValueAllowedForMode`.
4. Tests `node:test` con todas las URLs aceptadas/rechazadas del spec y bordes de longitud 2048/2049, alt 0/espacios/160/161, modo `cloudinary-only`.

**Criterio de cierre:**

- `npx tsc --noEmit` (o `npm run typecheck`) sin errores; `node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1 tests/admin/image-field-validation.test.ts` verde; `npm run sdd:arch` verde; diff de la unidad < 400 líneas.
- Sin imports de `features/`/`app/`, sin dependencias nuevas.

## U2 — Validadores de archivo, dimensiones, firma, respuesta Cloudinary y referencia server-side

**Depende de:** U1.
**Archivos (estimado ~330 líneas cambiadas):**

- `src/components/admin/image-field/validate-image.ts` (extender) — `validateImageFileMetadata`, `validateDimensions`, `validateUploadSignature`, `validateUploadedImage`, `validateImageReference`; mapa MIME/format y defaults (5 MiB, `jpg/jpeg/png/webp`), rechazo de claves extra/`apiSecret`, validaciones de `public_id`/folder/`secure_url`/`resource_type`/formato/bytes/dimensiones/pixels, `validateImageReference` por modo y constraints.
- `tests/admin/image-field-validation.test.ts` (extender) — matrices de AC-IF-03, AC-IF-04 (parte firma), AC-IF-07/11 (dimensiones, uploaded, reference), claves extra en firma, `apiSecret`, folder incorrecto, `../`, URL `http:`, format no permitido, bytes fuera de rango, dimensiones/pixels, `resource_type` no imagen, `cloudinary-only` con external.

**Pasos:**

1. Implementar `validateImageFileMetadata` respetando boundary `5_242_880` OK / `5_242_881` `IMAGE_TOO_LARGE`; `byteSize <= 0` `IMAGE_EMPTY`; MIME no permitido `IMAGE_TYPE_NOT_ALLOWED`; devuelve `{ format }` normalizado.
2. Implementar `validateDimensions` (null tolerado; constraints opcionales).
3. Implementar `validateUploadSignature`: `ok:false` → propaga code o `IMAGE_SERVER_ERROR`; `ok:true` → allowlist exacta de claves (incluida `transformation?`), rechazo de `apiSecret` y extras, validación de `cloudName`/`apiKey`/`timestamp`/`signature` hex 40/`folder`/`allowedFormats`/`maxFileSize` frente a constraints.
4. Implementar `validateUploadedImage`: `resource_type === "image"`, prefijo exacto `secure_url` con `cloudName`, `public_id` en `expectedFolder/` sin `..`/`\`/`/` inicial/controles/`?`/`#`, format allowlist, bytes 1..maxBytes, dimensiones/pixels.
5. Implementar `validateImageReference` para `kind:"external"` (rechaza en `cloudinary-only`, reusa `validateExternalImageUrl`, normaliza dims a enteros >0 o null) y `kind:"cloudinary"` (publicId, folder, format, bytes, secureUrl si viene, dimensiones dentro de constraints).
6. Completar tests; no usar `any`/casts para callar al typecheck.

**Criterio de cierre:** typecheck, tests de la unidad verdes, arch verde; diff de la unidad < 400 líneas.

## U3 — Transporte de subida a Cloudinary (`XMLHttpRequest`, progreso, cancelación)

**Depende de:** U1, U2 (usa `validateUploadedImage` y tipos).
**Archivos (estimado ~260 líneas cambiadas):**

- `src/components/admin/image-field/upload-to-cloudinary.ts` — `uploadToCloudinary({ file, signature, constraints?, signal?, onProgress? })`; endpoint `https://api.cloudinary.com/v1_1/<cloudName>/image/upload`; `FormData` con `file`, `api_key`, `timestamp`, `signature`, `folder`, `allowed_formats`, `max_file_size`, `transformation?`; nunca `api_secret`; `xhr.upload.onprogress` (0..100 entero o `null` si `!lengthComputable`); `onload` 2xx parsea y valida con `validateUploadedImage`; `onerror`/`ontimeout`/status no-2xx → `IMAGE_UPLOAD_FAILED`; `onabort` o `signal.aborted` → `ABORTED`; `AbortSignal` listener `{ once: true }` y limpieza; no resuelve/rechaza dos veces; no expone body crudo.
- `tests/admin/image-field-upload.test.ts` — fake `XMLHttpRequest` global (restaurado en `afterEach`), checks de URL/método/FormData/campos exactos/ausencia de `api_secret`, progreso con y sin `lengthComputable`, clamp 0..100, cancelación con `signal.abort()` y `AbortSignal` ya abortado, `ABORTED`, error HTTP 4xx/5xx, JSON inválido, error de red, respuesta que falla `validateUploadedImage` (public_id fuera de folder, etc.), limpieza de listeners.

**Pasos:**

1. Implementar `ImageFieldFailure` (código tipado, mensaje neutro) si no quedó en U1 (`codes.ts`).
2. Implementar transporte con `settled` flag, cleanup de listeners y `xhr.abort()` idempotente.
3. Tests de fake XHR; asegurar que `FormData` se puede inspeccionar en Node (`FormData.get`/`entries`).

**Criterio de cierre:** typecheck, test de upload verde, arch verde; diff < 400 líneas; sin `console.*`; sin red real.

## U4 — Componente `ImageField` (UI, máquina de estados, preview, accesibilidad y estilos)

**Depende de:** U1–U3.
**Archivos (estimado ~360 líneas cambiadas):**

- `src/components/admin/image-field/image-field-styles.ts` — constantes locales de clases con los valores vigentes de `admin-ui.ts` (copiadas, no importadas): CTA primaria, CTA secundaria, input, preview container, toggle activo/inactivo, progreso; sin literales de color/spacing/radius/fuente.
- `src/components/admin/image-field/image-field.tsx` — `"use client"`; componente controlado (`value`, `alt`, `onChange`, `label`, `description`, `mode`, `requireAlt`, `constraints`, `disabled`, `signUpload`, `onBusyChange`, `onValidityChange`, `id`).
- `src/components/admin/image-field/index.ts` — barrel: exporta componente, tipos y validadores/transporte listados en AC-IF-01 (más `validateAlt`, `validateDimensions`, `validateImageReference`).

**Implementación (según `design.md` §5–§6):**

1. Props/estado: `status`, `error`, `progress`, `source`, `showPicker` (reemplazar); sincronizar reset cuando cambian props (modo/valor); `busy` derivado; efectos para `onBusyChange`/`onValidityChange`; validez combinada (`isValueAllowedForMode` + `validateAlt`).
2. Modos: `upload-or-url` muestra toggle `role="group"` con botones `aria-pressed` "Subir archivo"/"Pegar URL"; `cloudinary-only` no renderiza toggle/URL y muestra error `IMAGE_URL_NOT_ALLOWED` si llega valor externo (sin cargar su `src`).
3. Subida: input `type="file"` (`sr-only peer`, `accept` derivado de constraints, reset de `value` tras elegir) asociado a label-botón `min-h-11` con foco visible; validar metadata; crear object URL, decodificar dimensiones (`new Image()` con cleanup), rechazar si falla; `signUpload` (si falta → `IMAGE_UPLOAD_NOT_CONFIGURED`), `validateUploadSignature`; `AbortController` + `uploadToCloudinary` con progreso; cancelar aborta y limpia; cleanup de object URL y abort al desmontar; token de secuencia para ignorar callbacks obsoletos; success → emitir `{ value: validated, alt }`.
4. URL: input `type="url"` `inputMode="url"` `autoComplete="url"` `spellCheck={false}` + botón "Ver vista previa"; al enviar trim + validar; `previewing` con `<img>` pendiente overlay; `onLoad` valida dimensiones y emite `{ value: { kind:"external", url, width, height }, alt }`; `onError` → `IMAGE_BROKEN`, conserva valor previo, no emite; token para ignorar callbacks obsoletos.
5. Preview/estados: vacío (`border-dashed` + copy), cargando (overlay spinner `animate-spin motion-reduce:animate-none` + texto `aria-live`), error (`role="alert"` + copy por código, sin `detail`), reemplazar (botón abre picker), quitar (emite `{ value:null, alt:"" }`, limpia borrador/error), deshabilitado.
6. A11y: `fieldset`/`legend` (o label real con `id`), `aria-describedby` (help/error), `aria-invalid`, `aria-live="polite"`, `role="progressbar"` con min/max/valuenow condicional, `aria-pressed` en fuente, todos los botones `type="button"`; `alt` input con label, `maxLength={160}`; layout mobile-first (base una columna, preview `aspect-square w-full max-w-64`, mejoras `sm:`), targets `min-h-11`; foco visible `focus-visible:*`.
7. Estilos: solo tokens (`bg-bg`, `bg-surface`, `text-text`, `text-muted`, `bg-action`, `border-surface`, `border-action`, `border-danger`, `text-danger`, `bg-danger/10`, `bg-action/15`, `outline-action`, `rounded-lg`/`rounded-xl`, `elevate-interactive`); sin hex/rgb/hsl; único `style` inline: ancho de barra de progreso; motion `duration-150 ease-out` + `motion-reduce`; sin `transition-all`; sin iconos/emojis; sin `dangerouslySetInnerHTML`; sin `console.*`.
8. Verificación de tamaño: si `image-field.tsx` supera el presupuesto de la unidad, extraer presentación de controles a `image-field-controls.tsx` sin cambiar el contrato público ni los ACs.

**Criterio de cierre:** typecheck y lint verdes; el componente compila con React 19/Next 16 (sin `use` ni APIs experimentales); arch verde; diff de la unidad < 400 líneas.

## U5 — Tests estáticos de UI y suite admin

**Depende de:** U4.
**Archivos (estimado ~240 líneas cambiadas):**

- `tests/admin/image-field-ui.test.ts` — lectura de `src/components/admin/image-field/*` y aserciones estáticas:
  - AC-IF-01: exports del barrel y ausencia de imports `features/`/`app/`.
  - AC-IF-02: textos/acciones (`Subir`, `Reemplazar`, `Quitar`, `Cancelar`), `type="button"`, propagación de `disabled`.
  - AC-IF-07: `<img`, `referrerPolicy="no-referrer"`, `decoding="async"`, sin `next/image`, sin `dangerouslySetInnerHTML`, sin `fetch`/XHR a `value.url` (único endpoint Cloudinary en upload-to-cloudinary).
  - AC-IF-08/09: `htmlFor`/`id`, `maxLength={160}`, `role="alert"`, `aria-describedby`, `aria-invalid`, `aria-live`, `role="progressbar"`, `aria-pressed`, `focus-visible:`, `min-h-11`, clases base mobile-first (`flex-col` en raíz/preview y `sm:` solo como enhancement).
  - AC-IF-10: sin colores hex/rgb/hsl en `.tsx`/`.ts` del componente, sin `transition-all`, `style={{` solo en la barra de progreso, sin emojis/glifos como iconos, imports sin librería de iconos.
  - AC-IF-12: `mode === "cloudinary-only"` no renderiza el control de URL externa; valor externo en ese modo no usa su `url` como `src`.
  - AC-IF-16: sin `console.*`, sin `dangerouslySetInnerHTML`, sin render de `detail` crudo.
  - AC-IF-11: `validate-image.ts` sin directivas cliente/APIs DOM/Node.

**Pasos:**

1. Escribir aserciones robustas (sin acoplarse a formato de comillas/orden de atributos más allá de lo necesario; regex tolerante a espacios/JSX multilínea).
2. Correr `node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1 tests/admin/image-field-ui.test.ts` y `npm run test:admin-suite`; verificar que el runner descubre los 3 archivos y no modifica tests existentes.
3. Si el runner requiere algo particular (p. ej. imports TS con extensión/Erasable Syntax), ajustar los tests dentro de `tests/admin/image-field*.test.ts`.

**Criterio de cierre:** los 3 archivos corren verdes en `npm run test:admin-suite` sin red ni credenciales; no se tocó ningún test fuera de `image-field*.test.ts`; diff < 400 líneas.

## U6 — Verificación integral, conformidad y cierre del apply

**Depende de:** U1–U5.
**Archivos:** ninguno previsto (solo correcciones dentro del scope si un gate falla; estimado 0–80 líneas).

**Pasos:**

1. `git diff --name-only` contra el base del apply: solo `src/components/admin/image-field/**` y `tests/admin/image-field*.test.ts`; `package.json`, `package-lock.json`, `next.config.ts`, `src/lib/cloudinary/sign-upload.ts` intactos (AC-IF-15).
2. Comandos de verificación (con `DATABASE_URL_TEST`/`NEXT_PUBLIC_APP_URL` **solo** si el gate/suite los exige; tests de esta feature no deben necesitar DB):
   - `npm run typecheck`
   - `npm run lint`
   - `npm run sdd:arch`
   - `npm run test:admin-suite`
   - `node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1 tests/admin/image-field-validation.test.ts tests/admin/image-field-upload.test.ts tests/admin/image-field-ui.test.ts`
3. Higiene de tests: si una suite modifica `db/schema.sql`/`src/lib/db/schema.sql` (los 2 archivos de schema que el arnés controla), restaurarlos con `git show HEAD:<ruta> > <ruta>` solo para esos 2 y reportarlo; no usar `restore`/`reset`/`clean`/`stash`.
4. Revisión de Lenguaje visual (checklist `design.md` §11 y §6): tokens, estados, motion, foco, teclado, 360px, sin literales.
5. `npm run sdd:verify` (recibo) y revisar AC-IF-13/15/16; completar reporte de deuda (sin RTL/E2E, sin prueba real Cloudinary, allowlist de firmador pendiente en hosts, CSP futura).

**Criterio de cierre:** todos los gates verdes; sin desvíos de scope; si aparece un desvío, documentarlo con porqué en el reporte (no enmendar el spec sellado sin aprobación).

## Presupuesto de revisión (estimado para el apply)

| Unidad | Líneas estimadas | Archivos nuevos/modificados |
|---|---|---|
| U1 | ~320 | 4 (3 src + 1 test) |
| U2 | ~330 | 2 (validate-image + test) |
| U3 | ~260 | 2 (upload + test) |
| U4 | ~360 | 3 (styles, component, barrel) |
| U5 | ~240 | 1 (ui test) |
| U6 | ~0–80 | 0 esperados |
| **Total** | **~1.510–1.590** | **8 archivos en scope** |

- Cada unidad < 400 líneas; total ~8 archivos. Sin dependencias nuevas ni cambios de esquema.
- Si en U4 el componente excede 400 líneas cambiadas, partir la presentación en `image-field-controls.tsx` (unidad adicional o parte de U4) manteniendo el contrato de `index.ts`.
- Riesgo principal del apply: comportamiento real de `<img>`/teclado/upload no cubierto por tests sin DOM (deuda declarada); mitigación: checklist manual de QA + fakes de XHR + tests puros.
- Dependencias externas para adopciones posteriores (no bloquean el apply de esta feature): ampliar allowlist de `sign-upload.ts`, enmiendas a specs selladas, migraciones aditivas de external/alt, decisión CSP F5.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
