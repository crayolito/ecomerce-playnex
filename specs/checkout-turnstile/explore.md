# Explore — checkout-turnstile

> Fase de solo lectura (explore + spec). No se toca `src/**`, no se crean migraciones, no se
> llama a Cloudflare. Fecha: 2026-12-14. Base: `origin/main` `50fee7e` en worktree
> `../playnex-spec-turnstile`, rama `spec/checkout-turnstile`.
> Fuentes: código real del repo, `specs/checkout*`, `specs/storefront`, `specs/cuenta`,
> `docs/ops/env-produccion.md`, `docs/auditoria/INFORME-2.md` §F-1 y `tests/checkout/turnstile.test.ts`.

## Memoria previa consultada

- Engram (`playnexstore`): búsqueda de «Turnstile captcha checkout site key secret» → **sin memorias**
  de implementación previa. Búsqueda de enmiendas de specs → **#1692** (auditoría 2026-12-10) y
  **#1699** (sesión de enmiendas 2026-12-11: worktrees de specs, commits sin trailers con `env -i`,
  `DATABASE_URL_TEST` por worktree, `sdd-gate approve` es del dev).
- **#1692 / auditoría F-1** confirma lo que se ve en el repo: `verify.ts` acepta tres nombres de secret
  y `.env.example` no declara ninguno; la recomendación de auditoría fue elegir UN nombre canónico y
  declararlo. R2 de esta spec va más lejos por orden del dev: elimina los alias (ninguno está cargado
  en ningún entorno; `docs/ops/env-produccion.md` los marca ausentes en todos).
- CodeGraph: el índice local del worktree no está inicializado (`.codegraph/` sólo contiene
  `.gitignore`); se consultó el índice MCP del repo principal con `codegraph_explore` sobre
  `GuestTurnstileSlot`, `CheckoutPaymentClient`, `OrderRecoverClient`,
  `createTurnstileCaptchaPort`, `resolveTurnstileSecret` y `TurnstileSlot` de Cuenta. Para habilitar
  el índice local en el worktree haría falta `codegraph init` (no se ejecutó por iniciativa).
  La evidencia de llamadas se contrastó además con `rg`/lectura directa sobre `50fee7e`.
- Sin memoria previa de un widget real de Turnstile en Checkout; el repo es la fuente de verdad.

## Qué existe hoy (evidencia)

### Widget / superficies

- `src/features/checkout/components/guest-turnstile-slot.tsx:11-36`: `GuestTurnstileSlot` **sólo**
  renderiza una tarjeta con `<input id="turnstile-dev-token" data-testid="turnstile-token-input">`
  que llama `onToken(e.target.value.trim())`. No lee site key, no carga el script de Cloudflare, no
  monta widget. El comentario (`:8`) admite que el widget real falta.
- `src/features/checkout/components/checkout-payment-client.tsx:293`: renderiza
  `<GuestTurnstileSlot onToken={setCaptchaToken} />` sólo cuando `isGuest` (`sessionEmail === null`,
  `:61`). Guarda `captchaToken` en estado (`:56`), calcula `captchaOk = !isGuest || captchaToken.length > 0`
  (`:98`) y lo envía en `POST /api/orders` sólo si existe (`:140-150`). Un `CAPTCHA_FAILED` del
  servidor pasa por `checkoutErrorCopy` (`lib/checkout-error-copy.ts:39-43`).
- `src/features/checkout/components/order-recover-client.tsx:104`: renderiza el mismo slot y exige
  `captchaToken !== ""` para habilitar submit (`:35,40`); envía `{ email, captchaToken }` a
  `POST /api/orders/recover` (`:55`).
- `src/app/(shop)/checkout/pago/page.tsx`: Server Component con `Suspense` + `CheckoutPagoBody`
  async que llama `getSession()`/`readStoreCurrencyState()` (request-time por cookies). No lee
  `TURNSTILE_SITE_KEY` ni pasa site key.
- `src/app/(shop)/pedido/recuperar/page.tsx`: Server Component **sin** `connection()` ni lectura de
  request-time; el cuerpo es síncrono y renderiza `OrderRecoverClient` dentro de `Suspense`. Si se
  leyera `process.env.TURNSTILE_SITE_KEY` ahí sin marcar request-time, el valor podría quedar
  fijado en prerender/build.

### Verificación server-side

- `src/features/checkout/lib/turnstile/verify.ts:14-21`: `resolveTurnstileSecret(env)` lee, en orden,
  `TURNSTILE_SECRET_KEY`, `CLOUDFLARE_TURNSTILE_SECRET_KEY` y `TURNSTILE_SECRET` con `.trim()`;
  devuelve `null` si todo queda vacío. El comentario dice «Nombres env NO VERIFICADOS».
