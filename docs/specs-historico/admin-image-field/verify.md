# Verify — `admin-image-field` (`ImageField` compartido)

- **Spec:** `specs/admin-image-field/spec.md` (sellado `36dad22dc25c`, sin editar)
- **Design / Tasks:** `specs/admin-image-field/design.md` · `specs/admin-image-field/tasks.md`
- **Base del apply:** `f54fbdb5999447b1616a9d43046d7eaaa4b5a204`
- **Rama / worktree:** `feat/admin-image-field` en `../playnex-apply-imagefield`
- **Alcance entregado:** `src/components/admin/image-field/**`, `tests/admin/image-field*.test.ts`, `specs/admin-image-field/verify.md` y sección "Decisiones 2026-12-14" en `design.md`.
- **Fuera de alcance (intacto):** consumidores (home, páginas, productos, pagos), `src/lib/cloudinary/**`, `next.config.ts`, `package.json`, `package-lock.json`, DB/migraciones, tests existentes.

## Resultado de verificación automática

| Gate / suite | Evidencia local |
|---|---|
| `npm run typecheck` | verde |
| `npx eslint src/components/admin/image-field --max-warnings=0` | verde (warning de `<img>` documentado con excepción por diseño anti-SSRF) |
| `npm run sdd:arch` | verde (sin imports `features/**` ni `app/**`) |
| `tests/admin/image-field-validation.test.ts` | 10/10 pass |
| `tests/admin/image-field-upload.test.ts` | 7/7 pass |
| `tests/admin/image-field-ui.test.ts` | 10/10 pass |
| `npm run test:admin-suite` | descubre los 3 archivos `image-field*.test.ts`; sin red ni Cloudinary real |
| `npm run sdd:verify` | recibo emitido en `.sdd/receipt.json`, árbol del index verificado |

Cobertura por AC (detalle en los nombres de cada test):

- **AC-IF-01:** barrel completo + ausencia de imports `features/`/`app/`/`next/`.
- **AC-IF-02:** controles `Subir archivo`, `Pegar URL`, `Elegir imagen`, `Reemplazar`, `Quitar`, `Cancelar`; todo `<button type="button">`; `disabled` propaga (atributo nativo en `fieldset` y controles).
- **AC-IF-03:** matriz de MIME/tamaño, boundary 5_242_880 / 5_242_881, `IMAGE_EMPTY`/`IMAGE_TYPE_NOT_ALLOWED`/`IMAGE_TOO_LARGE`, formatos normalizados.
- **AC-IF-04:** firma allowlist exacta, rechazo de `apiSecret`/extras/faltantes, propagación de códigos del host; `FormData` con campos exactos y sin `api_secret`; validación de respuesta Cloudinary.
- **AC-IF-05:** progreso entero 0–100 y `null` sin `lengthComputable`, `AbortSignal`/`AbortController` → `ABORTED`, `xhr.abort()`, limpieza de listener, errores HTTP/red/timeout/JSON sin body crudo, `revokeObjectURL` y abort al desmontar/quitar.
- **AC-IF-06:** tabla de URLs externas (§4.2): solo https, rechazo de `http:`, `data:`, `javascript:`, `blob:`, `file:`, userinfo, espacios/controles, hosts locales/single-label, IPs privadas/reservadas IPv4/IPv6/mapped; longitud 2048/2049; `cloudinary-only` → `IMAGE_URL_NOT_ALLOWED`.
- **AC-IF-07:** `<img>` nativo con `referrerPolicy="no-referrer"` y `decoding="async"`, sin `next/image`, sin `dangerouslySetInnerHTML`, sin `fetch`/XHR a la URL externa; preview solo emite en `onLoad` válido; `onError` → `IMAGE_BROKEN` conservando valor previo.
- **AC-IF-08/09:** `fieldset`/`legend`, labels reales (`htmlFor`/`id`), `aria-describedby`, `aria-invalid`, `role="alert"`, `aria-live="polite"`, `role="progressbar"` con min/max/valuenow condicional, `aria-pressed`, `focus-visible:*`, `min-h-11`, layout mobile-first (`flex-col` base + `sm:`); `alt` `maxLength={160}` y `Quitar` emite `{ value: null, alt: "" }`.
- **AC-IF-10:** tokens de `globals.css` (sin hex/rgb/hsl), sin `transition-all`, motion `duration-150 ease-out` + `motion-reduce:`, único `style` inline en la barra de progreso, sin iconos/emojis/librería nueva.
- **AC-IF-11:** `validate-image.ts` isomorfo (sin `"use client"`, DOM, `fetch`/XHR ni `node:`), tests en Node.
- **AC-IF-12:** `cloudinary-only` no renderiza toggle ni formulario URL, no usa la `url` externa como `src` y rechaza valores externos con `IMAGE_URL_NOT_ALLOWED`.
- **AC-IF-13:** trade-offs (a–d) en `design.md` + decisiones del dev Q1–Q3 en "Decisiones 2026-12-14".
- **AC-IF-14:** 3 archivos `image-field*.test.ts` planos, descubiertos por `scripts/run-admin-tests.mjs`, sin modificar tests existentes.
- **AC-IF-15:** `git diff --name-only f54fbdb5999447b1616a9d43046d7eaaa4b5a204..HEAD` limitado al scope; `package.json`, `package-lock.json`, `next.config.ts`, `src/lib/cloudinary/sign-upload.ts` intactos.
- **AC-IF-16:** sin `console.*`, sin `dangerouslySetInnerHTML`/`innerHTML`/`eval`, copy por `code` + `correlationId` opcional, sin `detail` crudo.

## Checklist manual — móvil y teclado (NO corre en CI)

