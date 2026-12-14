# Spec — admin-image-field (`ImageField` compartido)

- **Feature:** `admin-image-field`
- **Estado:** lista para sellar (explore + spec + design + tasks)
- **Worktree / rama:** `../playnex-spec-imagefield`, `spec/admin-image-field` desde `origin/main` `90a009e7da37e24edd661c4494bbd4977b317fba`
- **Alcance de este ciclo:** solo `specs/**`. NO se implementa `src/**` ni `tests/**` (el apply es otra unidad).
- **Diseño técnico:** `specs/admin-image-field/design.md` (contratos, estados, algoritmos de validación, accesibilidad y trade-offs).
- **Descomposición:** `specs/admin-image-field/tasks.md` (unidades < 400 líneas).

## Paths en scope

- `src/components/admin/image-field/**`
- `tests/admin/image-field*.test.ts`

> Se descarta `tests/admin/image-field/**` (propuesta inicial) porque `scripts/run-admin-tests.mjs:22-25` lee `tests/admin` sin recursión y solo ejecuta `*.test.ts`/`*.test.mjs` top-level; la convención real del repo es plana bajo `tests/admin/`. Ver `explore.md` → "Paths en scope".

## Problema y objetivo

Hoy el admin no tiene un campo de imagen único:

- Productos pide `public_id` de Cloudinary a mano, previsualiza si hay `CLOUDINARY_CLOUD_NAME`, no permite subir, no permite quitar y no tiene `alt` (`admin-product-drawer.tsx:316-345`; `specs/admin-core/spec.md:177,426`; `specs/catalogo/spec.md:80,136`).
- Categorías acepta `imagePublicId` en backend/schema (`catalog-schemas.ts:32-47`, `catalog-admin-ops.ts:59-102`) pero la UI no tiene campo de imagen (`admin-category-manager.tsx:18-26,68-73,176-200`).
- Home editable, páginas HTML y pagos/QR están sellados con UIs de imagen bespoke (drag/drop + URL, file picker + URL, QR firmado) que duplicarían validación y preview.
- El storefront renderiza con `next/image` + `unoptimized` en 11 elementos `<Image>` (en 10 de los 13 archivos que importan `next/image`) y sin `remotePatterns`; una URL externa no debe convertirse en un fetch del servidor.

**Objetivo:** un componente cliente reutilizable, accesible y mobile-first que permita elegir una imagen **subiéndola a Cloudinary o pegando una URL HTTPS externa**, con **vista previa en el navegador antes de guardar** en ambos casos, estados claros (vacío, cargando, error, reemplazar, quitar), campo `alt`, y dos modos (`upload-or-url` y `cloudinary-only`), con seguridad verificable y sin dependencias nuevas.

**Camino recomendado:** Cloudinary como opción primaria/por defecto; la URL externa es una alternativa explícita con aviso de privacidad y CSP futura (ver `design.md` → Trade-offs).

## Alcance (MoSCoW)

### Must

1. Crear el componente compartido `ImageField` en `src/components/admin/image-field/` con API pública exportada desde `index.ts`, sin importar `features/**` ni `app/**` (regla `compartido-no-importa-features`).
2. Dos modos:
   - `upload-or-url` (default): permite subir archivo a Cloudinary **o** pegar URL HTTPS externa, ambos con preview antes de commitear el valor.
   - `cloudinary-only`: oculta y rechaza la vía URL externa en UI, en el componente y en validadores reutilizables server-side; destinado a QR de pago y campos sensibles (mitiga que un tercero cambie la imagen y desvíe pagos).