- `verify.ts:28-72`: `createTurnstileCaptchaPort({ env, fetchFn, timeoutMs })` implementa
  `CaptchaPort.verify({ token, remoteIp })`: sin secret → `BusinessError(CAPTCHA_FAILED)` sin fetch;
  token vacío o > 2048 → `CAPTCHA_FAILED`; `POST https://challenges.cloudflare.com/turnstile/v0/siteverify`
  form-urlencoded con `secret`, `response` y `remoteip` opcional; timeout 5000 ms; no-2xx, `success !== true`,
  red/timeout → `CAPTCHA_FAILED`. No hay guard de claves de prueba en producción ni verificación del
  `NODE_ENV`.
- Consumers: `src/app/api/orders/route.ts:114` inyecta `captcha: createTurnstileCaptchaPort()` en
  `createOrder`; `src/app/api/orders/recover/route.ts:67` llama `createTurnstileCaptchaPort().verify(...)`
  antes del rate limit y de la consulta; **`src/features/cuenta/lib/captcha.ts:2,12`** reutiliza el mismo
  puerto (registro y recuperación de contraseña). `src/features/cuenta/components/turnstile-slot.tsx`
  es otro componente cliente con input manual `id="turnstile-token"` (`:30`), fuera de R3.
- Contratos HTTP: `POST /api/orders` y `POST /api/orders/recover` reciben `captchaToken` string en
  sus schemas (`lib/contract.ts`); no cambian shape ni codes por R3.

### Env / infra

- `.env.example`: no contiene ninguna variable `TURNSTILE_*` ni `CLOUDFLARE_*`.
- `docs/ops/env-produccion.md:28,60,61`: `CLOUDFLARE_TURNSTILE_SECRET_KEY`, `TURNSTILE_SECRET` y
  `TURNSTILE_SECRET_KEY` figuran como «no está en .env.example» y «ausente en todos» los archivos de
  valores revisados por la auditoría. `docs/ops/despliegue-1.md:54,178-179` repite que ninguno está
  presente en `.env`/`.env.local` y que el borde falla cerrado.
- `src/proxy.ts` sólo agrega `Cache-Control: no-store` y `Referrer-Policy: no-referrer` a paths
  sensibles; no hay CSP global en `proxy.ts` ni en `next.config.ts`. `NEXT_PUBLIC_APP_URL` es la
  única variable de build documentada; no existe `NEXT_PUBLIC_TURNSTILE_*`.
- `src/lib/log/app-log.ts:25-39`: `logEvent(level, event, fields)` emite una línea JSON con campos
  planos y trunca strings a 300 chars; `warn` va por `console.warn`. Es el mecanismo existente para
  registrar el guard R5 sin imprimir el valor.

### Tests actuales

- `tests/checkout/turnstile.test.ts`: cubre secret ausente → `CAPTCHA_FAILED`, token ausente/inválido,
  `success:false` → `CAPTCHA_FAILED` y `success:true` OK; red caída → `CAPTCHA_FAILED`. Usa `fetchFn`
  inyectado o no llama fetch cuando falta secret. No prueba aliases, guard R5, site key, widget, HTML
  de producción ni estados de UI.
- `scripts/run-checkout-tests.mjs` descubre `tests/checkout/*.test.ts` y `.test.mjs` bajo
  `node --test --test-concurrency=1` con `--experimental-strip-types`; `sdd.receipt.json` ya ejecuta
  `test:checkout` y `build` en `sdd:verify`.
- `tests/ops/tick-registry.test.mjs` es precedente de transpolar `.ts` con el paquete `typescript`
  del proyecto para testear módulos sin imports de servidor; `react-dom/server` (`renderToStaticMarkup`)
  está disponible en `node_modules` (React 19.3.0), lo que permite un sentinel SSR sin navegador.

## Propiedades del cambio