> Deuda declarada: el repo no tiene RTL/Playwright/dom real en CI; esta lista se ejecuta a mano en staging/local con un admin autenticado.

### Móvil (viewport 360px y 320px)

- [ ] Layout de una columna sin overflow horizontal; preview con `aspect-square` estable (sin saltos de layout) al cargar y al reemplazar.
- [ ] Botones principales (Subir archivo, Pegar URL, Elegir imagen, Ver vista previa, Reemplazar, Quitar, Cancelar) tienen target táctil ≥44px (`min-h-11`) y no se cortan en 320px.
- [ ] El input file nativo es enfocable/operable en móvil; elegir una imagen abre el picker y al re-elegir el mismo archivo vuelve a disparar el flujo.
- [ ] Preview de URL externa muestra spinner y luego imagen; URL rota muestra alerta y conserva la imagen previa.
- [ ] Durante subida se ve barra de progreso (0–100% o "Procesando…" si es indeterminado) y botón Cancelar; cancelar no cambia el valor y no deja preview colgada.
- [ ] Teclado virtual en `alt`: `maxLength=160`, no tapa controles críticos, error `IMAGE_ALT_REQUIRED` visible al intentar guardar sin texto.

### Teclado (desktop)

- [ ] `Tab`/`Shift+Tab` recorren en orden lógico: toggle de origen (solo `upload-or-url`) → Elegir imagen (anillo visible en el label por `peer-focus-visible`) → input URL / Ver vista previa (cuando aplica) → Reemplazar/Quitar → alt.
- [ ] `Enter`/`Space` activan todos los botones nativos (`type="button"`); el input file se abre con `Enter`/`Space` desde el foco.
- [ ] Foco visible en todos los controles con `focus-visible:outline-action`; sin `outline-none` sin reemplazo.
- [ ] Lector de pantalla: `legend`/`label` anunciados; `aria-pressed` refleja la fuente activa; progreso anuncia `aria-valuenow`; estados se anuncian por `aria-live="polite"`; errores por `role="alert"` con `aria-describedby`/`aria-invalid`.
- [ ] En `cloudinary-only` no hay controles de URL en el orden de tabulación ni copy que ofrezca pegar URL; un valor externo inyectado muestra `IMAGE_URL_NOT_ALLOWED` y no dispara request al host externo.

### Seguridad / comportamiento

- [ ] URLs rechazadas (`http://`, `data:`, `javascript:`, `blob:`, `file:`, `localhost`, `*.local`, `10.x`, `169.254.169.254`, IPv6 privada/mapped, userinfo) muestran error sin vista previa.
- [ ] DevTools → Network: la preview de URL externa la pide el navegador; ninguna request sale del servidor Next por esa URL; subida solo va a `https://api.cloudinary.com/v1_1/<cloudName>/image/upload`.
- [ ] `signUpload` ausente → `IMAGE_UPLOAD_NOT_CONFIGURED`; firma con `apiSecret`/extras → `IMAGE_SIGNATURE_INVALID` sin iniciar XHR.
- [ ] Tipo/tamaño/dimensiones inválidos muestran error antes de firmar/subir; `Quitar` limpia imagen y `alt`; `Reemplazar` conserva la imagen previa hasta confirmar la nueva.
- [ ] `disabled` deshabilita todos los controles; `onBusyChange(true)` durante validación/firma/subida/preview y `onValidityChange(false)` con `alt` requerido vacío o modo inválido.

## Desvíos respecto de `tasks.md` / `design.md`

- **U4 partida en 4 commits** para respetar el límite de <400 líneas por unidad y el lint `react-hooks/set-state-in-effect`: además de `image-field-styles.ts`, `image-field.tsx` e `index.ts`, se agregaron `image-field-controls.tsx` (permitido por tasks §U4 paso 8), `image-field-helpers.ts` y `use-image-field-state.ts`. El contrato público de `index.ts` no cambió.
- **Reset por cambio de `value`/`mode`** se implementó remontando `ImageFieldInner` con `key` (evita `setState` síncrono en effect y mantiene cleanup de object URL/abort al desmontar).
- **U2 y U5** también se separaron en commits de código y tests para mantener cada commit <400 líneas.
- **Tests existentes `orders-detail`**: en la primera corrida de `test:admin-suite` fallaron por FK `order_items_variant_id_fkey` con `product_variants` vacío en la BD de test recién creada; luego de quedar una variante persistida en la BD de test, la re-ejecución pasó. No se modificó ningún test existente ni archivo fuera del scope.

## Deuda declarada

- Sin RTL/Playwright/E2E: teclado/foco/`onLoad`/`onError` reales y el picker de archivos no corren en CI; se cubren con tests puros/estáticos, fake XHR y checklist manual.
- Sin prueba contra Cloudinary real: `max_file_size` como parámetro firmado y comportamiento real de Cloudinary quedan para staging; el respaldo es la revalidación de `bytes`/`format` de la respuesta.
- Adopción real en producto/categoría/home/páginas/QR y ampliación de allowlist del firmador (`payments`, catálogo) pertenecen a enmiendas posteriores; no se tocaron acá.
- CSP futura: recomendación `img-src 'self' data: https:` anotada para el ciclo Hardening de seguridad web; el QR queda protegido por la regla Cloudinary-only de la aplicación, no por CSP. Reevaluar `blob:` de la preview local y `style` inline de progreso.
- Persistencia de `external`/`alt` y fallback de dead links en storefront: fuera de este componente.

## Preguntas abiertas

1. Sin preguntas bloqueantes para este apply; Q1–Q3 quedaron registradas en `design.md` y no contradicen ningún AC del spec sellado.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/frontend-layers.mdc e3e1370e