3. Estados completos y distinguibles: `vacío`, `cargando` (validación/lectura de imagen, firma, subida con progreso 0–100% o indeterminado, preview de URL), `error` (tipo/tamaño inválido, dimensiones inválidas, URL inválida/prohibida, URL rota que no carga, subida fallida/cancelada, Cloudinary no configurado, `alt` requerido), `reemplazar` y `quitar`.
4. Subida: validar en cliente tipo MIME y tamaño (y dimensiones si hay constraints) **antes** de pedir firma; pedir firma al host vía prop `signUpload` (la action admin del host usa `src/lib/cloudinary/sign-upload.ts`); subir directo a `https://api.cloudinary.com/v1_1/<cloudName>/image/upload` con `XMLHttpRequest`, progreso y cancelación (`abort`/`AbortSignal`); nunca exponer `apiSecret` ni pasar el archivo por el servidor.
5. Revalidación server-side: exportar validadores puros e isomorfos (sin `"use client"` ni APIs de DOM) para que la action de firma y el guardado del host revaliden MIME/tamaño/constraints, `public_id`, respuesta de Cloudinary, URL externa y modo antes de persistir. El componente no es la frontera de seguridad.
6. URL externa: solo `https`, longitud acotada (default 2048, configurable; p. ej. home 500), sin `data:`/`javascript:`/`blob:`/`file:`/`http:`, sin userinfo (`usuario@host`), sin espacios/controles, sin `localhost`/`*.localhost`/`*.local`/`*.internal`/`*.home.arpa`/hosts de una sola etiqueta, sin IP privadas/reservadas literales IPv4/IPv6 (RFC 1918, loopback, link-local, metadatos `169.254.169.254`, CGNAT, ULA, IPv4-mapped). **Cero fetch/descarga/DNS del servidor** (anti-SSRF); preview en navegador con `<img referrerPolicy="no-referrer" decoding="async">`.
7. `alt`: campo de texto etiquetado, `maxLength=160`, obligatorio por defecto cuando hay imagen (`requireAlt=true`, configurable), error accesible si falta; `Quitar` limpia imagen y `alt`; `onChange` entrega `{ value, alt }`.
8. Vista previa antes de guardar: el valor solo se emite (`onChange`) cuando la selección es válida y la preview cargó: archivo validado y subido (o seleccionado con preview local `blob:` durante la subida) o URL externa cuya preview cargó OK y cumple dimensiones opcionales. Si la preview falla o la URL es inválida, se muestra error, **no** se reemplaza el valor previo y no se emite `onChange` con lo inválido.
9. Progreso y cancelación: barra `role="progressbar"` con `aria-valuenow` cuando el total es conocido (progreso indeterminado sin valor si no), botón Cancelar que aborta la subida y conserva el valor previo (o vacío); al desmontar/reemplazar se aborta el XHR en vuelo y se revocan `URL.createObjectURL` (sin leaks).
10. `onBusyChange` (y `onValidityChange`) opcionales para que el host deshabilite Guardar mientras hay subida/preview pendiente o el valor/alt es inválido; `disabled` deshabilita controles.
11. Accesibilidad y móvil primero: HTML semántico (`fieldset`/`legend` o label real), labels explícitos para URL/alt, botones `type="button"`, foco visible, operable por teclado (Tab/Shift+Tab/Enter/Space), errores con `role="alert"` y `aria-describedby`, `aria-invalid`, estado con `aria-live="polite"`, grupo de fuente con `aria-pressed`, targets táctiles ≥44px (`min-h-11 min-w-11`) en controles primarios, layout mobile-first (una columna base, mejoras `sm:`), sin saltos de layout (contenedor de preview con aspect ratio fijo).
12. Diseño por conformidad elevada: solo tokens existentes de `src/app/globals.css` (`bg-bg`, `bg-surface`, `text-text`, `text-muted`, `bg-action`, `border-surface`, `text-danger`/`border-danger`, `focus-visible:outline-action`, `rounded-lg`/`rounded-xl`, `shadow-elevate-sm`, etc.), sin literales de color/spacing/radius/fuente, sin librería de iconos nueva ni emojis, motion ≤200ms con `ease-out` y `motion-reduce`, sin `transition: all`.
13. Seguridad de render: sin `dangerouslySetInnerHTML`, sin `innerHTML`/`document.write`, sin `console.log` de URLs/archivos/errores, sin mostrar `detail` crudo del servidor; mensajes de error mapeados por `code` (se permite mostrar `code` + `correlationId` si el host lo aporta, nunca secretos ni HTML).
14. Tests (nivel 2 + segundo eje de contrato/seguridad): archivos planos `tests/admin/image-field-validation.test.ts`, `tests/admin/image-field-upload.test.ts`, `tests/admin/image-field-ui.test.ts` (patrón `image-field*.test.ts`), ejecutados por `npm run test:admin-suite` sin red ni Cloudinary real, con matrices de bordes de URL/tipo/tamaño/dimensiones/respuesta, XHR falso con progreso/abort, y aserciones estáticas de seguridad/a11y/modo/tokens.
15. Gate `sdd:arch` verde y sin dependencias nuevas (`package.json`/`package-lock.json` sin cambios).