| Propiedad | Respuesta | Consecuencia |
|---|---|---|
| **Reversible** | Sí: sin migraciones ni cambios de datos/DB; se revierte el código y los valores de entorno. Los alias eliminados dejan de leerse (volver atrás exige restituir el archivo o el env). | Riesgo de despliegue bajo si se cargan las dos variables canónicas; sin secret el captcha falla cerrado. |
| **Quién consume** | Browser en `/checkout/pago` (invitado) y `/pedido/recuperar`; script y endpoint **externos** de Cloudflare (`challenges.cloudflare.com`); `verify.ts` compartido con Cuenta (registro/recuperación). | Contrato externo: widget y `siteverify`; el contrato público HTTP de Checkout no cambia. |
| **Cuándo corre** | Widget en el cliente al montar/expirar; site key por request en SSR; verify server-side por cada `POST /api/orders` guest y `POST /api/orders/recover`. | Requiere que la site key se lea en runtime (no build) y que `/pedido/recuperar` sea request-time. |
| **Qué volumen** | Sólo invitados en checkout y recuperación; el usuario con sesión no monta widget. Un script externo y un request siteverify por intento. | Sin costo de DB; añade una dependencia de red externa en el navegador y en verify (ya existente). |
| **Dinero / auth / datos sensibles** | **Sí**: camino de creación de pedido (dinero) y anti-bot; el secret es secreto de servidor; la site key es pública pero no debe hornearse por `NEXT_PUBLIC_*`. `verify.ts` también protege registro/recuperación de Cuenta. | Riesgo **MEDIO**: sin cambio de lógica de dinero/stock/DB, pero un bypass o un fallo abierto bloquea/expone el checkout; se mantiene fail-closed. |
| **Infra** | No hay migración ni cambio de contenedor; se agregan dos variables de entorno runtime (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) y una dependencia externa de navegador. | Operador debe cargar ambos nombres canónicos; CSP futura debe permitir `challenges.cloudflare.com` (D-3). |

## Blast radius (codegraph)

| Símbolo / archivo | Consumidores / llamadores | Impacto del cambio |
|---|---|---|
| `GuestTurnstileSlot` (`src/features/checkout/components/guest-turnstile-slot.tsx`) | `CheckoutPaymentClient` (`checkout-payment-client.tsx:293`), `OrderRecoverClient` (`order-recover-client.tsx:104`) | Cambia a widget real + estados prod/dev/error; su prop de entrada suma la site key. Ambos consumidores deben pasar el valor resuelto y seguir entregando el token por `onToken`. |
| `CheckoutPaymentClient` (`.../checkout-payment-client.tsx`) | `CheckoutPagoBody` en `src/app/(shop)/checkout/pago/page.tsx` | Suma prop de site key desde el Server Component; conserva `captchaToken`, `canSubmit`, body de `POST /api/orders` y copy de `CAPTCHA_FAILED`. |
| `OrderRecoverClient` (`.../order-recover-client.tsx`) | `PedidoRecuperarPage` en `src/app/(shop)/pedido/recuperar/page.tsx` | Suma prop de site key; conserva `captchaToken` y body de `POST /api/orders/recover`. |
| `CheckoutPagoPage` (`src/app/(shop)/checkout/pago/page.tsx`) | Ruta `/checkout/pago` (proxy `no-store`) | Resuelve `TURNSTILE_SITE_KEY` en request-time (ya depende de cookies) y la pasa como prop; no lee alias ni `NEXT_PUBLIC_*`. |
| `PedidoRecuperarPage` (`src/app/(shop)/pedido/recuperar/page.tsx`) | Ruta `/pedido/recuperar` (proxy `no-store`) | Debe volverse request-time (`connection()` o equivalente) para no hornear la site key en prerender y pasar la prop al cliente. |
| `resolveTurnstileSecret` / `createTurnstileCaptchaPort` (`.../lib/turnstile/verify.ts`) | `/api/orders` (`route.ts:114`), `/api/orders/recover` (`route.ts:67`), `src/features/cuenta/lib/captcha.ts:2,12` (registro y recuperación de Cuenta), `tests/checkout/turnstile.test.ts` | Pasa a leer sólo `TURNSTILE_SECRET_KEY`; agrega guard R5 de producción (secret y site key test) con log estructurado; mantiene fail-closed, timeout y contrato de `CaptchaPort`. Impacto indirecto en Cuenta: deja de aceptar alias y hereda el guard, sin cambio de contrato de Cuenta. |
| `TurnstileSlot` de Cuenta (`src/features/cuenta/components/turnstile-slot.tsx`) | `register-form.tsx`, `password-reset-form.tsx` | **No se toca** (R3 acota widget a Checkout guest + recover). Comparte el patrón de input manual y el puerto `verify.ts`; queda deuda explícita D-4 si en producción Cuenta sigue sin widget. |
| `POST /api/orders` y `POST /api/orders/recover` | Clientes Checkout, tests de create-order/order-access | **Sin cambio de contrato** (body, status, codes, schemas). El token sigue siendo `captchaToken`; `CAPTCHA_FAILED` sigue siendo 422 vía `BusinessError`. |
| `src/proxy.ts` / `next.config.ts` | Todas las rutas | No se toca CSP en esta feature; D-3 documenta que al introducir CSP habrá que permitir `challenges.cloudflare.com`. |
| `logEvent` (`src/lib/log/app-log.ts`) | Mail, jobs, etc. | Reuso sin cambios; nuevo evento `warn` con nombre de variable y sin valor. |

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| Checkout invitado → widget → `POST /api/orders` | Sí: widget real + site key runtime + guard/alias en verify | Sí (`turnstile.test.ts` + suites create-order); UI sin test | 2–3 / 3 (widget/HTML/estado + verify con fetch inyectado) |
| `/pedido/recuperar` → widget → `POST /api/orders/recover` | Sí: widget real + request-time site key | Sí parcial (Turnstile port); UI sin test | 2 / 3 |
| Checkout con sesión (logueado) | No: no monta widget ni exige captcha (`isGuest === false`) | Sí (create-order) | 3 / 3 (no regresión) |
| Cuenta registro / recuperación (`features/cuenta/**`) | Indirecto: comparte `verify.ts` (alias/guard) pero su UI `TurnstileSlot` no se toca | Sí (cuenta + verify compartido) | 3 / 3 en verify; widget de Cuenta fuera de scope (D-4) |
| Contrato externo Cloudflare Turnstile (script + siteverify) | Sí: script cliente y POST existente | Sólo siteverify con `fetchFn` inyectado; widget no | 2 / 3 (sin red real en tests) |
| Env/deploy (`.env.example`, docs ops, Dokploy) | Sí: declarar `TURNSTILE_SITE_KEY`/`TURNSTILE_SECRET_KEY`, eliminar alias | No | 1 / 2 (docs + audit-env) |
| CSP / proxy | No se implementa; sólo se documenta D-3 | No | Deuda Hardening |

## Riesgo

**MEDIO.** No cambia dinero, stock, idempotencia, DB ni el contrato HTTP; pero toca el único camino
para completar un pedido de invitado y comparte el puerto de captcha con registro/recuperación de
Cuenta. Riesgos concretos:

1. **Abrir el captcha por accidente:** si el guard R5 no corre o la UI de producción mostrara el
   input manual, se podría inyectar un token cualquiera (el servidor igual falla cerrado sin secret o
   si siteverify rechaza, pero se rompe la garantía anti-bot y el checkout). Mitigación: R5 + R6 +
   sentinel de HTML productivo + tests de fetch no llamado.
2. **Site key horneada en build o alias silencioso:** leer `NEXT_PUBLIC_*` o dejar el prerender de
   `/pedido/recuperar` fijaría la key en build; un operador con alias viejo quedaría sin secret y el
   checkout fallaría cerrado en producción. Mitigación: R1/R2 + `connection()` en la página +
   declaración en `.env.example` y docs.
3. **Widget sin recuperación:** token de un solo uso/expiración (300 s) deja el botón habilitado con
   token gastado tras un `CAPTCHA_FAILED`; se especifica limpiar token/resetear widget y deshabilitar
   submit hasta token nuevo.
4. **Dependencia externa:** `challenges.cloudflare.com` puede fallar o ser bloqueado por CSP futura;
   el widget debe mostrar error claro y no romper el resto del checkout; tests sin red real (R8).

## Estado de tests y deuda visible

- **Cubiertos hoy:** `tests/checkout/turnstile.test.ts` (secret ausente, token inválido, `success:false`,
  red caída, `success:true`, fetch inyectado); suites de create-order/order-access/rate-limit que
  usan el puerto; tests de Cuenta que usan `verify.ts`.
- **Huecos a cubrir por esta spec:** aliases ignorados, `TURNSTILE_SITE_KEY` runtime/resolver,
  guard R5 (secret y site key, dev/test permitidos, log sin valor), widget real con cargador/`window.turnstile`
  inyectable, estados prod/dev/error, bloqueo de submit sin site key, reset tras `CAPTCHA_FAILED`/expiración,
  sentinel de HTML productivo sin `turnstile-dev-token`, declaración env/docs.
- **Segundo eje:** contrato externo (respuesta `siteverify`, script de Turnstile), tiempo (expiración
  de token 300 s / timeout 5 s), seguridad (fail-closed, guard de claves de prueba, no filtrar secret
  en logs ni HTML), no-determinismo de red evitado con fetch inyectado.
- **Deuda visible fuera de esta spec:** CSP global inexistente (D-3), widget de Cuenta sigue siendo
  input manual (D-4), SRI del script de Cloudflare no fijado (D-5), sin prueba contra Cloudflare
  real (R8; validación manual de deploy).
- **Sin cambios de DB/migraciones**; no aplica dump ni cascade.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