### Should

- Mantener el helper de copy en español y mensajes específicos por estado/código; ayudar a la adopción con un mapa de errores exportado (`imageFieldErrorMessage(code)`).
- Soportar `constraints` opcionales de dimensiones (`minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `maxPixels`) para reutilizar en QR de pago (256..4096, ≤16 MP) y validar la preview (`naturalWidth`/`naturalHeight`).
- Permitir `transformation` opcional si la firma del host la devuelve (se envía como campo firmado; no se inventa).

### Could

- Drag & drop como enhancement del área de carga con fallback de botón/input (no requerido por este pedido; si una adopción como home lo necesita, se evalúa en su enmienda).
- Badge visual de origen ("Cloudinary"/"URL externa") en la preview.

### Won't (fuera de alcance, con dueño)

- Modificar consumidores existentes (`AdminProductDrawer`, `AdminCategoryManager`, `HtmlEditor`, home, pagos, storefront) → se listan en `explore.md` y se hacen en features de adopción con enmiendas a specs selladas.
- Crear Server Actions, endpoints o rutas admin nuevas; cada host aporta su `signUpload` con `runAdminMutation`/`runAdminRead`, authz, rate limit y audit.
- Modificar `src/lib/cloudinary/sign-upload.ts` (su allowlist `content|home` se amplía en las enmiendas de `paginas-html`/adopciones) ni duplicar HMAC.
- Migraciones de DB, cambios de esquema, borrado de assets Cloudinary, limpieza de `product_images`.
- Upload server-side, descarga/proxy/chequeo de URLs externas, validación de disponibilidad por red, virus scan, transformación/recorte/EXIF (la `transformation` firmada del host es opcional y se respeta).
- CSP/headers, `next.config.ts`, `remotePatterns`, cambio de `unoptimized` en storefront, o `referrerPolicy` en componentes del storefront.
- Adoptar ImageField en `/cuenta` (avatar retirado por `specs/cuenta` AC-P10) o en logos estáticos de correo/auth; migrar imágenes de proveedores/Vemper (no son campos de admin).
- RTL/Playwright/E2E y pruebas con Cloudinary real en CI (deuda declarada abajo).

## Seguridad — requisitos específicos

1. **Anti-SSRF:** el servidor nunca hace fetch, HEAD, DNS lookup ni proxy de la URL externa; los validadores solo parsean el string con `new URL()` y reglas léxicas. La preview la carga el navegador directamente (`<img src={url}>`); `referrerPolicy="no-referrer"` evita filtrar URL de página/referrer (no oculta la IP del cliente al host, documentado).
2. **Validación en frontera:** todo input de URL/archivo/metadatos se valida en el cliente (UX) y se **revalida** en el servidor en la action de firma y en el guardado del host usando los validadores compartidos. En `cloudinary-only`, el servidor rechaza valores `external` aunque el cliente sea manipulado.
3. **Firma:** el client solo recibe `{ cloudName, apiKey, timestamp, signature, folder, allowedFormats, maxFileSize, transformation? }`; nunca `apiSecret`. El componente rechaza una respuesta de firma que contenga `apiSecret` o campos inesperados/faltantes y no inicia el upload. Los parámetros firmados (`allowed_formats`, `folder`, `max_file_size`, `timestamp`) viajan también en el `FormData`; si el cliente los alterara, Cloudinary rechaza la firma. El límite real lo aplica Cloudinary; el servidor no confía en el `mimeType`/`byteSize` declarados por el cliente.
4. **Respuesta de Cloudinary:** validar `resource_type === "image"`, `secure_url` inicia con `https://res.cloudinary.com/<cloudName>/`, `public_id` cumple regex segura (sin `..`, sin `/` inicial, ≤200 chars), `format` en allowlist, `bytes` ≤ máximo, dimensiones/pixeles dentro de constraints y `public_id` dentro de la carpeta firmada (`folder + "/"`); cualquier fallo → error y no emitir valor.
5. **Modo `cloudinary-only`:** sin UI ni control de URL externa; validadores devuelven `IMAGE_URL_NOT_ALLOWED` si se intenta un valor externo; el host debe persistir solo referencias Cloudinary y su action debe rechazar `external`.
6. **Privacidad:** aviso visible junto al campo URL ("La imagen se carga desde un servidor de terceros que verá la IP de quien la mire; para evitar dependencias y riesgos, preferí subirla a Cloudinary."); opción de subida como acción primaria; documentar que en storefront una URL externa expone IP de visitantes y ensancha `img-src` en una CSP futura.
7. **Logs/errores:** no loguear URLs con query tokens, contenido de archivos ni respuestas crudas; no renderizar `detail` del servidor; mapear códigos a copy; sin `dangerouslySetInnerHTML`.

## Criterios de aceptación (medibles)

| ID | Criterio verificable | Cómo se verifica |
|---|---|---|
| **AC-IF-01** | `src/components/admin/image-field/index.ts` exporta `ImageField`, `ImageFieldMode`, `ImageFieldValue`, `ImageFieldConstraints`, `ImageFieldProps`, `validateExternalImageUrl`, `validateImageFileMetadata`, `validateUploadedImage`, `validateUploadSignature`, `isValueAllowedForMode`, `uploadToCloudinary`. No importa `@/features/**` ni `@/app/**`. | Test estático de exports/imports + `npm run sdd:arch`. |
| **AC-IF-02** | Existen y son alcanzables los estados vacío, cargando, error, reemplazar y quitar; el JSX contiene controles para `Subir`/`Elegir imagen`, `Reemplazar`, `Quitar`, `Cancelar` (este último durante carga); todo botón lleva `type="button"`; el estado `disabled` propaga a los controles interactivos. | Test estático (`image-field-ui.test.ts`) + revisión de JSX; comportamiento de transiciones cubierto por tests de validadores/transporte (deuda UI declarada). |
| **AC-IF-03** | `validateImageFileMetadata({ mimeType, byteSize }, constraints)` acepta por defecto `image/jpeg`, `image/png`, `image/webp` con `byteSize` entre 1 y 5.242.880 inclusive (boundary 5.242.880 OK; 5.242.881 → `IMAGE_TOO_LARGE`), rechaza `image/svg+xml`, `image/gif`, `image/heic`, `image/avif` (salvo `constraints.allowedFormats` lo incluya), `byteSize=0` → `IMAGE_EMPTY`, MIME desconocido → `IMAGE_TYPE_NOT_ALLOWED`. Alineado con Cloudinary: `allowedFormats` se serializa como `"jpg,jpeg,png,webp"` sin duplicar y `accept` incluye los MIME equivalentes. | Matriz de bordes en `image-field-validation.test.ts`. |
| **AC-IF-04** | `validateUploadSignature(result)` rechaza resultados `ok:false` propagando `code` (p. ej. `IMAGE_UPLOAD_NOT_CONFIGURED`, `RATE_LIMITED`, `REAUTH_REQUIRED`), rechaza `ok:true` sin `cloudName/apiKey/timestamp/signature/folder/allowedFormats/maxFileSize`, y rechaza cualquier objeto con `apiSecret` o claves no permitidas. `uploadToCloudinary` envía `FormData` con `file`, `api_key`, `timestamp`, `signature`, `folder`, `allowed_formats`, `max_file_size` y (si existe) `transformation`; **nunca** `api_secret`. | Tests con fake `ActionResult` y fake `XMLHttpRequest` (`image-field-upload.test.ts`). |
| **AC-IF-05** | `uploadToCloudinary` reporta progreso entero 0–100 cuando `lengthComputable=true` (`Math.round(loaded/total*100)` clamp 0..100), `null` cuando es falso, y ante `AbortSignal.aborted` o `signal.abort()` llama `xhr.abort()`, rechaza con código `ABORTED`, limpia listeners y no resuelve valor. Errores HTTP/red rechazan `IMAGE_UPLOAD_FAILED` sin exponer el body crudo. El componente revoca object URLs (`URL.revokeObjectURL`) al reemplazar/quitar/desmontar y aborta el upload en curso. | Test de `uploadToCloudinary` con fake XHR + aserciones estáticas de `revokeObjectURL`/cleanup/abort. |
| **AC-IF-06** | Tabla de URL externa (`validateExternalImageUrl`): acepta `https://cdn.example.com/img.png?v=1`, `https://sub.example.co/path/a.webp`, `https://8.8.8.8/x.png` (IP pública); rechaza por `IMAGE_URL_INVALID`: `http://...`, `javascript:alert(1)`, `data:image/png;base64,...`, `blob:...`, `file:///x`, `//example.com/x`, `https://user:pass@example.com/x`, `https://example.com/` con > `maxUrlLength` (default 2048; 2048 acepta, 2049 rechaza) o con espacios/controles; rechaza hosts locales/IP privadas: `https://localhost/x`, `https://foo.localhost/x`, `https://a.local/x`, `https://a.internal/x`, `https://intranet/x`, `https://127.0.0.1/x`, `https://10.0.0.1/x`, `https://172.16.5.4/x`, `https://192.168.1.10/x`, `https://169.254.169.254/latest/meta-data/`, `https://100.64.0.1/x`, `https://[::1]/x`, `https://[fc00::1]/x`, `https://[fe80::1]/x`, `https://[::ffff:127.0.0.1]/x`. En `mode:"cloudinary-only"` devuelve `IMAGE_URL_NOT_ALLOWED` y `isValueAllowedForMode({kind:"external"}, "cloudinary-only")` es `false`. | Matriz de tabla en `image-field-validation.test.ts`. |
| **AC-IF-07** | La preview usa `<img>` nativo con `referrerPolicy="no-referrer"` y `decoding="async"`; no usa `next/image`, no usa `dangerouslySetInnerHTML`, no hace `fetch`/XHR a la URL externa (el único endpoint de red en el módulo es `https://api.cloudinary.com/v1_1/` para upload). En error de carga (`onError`) muestra `role="alert"` con copy de URL rota, conserva el valor previo y no emite `onChange` con el valor inválido; en `onLoad` valida dimensiones (si hay constraints) antes de emitir. | Test estático + tests puros de `validatePreviewDimensions`/`validateUploadedImage`; interacción real de carga declarada como deuda manual. |
| **AC-IF-08** | El campo `alt` tiene label real asociado (`htmlFor`/`id`), `maxLength=160`, valor controlado; si `requireAlt` (default `true`) y hay imagen con `alt.trim()===""`, muestra error `role="alert"` asociado (`aria-invalid`, `aria-describedby`), `onValidityChange(false)`; al escribir un `alt` válido pasa a `true`. `Quitar` emite `onChange({ value: null, alt: "" })`. | Test puro de `validateAlt` + aserciones estáticas de labels/aria/onChange de Quitar. |
| **AC-IF-09** | El componente usa `fieldset`/`legend` (o label real), labels explícitos, `aria-describedby` para ayuda/error, `aria-invalid` en campos con error, `aria-live="polite"` para estados, `role="progressbar"` con `aria-valuemin=0`, `aria-valuemax=100`, `aria-valuenow` solo cuando el progreso es numérico, `aria-pressed` en los botones de fuente, foco visible con clases `focus-visible:*` y sin `outline-none` sin reemplazo; controles primarios con `min-h-11` (44px); layout mobile-first (clases base sin prefijo de escritorio y mejoras con `sm:`). | Aserciones estáticas en `image-field-ui.test.ts` + checklist manual en `design.md`. |
| **AC-IF-10** | Sin literales visuales: el fuente del componente no contiene colores hex/rgb/hsl, ni `style={{` salvo el ancho dinámico de la barra de progreso; usa clases de tokens existentes; no importa librería de iconos nueva ni usa emojis/glifos como iconos; motion definido con duración ≤200ms, curva `ease-out` y `motion-reduce`, sin `transition-all`/`transition: all`. | Test estático de regex sobre `src/components/admin/image-field/*.tsx|ts` + revisión de tokens. |
| **AC-IF-11** | Los validadores viven en un módulo isomorfo (`validate-image.ts`) sin `"use client"`, sin `window`/`document`, sin `fetch`/`XMLHttpRequest`; importable tanto por `image-field.tsx` como por una Server Action hipotética en Node. `validateUploadedImage` valida `cloudName`/`expectedFolder`/`format`/`bytes`/dimensiones/`pixels`/`secure_url`/`public_id` (rechaza `../`, `/abs`, `http:`), `validateImageReference` valida `kind:"external"` vs `cloudinary-only`, y `validateAlt` aplica max 160/required. | Tests importan los validadores directo en Node (`image-field-validation.test.ts`); assert estático de ausencia de directivas/APIs de cliente en `validate-image.ts`. |
| **AC-IF-12** | En modo `cloudinary-only` no se renderiza el input/tab de URL externa y el copy no ofrece pegar URL; el componente sigue permitiendo subir y muestra preview/progreso/cancelar/alt/reemplazar/quitar; cualquier intento de valor externo se rechaza en cliente (`IMAGE_URL_NOT_ALLOWED`). | Test estático de rama de modo + test puro de validación por modo. |
| **AC-IF-13** | `design.md` documenta con trade-offs explícitos: (a) `next/image` + `remotePatterns` vs `unoptimized` (con evidencia del repo y de Next 16.4.6), (b) privacidad de URL externa (host ve IP/UA; `no-referrer` no oculta IP), (c) enlaces que mueren y fallback/placeholder sin chequeo server-side, (d) requisitos de CSP futura (`img-src`/`connect-src`), y recomienda **Cloudinary como camino por defecto** y marca el estado actual del repo (11 usos de `unoptimized` en 10 de 13 archivos con `next/image`, sin `remotePatterns`). | Revisión documental en `sdd:verify`/checkpoint; `design.md` incluido en el commit. |
| **AC-IF-14** | `npm run test:admin-suite` (o `node scripts/run-admin-tests.mjs`) descubre y pasa los 3 archivos `tests/admin/image-field*.test.ts` en este worktree sin red ni credenciales Cloudinary; no se modifica ningún test existente. | Ejecución local de los tests en apply/verify; en este ciclo solo se verifica el plan y `sdd:verify` de la spec. |
| **AC-IF-15** | El apply no toca archivos fuera de `src/components/admin/image-field/**` y `tests/admin/image-field*.test.ts`; no agrega dependencias; `package.json`, `package-lock.json`, `next.config.ts` y `src/lib/cloudinary/sign-upload.ts` quedan intactos. | `git diff --name-only` + `npm run sdd:arch`; verificación en el recibo del apply. |
| **AC-IF-16** | El componente no registra logs con URLs/archivos/secretos y no renderiza `detail` de errores del servidor; muestra copy mapeado por código y, si existe, `code`/`correlationId` del host sin secretos. | Test estático de ausencia de `console.*` y `dangerouslySetInnerHTML`, display por `code`; revisión de copy. |

## Enmiendas a specs selladas (solo listadas; NO se editan en esta feature)

Detalle completo con líneas y justificación en `explore.md` → "Specs selladas a enmendar". Resumen:

| Spec sellada | Conflicto concreto | Enmienda que habilita la adopción |
|---|---|---|
| `specs/admin-core/spec.md` | Productos: L71/L131/L140/L177/L426 fijan portada por `public_id` manual, sin upload ni quitar; no hay campo de imagen en categorías pese al backend existente. | Adoptar `ImageField` en drawer de producto y gestor de categorías; actualizar AC-PROD-06/10; agregar persistencia external/alt y quitar en migración aditiva de la feature de adopción. |
| `specs/catalogo/spec.md` | L80 A2 y L136 Won't prohíben "upload widget Cloudinary"; L254 difiere job Cloudinary. | Permitir subida firmada/URL con ImageField; aclarar que quitar no borra filas/assets y que el job de purga sigue diferido. |
| `specs/paginas-html/spec.md` | L48/L96/L114/L212/L414-419: editor con file picker/URL propios y "portada no cambia"; firmador con `folderSuffix` limitado a `content\|home` (L12/L30 de `sign-upload.ts`). | Adoptar ImageField en "Insertar imagen"; alinear sanitizador a la allowlist URL; ampliar `CloudinaryUploadParams["folderSuffix"]`/allowlist aditivamente (`payments` y carpetas de catálogo); retirar "portada no cambia"; coordinar con G4/G5 en `apply-paginas`. |
| `specs/home-editable/spec.md` | L138-147/L351 D6: drag/drop y URL propios; L331 `signHomeImageUpload` devuelve `maxBytes` vs `maxFileSize` real del firmador; L199 URL ≤500/alt ≤160. | Delegar UI cloudinary/external en ImageField (preview/alt/estados/URL endurecida), mantener `asset` local en el host; mapear `maxFileSize`; `maxUrlLength=500`; actualizar paths. |
| `specs/pagos-config-admin/spec.md` (sellada `f77d437a04ce`) | L91/L103/L264-266: QR con firmador `payments`, validación dimensiones, preview admin-only y re-auth fresca; no menciona componente compartido ni modo `cloudinary-only`. | Usar `ImageField mode="cloudinary-only"` con constraints 256..4096/≤16MP/≤5MiB/JPEG-PNG-WebP; `signUpload` envuelve action con proof de re-auth y mapea `REAUTH_REQUIRED`/`PASSWORD_NOT_SET`/`RATE_LIMITED`; revalidación server compartida; `folderSuffix:"payments"` requiere la enmienda de `paginas-html`. |
| `specs/cuenta/spec.md` | AC-P10 retira avatar de `/cuenta`; `account-settings.tsx` quedó huérfano con upload mock. | Sin enmienda: NO adoptar ImageField en cuenta sin reabrir contrato/backend. |
| `specs/vemper/spec.md` | D5 (L67) rehospeda imágenes de proveedor; no es campo de admin. | Sin enmienda: no usa ImageField. |
| `specs/storefront/spec.md` | L71 snapshot de imagen del carrito; sin contrato CSP/external. | Sin enmienda ahora; F5 (seguridad/CSP) decidirá allowlist/fallback. |

> Gate: las specs selladas se enmiendan y re-sellan **antes** de cada apply de adopción. Esta spec solo crea el componente compartido y no modifica consumidores.

## Dependencias y supuestos declarados

- **Firmador existente en `origin/main`:** `src/lib/cloudinary/sign-upload.ts` (HMAC-SHA1, `folderSuffix: "content" | "home"`, `allowedFormats`, `maxFileSize`, `timestamp`, `transformation?`; devuelve `cloudName/apiKey/timestamp/signature/folder/allowedFormats/maxFileSize/transformation?`). El contrato de `signUpload` de ImageField replica **exactamente** esos campos camelCase; el componente los traduce a los nombres snake_case de Cloudinary en el `FormData`.
- **No probado en este ciclo:** integración real con Cloudinary ni validez de `max_file_size` como parámetro firmado (deuda ya declarada en `paginas-html` y en `pagos-config-admin`; el apply debe verificarlo con credenciales de staging; si Cloudinary no lo acepta, el host usará upload preset firmado equivalente sin cambiar el contrato de ImageField).
- **Convención de tests:** no hay RTL/Playwright; los tests serán `node:test` con funciones puras + aserciones estáticas, patrón ya usado en `tests/admin/*.test.ts`.
- **Sin cambios de esquema:** esta spec no toca DB ni `db/schema.sql`; las migraciones de external/alt/quitar pertenecen a las features de adopción.

## Pedido incompleto — deuda y dependencias aceptadas

```text
🛑 El pedido tal cual deja deuda (consciente, acotada por "solo specs/**; NO apply"):
- Falta / se saltea: adoptar ImageField en productos, categorías, home, páginas y QR (solo se entrega el componente, el inventario y el plan de adopción).
  Costo después: las pantallas siguen con sus UIs actuales/planificadas hasta que se apliquen las enmiendas y features de adopción; la UI de productos sigue sin upload/quitar/alt.
  Para cerrarlo: enmendar y re-sellar admin-core/catalogo/paginas-html/home-editable/pagos-config-admin y aplicar F1–F4 (ver explore.md → Plan de adopción).
- Falta / se saltea: ampliar el allowlist del firmador (`content|home`) para `payments` y carpetas de catálogo (no está en scope de esta spec; dueño `paginas-html`).
  Costo después: las actions de firma de QR/productos/categorías devolverían null/503 hasta ampliar el firmador.
  Para cerrarlo: enmienda aditiva de `paginas-html` (+ `pagos-config-admin` ya la pide) antes del apply de F1/F4.
- Falta / se saltea: E2E/RTL con DOM real y prueba de upload contra Cloudinary real (el repo no tiene harness DOM; CI sin credenciales/red).
  Costo después: teclado/foco/onLoad/onError reales y límites reales de Cloudinary no corren en CI; se cubren con tests puros/estáticos + fake XHR + checklist manual.
  Para cerrarlo: spec de infra de tests (RTL/Playwright) y checklist de staging con `CLOUDINARY_*` reales.
- Falta / se saltea: CSP/headers y decisión de URLs externas en storefront (hoy `proxy.ts` sin CSP; 11 usos de `unoptimized` en 10 de 13 archivos con `next/image`).
  Costo después: una URL externa arbitraria obliga a `img-src https:` amplio o allowlist cuando se configure CSP; storefront expone IP del visitante al host externo.
  Para cerrarlo: spec de seguridad/CSP (F5) con allowlist/Cloudinary por defecto y evaluación de `referrerPolicy`/fallback en storefront.
```

## Preguntas abiertas (máx. 3)

1. **URLs externas en catálogo/storefront:** ¿los productos/categorías deben aceptar URL externa además de Cloudinary (requiere migración aditiva de `product_images`/`categories` y extender `resolveCover`/consultas/PDP) o preferís que `ImageField` esté disponible pero esas pantallas usen `mode="cloudinary-only"` en v1? Recomendación: `upload-or-url` en home/páginas y evaluar `cloudinary-only` para catálogo hasta tener allowlist/CSP; si se acepta external, migrar columnas en F1.
2. **`alt` obligatorio y persistencia:** ¿`requireAlt=true` en todas las pantallas (producto usa fallback `product.title`, categoría `category.name`, QR texto de pago) o preferís que el `alt` sea editable pero opcional en campos donde el contexto ya provee texto? Recomendación: obligatorio en home/páginas/QR; en producto/categoría guardar `alt` nullable con fallback al título/nombre si aún no hay columna.
3. **CSP futura y URLs externas:** cuando se configure CSP, ¿aceptás `img-src https:` (cualquier host, necesario para URLs externas arbitrarias) o imponés allowlist de hosts/Cloudinary-only en superficies públicas? Recomendación: `img-src 'self' https://res.cloudinary.com` + `connect-src 'self' https://api.cloudinary.com` y tratar la URL externa como excepción con allowlist por campo, no `https:` global.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-14 sha256:36dad22dc25c
