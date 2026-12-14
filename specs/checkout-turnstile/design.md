# Design — checkout-turnstile (widget compartido, site key runtime, secret canónico y guard)

> Fecha: 2026-12-14. Base: `spec/checkout-turnstile` (`3843f43`) en worktree
> `../playnex-design-turnstile`, rama `spec/checkout-turnstile-design`.
> Insumos: `specs/checkout-turnstile/explore.md`, `specs/checkout-turnstile/spec.md` (con la
> enmienda de alcance que cierra D-4), repo real.
> **Fase DESIGN/TASKS:** solo `specs/**`; no se toca `src/**`, no se ejecuta apply, no se sella
> `design.md`/`tasks.md` (el gate del repo exige spec aprobada, no sella diseño ni tareas).
> Sin migraciones, sin cambios de contrato HTTP y sin dependencias npm nuevas.

## 1. Decisiones y justificación

| # | Tema | Decisión | Por qué |
|---|---|---|---|
| D-UI-1 | Componente único | **Un solo `TurnstileWidget`** en `src/components/turnstile/` (`TurnstileWidget.tsx` + modelo/lógica pura), consumido por **4 superficies / 3 flujos** mediante los slots existentes: `GuestTurnstileSlot` (checkout invitado `/checkout/pago` y recuperación `/pedido/recuperar`) y `TurnstileSlot` de Cuenta (registro `/register` y recuperación `/recuperar-contrasena`). | Un único cargador, una única máquina de estados y una única política de reset evita divergencias entre superficies; los slots conservan su `data-testid="turnstile-slot"`, copy y layout actuales. Responde a AC-CUENTA-1. `src/components/` no importa `features/` (regla de `arch`): el componente recibe todo por props y no conoce Checkout ni Cuenta. |
| D-UI-2 | Carga diferida del script | **Inyección dinámica en cliente desde un loader propio** (`loadTurnstileScript.ts`), disparada en `useEffect` al montar el widget con `siteKey` usable; URL `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`; `async` + `defer`; dedupe por singleton + `window.turnstile` + `script[data-turnstile-script]`. El HTML SSR **no** contiene el `<script>`. | `render=explicit` es el patrón oficial para controlar cuándo y dónde se monta el widget y poder resetearlo/quitarlo. Se descarta `next/script strategy="beforeInteractive"` (bloquea hidratación/inyecta en HTML) y `lazyOnload` (puede demorar el challenge más que el primer intento de submit y complica el timeout/reintento). El loader propio permite dedupe, timeout (`10 s`), error recuperable y retry determinista con dobles en tests, sin depender de red. |
| D-UI-3 | Token caducado / de un solo uso | El token vive **sólo en estado React** (`useTurnstileChallenge`), nunca en storage/cookie/URL/logs/atributos DOM. `expired-callback`, `error-callback` y `timeout-callback` llaman `onToken("")`. Ante `expired-callback`, además se resetea el widget (`window.turnstile.reset(widgetId)`; si falla, remount por `instanceKey`). Ante **cualquier respuesta HTTP** del servidor en un submit protegido (éxito o error), el formulario llama `resetAfterResponse()`: limpia token y bumpea `resetKey`; el widget ejecuta `onToken("")` + reset/remount. Ante error de red sin respuesta, conserva el token si sigue vigente (no se gastó). Un submit pendiente bloquea un segundo intento (`pending`/disabled). | El token de Turnstile es de un solo uso y expira a los 300 s. Sin reset tras `CAPTCHA_FAILED` (o tras un éxito con el formulario aún visible, como recover) el botón quedaría habilitado con un token gastado. Resetear ante toda respuesta HTTP cubre también `RATE_LIMITED`/`VALIDATION_FAILED` posteriores al verify, sin castigar un fallo de red previo al servidor. |
| D-UI-4 | Recarga / primer plano en celular | Al recargar, el estado React nace vacío: no hay token persistido; el widget se renderiza nuevo y el loader reutiliza el script cacheado/etiqueta existente. Para volver de background / bfcache: `pagehide` limpia el token (`onToken("")`); `visibilitychange` a visible con token presente o tras ocultarse ≥ `240 s` (margen de seguridad de los 300 s) limpia y resetea; `pageshow` con `event.persisted` (bfcache) limpia y resetea/remonta siempre. Sin token y sin widget vencido no se resetea (evita parpadeo innecesario). | En móvil los timers se throttlean en segundo plano y el callback de expiración puede llegar tarde; además bfcache restaura DOM y estado con un token viejo. Limpiar en `pagehide` evita que el snapshot de bfcache contenga el token, y resetear al volver garantiza un challenge nuevo. Función pura `shouldResetOnForeground` para testear sin DOM. |
| D-UI-5 | Tamaño y modo móvil | Render explícito con `size: "flexible"` (ancho adaptable al contenedor del formulario), `theme: "dark"` (el sitio usa fondo `#0B0F19`/superficie `#151c2b`), `appearance` por defecto (widget visible) y challenge gestionado estándar de Cloudflare (no invisible/execute). Contenedor `w-full min-h-[65px]` con centrado y `overflow-hidden`; sin scroll horizontal en 320 px. | `flexible` evita recortes del iframe de 300 px en pantallas angostas y mantiene el widget legible; `dark` evita contraste roto contra el tema oscuro. El modo visible/gestionado permite interacción cuando Cloudflare la exija y no oculta el estado anti-bot. |
| D-UI-6 | Accesibilidad | El slot conserva su tarjeta y textos actuales; el widget se anuncia dentro de la sección. Estados: `loading` con `aria-busy="true"` y texto visual/oculto “Cargando verificación anti-bot…”; `unavailable` (sin site key usable en prod, error de script/render) con `role="alert"`, `data-testid="turnstile-unavailable"`, copy en español e instrucción de reintentar más tarde, sin widget ni input; error/timeout de widget con `role="alert"` y botón “Reintentar verificación” (`min-h-11`, foco visible); expiración con mensaje `aria-live="polite"` no intrusivo; input de dev con `<label htmlFor>`, `autoComplete="off"`, foco visible y `aria-invalid`/`aria-describedby` cuando el slot pasa `showError`. El iframe de Cloudflare mantiene su propia accesibilidad; no se le quita foco al usuario desde un alert. | Cumple WCAG AA con los tokens existentes (`text-text`, `text-muted`, `text-danger`, `focus-visible:outline-action`) y la convención de `role="alert"`/`aria-describedby` que ya usan los formularios. No se inventan colores ni componentes. |
| D-UI-7 | Site key runtime / request-time | `resolveTurnstileSiteKey(env)` server-only en `src/features/checkout/lib/turnstile/site-key.ts` (dueño único, reusa `isTurnstileTestKey`). Las cuatro páginas resuelven la key **en servidor** y la pasan como prop (`turnstileSiteKey`). `/checkout/pago` ya es request-time por sesión/moneda; `/pedido/recuperar`, `/register` y `/recuperar-contrasena` llaman `await connection()` dentro del `Suspense` existente antes de resolver. Prohibido `NEXT_PUBLIC_*`. | Un cambio de `TURNSTILE_SITE_KEY` en el entorno no exige rebuild; evita hornear el valor en el static shell de Cache Components. La key pública nunca se inlinea en el bundle cliente desde el entorno. |
| D-UI-8 | Guard R5 único | `src/features/checkout/lib/turnstile/guard.ts` exporta `isTurnstileTestKey` (`/^[123]x0{10,}/` sobre el valor recortado) y `isProductionEnv`. Lo usan `resolveTurnstileSiteKey` y `createTurnstileCaptchaPort`. En producción: site key test → `null` + warning `turnstile.test_key_in_production` con `variable: "TURNSTILE_SITE_KEY"`; secret test o site key test en `verify` → `CAPTCHA_FAILED` sin `fetchFn` + warning por variable (sin valor). En development/test se permiten. | Una sola fuente para el patrón, sin duplicarlo entre resolver y verify (AC-GUARD-1…4). `logEvent("warn", ...)` admite campos planos: un warning por variable afectada, nunca el valor ni el token. |
| D-UI-9 | Estrategia de tests | Lógica pura en `.ts` testeable con `node --test --experimental-strip-types`; `fetchFn` inyectado para `verify`; loader con dobles de `document`/`window` inyectados (sin DOM real); SSR sentinel compilando los `.tsx` con `typescript.transpileModule` y renderizando con `react-dom/server` (`renderToStaticMarkup`), sin JSDOM y sin red. Guardar `globalThis.fetch`/no llamar a `challenges.cloudflare.com`. | Correr en `test:checkout` y `test:cuenta` (runners actuales con `stub-server-only` y PG gated). Permite cubrir markup productivo (ausencia del input manual) y transiciones del widget/loader sin navegador ni red real (R8). |
| D-UI-10 | Errores / copy | El servidor no cambia códigos ni contratos: `CAPTCHA_FAILED` sigue siendo 422. En UI: Checkout/Recover usan `checkoutErrorCopy("CAPTCHA_FAILED")`; Registro usa `authActionMessage("CAPTCHA_FAILED")`; `RequestResetForm` deja de mostrar `problem.detail` crudo y mapea por `code` (reusa el mismo texto de `CAPTCHA_FAILED`, `TOKEN_INVALID` local, fallback genérico). El error de configuración/script es local del widget y no expone valores de entorno. | Evita filtrar internos por `detail` y mantiene un único copy por código en cada superficie. |

## 2. Arquitectura y archivos

```text
src/components/turnstile/                 (compartido; NO importa features/ ni app/)
  types.ts              tipos TurnstileWidgetProps, TurnstileApi, callbacks, estados
  model.ts              funciones/reducers puros: token normalizado, máquina del widget,
                        challenge reducer (resetKey/token) y shouldResetOnForeground
  load-turnstile-script.ts  loader con dedupe/timeout/retry e inyección de dependencias
  use-turnstile-challenge.ts  hook delgado para formularios (useReducer + reset helpers)
  TurnstileWidget.tsx   componente cliente: dev input / widget real / estados accesibles
  TurnstileSlotView.tsx vista presentacional pura (sin hooks) para SSR sentinel
  index.ts              reexports públicos

src/features/checkout/lib/turnstile/    (dueño server-side del puerto)
  guard.ts              isTurnstileTestKey, isProductionEnv (compartido con verify/site-key)
  site-key.ts           resolveTurnstileSiteKey(env) server-only (+ warning R5)
  verify.ts             secret canónico TURNSTILE_SECRET_KEY, guard R5, siteverify (existente)

src/features/checkout/components/
  guest-turnstile-slot.tsx   conserva tarjeta y testid; suma siteKey/resetKey y delega en TurnstileWidget
  checkout-payment-client.tsx suma turnstileSiteKey + useTurnstileChallenge + reset tras respuesta
  order-recover-client.tsx   suma turnstileSiteKey + useTurnstileChallenge + reset tras respuesta

src/features/cuenta/
  components/turnstile-slot.tsx       suma siteKey/resetKey y delega en TurnstileWidget
  components/password-reset-form.tsx  RequestResetForm recibe siteKey, usa challenge hook y mapea code
src/features/auth-pages/components/register-form.tsx  suma turnstileSiteKey, challenge hook y reset

src/app/(shop)/checkout/pago/page.tsx       resuelve site key (ya request-time) y pasa prop
src/app/(shop)/pedido/recuperar/page.tsx    connection() dentro de Suspense + resuelve site key
src/app/(auth)/register/page.tsx            connection() dentro de Suspense + resuelve site key
src/app/(auth)/recuperar-contrasena/page.tsx connection() dentro de Suspense + resuelve site key
```

Reglas de capa: `src/components/turnstile/**` sólo importa React y módulos propios; los slots
(`features/**`) importan `@/components/turnstile`; las páginas (`app/**`) importan el resolver
server-only y las features; el resolver/verify viven en Checkout (dueño único del puerto) y Cuenta
los consume sin reimplementarlos (AC-CUENTA-1, AC-CUENTA-2).

## 3. Contratos (conceptuales)

```ts
// src/features/checkout/lib/turnstile/guard.ts (server-safe, puro)
export function isTurnstileTestKey(value: string): boolean; // /^[123]x0{10,}/ sobre trim
export function isProductionEnv(env: Record<string, string | undefined>): boolean;

// src/features/checkout/lib/turnstile/site-key.ts (server-only)
export function resolveTurnstileSiteKey(env?: NodeJS.ProcessEnv): string | null;
// trim; vacío -> null; en production test key -> warning + null; nunca NEXT_PUBLIC_*

// src/features/checkout/lib/turnstile/verify.ts (server-only, existente + guard)
export function resolveTurnstileSecret(env?: Record<string, string | undefined>): string | null;
// lee SÓLO TURNSTILE_SECRET_KEY (trim), alias eliminados
// createTurnstileCaptchaPort({ env, fetchFn, timeoutMs }) conserva CaptchaPort.verify:
// secret faltante/test-en-prod o site key test-en-prod -> CAPTCHA_FAILED sin fetch + warn
```

```ts
// src/components/turnstile/types.ts
export type TurnstileWidgetProps = {
  siteKey: string | null;
  onToken: (token: string) => void;
  resetKey?: number;          // default 0; cambio -> limpiar token + reset/remount
  devInputId?: string;        // "turnstile-dev-token" (Checkout) | "turnstile-token" (Cuenta)
  describedBy?: string;
  invalid?: boolean;
};

export type TurnstileWidgetStatus =
  | "idle" | "loading" | "ready" | "success"
  | "expired" | "error" | "unavailable" | "dev-input";

export type TurnstileRenderOptions = {
  sitekey: string;
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
  "timeout-callback": () => void;
  theme: "dark";
  size: "flexible";
};
export type TurnstileApi = {
  render(container: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId?: string): void;
  remove(widgetId?: string): void;
};
```

```ts
// src/components/turnstile/model.ts (puro, sin React ni DOM)
export function normalizeTurnstileToken(raw: string): string; // trim()
export function shouldResetOnForeground(input: {
  hasToken: boolean;
  hiddenMs: number | null;
  now: number;
  issuedAt: number | null;
}): boolean; // token presente o antigüedad/ocultamiento >= 240_000 ms
export function turnstileWidgetReducer(state, event): state; // transiciones de sección 4
export function turnstileChallengeReducer(state, action): {
  token: string;
  resetKey: number;
}; // tokenReceived / clearToken / resetAfterResponse / reset
```

`useTurnstileChallenge()` expone `{ token, setTokenFromWidget, resetKey, clearToken,
resetAfterResponse }`. `resetAfterResponse` hace `token=""` + `resetKey+1`; se invoca en cada
`finally` donde hubo `Response` HTTP (éxito o error), no en un fallo de red antes de respuesta.

```ts
// src/components/turnstile/load-turnstile-script.ts
export const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
export function createTurnstileScriptLoader(deps?: {
  document?: Document;
  window?: Window & { turnstile?: TurnstileApi };
  timeoutMs?: number;
}): () => Promise<TurnstileApi>;
```

## 4. Máquina de estados y ciclo de vida

Estados del widget:

- `idle` → en `useEffect`, si `siteKey` usable: `loading` (loader); si no hay site key:
  - `NODE_ENV === "production"` → `unavailable` (error accesible, sin widget/input);
  - `NODE_ENV !== "production"` → `dev-input` (input manual, `onChange` → `normalizeTurnstileToken`).
- `loading` → script OK + `window.turnstile.render(container, options)` → `ready`; error/timeout del
  script o `render` lanza → `error` (fail-closed, `onToken("")`, botón reintentar que remakea el
  loader/instancia).
- `ready` → `callback(token)` → `success` + `onToken(token)` (sólo si el widgetId sigue vigente;
  callbacks tardíos de instancias viejas se ignoran).
- `success`/`ready` → `expired-callback` → `onToken("")`, `reset(widgetId)`; si reset falla, remount
  (`instanceKey++`); estado `expired` con aviso `aria-live="polite"`.
- `error-callback` / `timeout-callback` → `onToken("")`, estado `error`, alerta accesible + botón
  reintentar (reset/remount).
- Cambio de `resetKey` (o `siteKey`): efecto limpia token vía `onToken("")`, llama
  `reset(widgetId)` o remonta manteniendo el contenedor; no reinyecta el script si ya está cargado.
- Eventos globales (`useEffect`): `pagehide` → `onToken("")`; `visibilitychange` a visible con
  `shouldResetOnForeground` → `onToken("")` + reset/remount; `pageshow` con `persisted` → limpiar +
  reset/remount. Cleanup de listeners/timers en unmount.
- Unmount: `remove(widgetId)` si existe; liberar callback refs; no tocar el `<script>` global
  (dedupe para próximos montajes/navegación cliente).

El render inicial SSR (sin efectos) muestra: contenedor del widget (`data-testid="turnstile-widget"`)
cuando `siteKey` usable; estado `role="alert"` `data-testid="turnstile-unavailable"` en producción
sin key; input manual sólo en no-producción sin key. En producción **ninguna** rama contiene
`turnstile-token-input`/`turnstile-dev-token` (AC-UI-2, AC-CUENTA-3/6).

## 5. Cableado por superficie

| Superficie | Página (server) | Cliente | Slot / widget | Token y reset |
|---|---|---|---|---|
| Checkout invitado `/checkout/pago` | `CheckoutPagoBody` (ya request-time) llama `resolveTurnstileSiteKey()` y pasa `turnstileSiteKey` | `CheckoutPaymentClient` (sólo `sessionEmail === null` monta slot) | `GuestTurnstileSlot` → `TurnstileWidget` | `useTurnstileChallenge`; limpia/resetea tras respuesta HTTP; ante `CAPTCHA_FAILED` copy por `checkoutErrorCopy`; con sesión no hay slot/token |
| Recuperar pedidos `/pedido/recuperar` | dentro del `Suspense` actual: `await connection(); resolveTurnstileSiteKey()` | `OrderRecoverClient` (prop `turnstileSiteKey`) | `GuestTurnstileSlot` → `TurnstileWidget` | mismo hook/reset; tras `200` el formulario sigue visible, pero el token se limpia porque fue de un solo uso |
| Registro `/register` | `RegisterPageBody` (dentro de `Suspense`): `await connection()` antes de resolver la key | `RegisterForm` (prop `turnstileSiteKey`) | `TurnstileSlot` → `TurnstileWidget` | mismo hook/reset; `CAPTCHA_FAILED` vía `authActionMessage`; éxito muestra `register-success` |
| Recuperación contraseña `/recuperar-contrasena` | `RecuperarContrasenaBody` (dentro de `Suspense`): `await connection()`; resuelve key; la pasa a `PasswordResetForm` | `PasswordResetForm` → sólo `RequestResetForm` recibe `siteKey` (el form con `token` no monta captcha) | `TurnstileSlot` → `TurnstileWidget` | mismo hook/reset; mapeo por `code` sin `detail` crudo; tras `200` muestra estado enviado |

Los slots conservan `data-testid="turnstile-slot"`, título “Verificación anti-bot”, descripción y
clases visuales existentes; el input de dev conserva `data-testid="turnstile-token-input"` y su
`id` histórico por slot. No se cambia el campo de payload (`captchaToken`/`turnstileToken`) ni los
endpoints/acciones.

## 6. Estrategia de tests (sin red real)

| Archivo(s) | Qué cubre | Cómo evita red/DOM |
|---|---|---|
| `tests/checkout/turnstile.test.ts` (extender) | Secret canónico único (alias ignorados → `CAPTCHA_FAILED` sin fetch); token inválido; `success:false`; red/timeout; **R5** prod con secret test y/o site key test → `CAPTCHA_FAILED`, `fetchFn` no llamado, exactamente el warning esperado por variable y sin valor; dev/test permiten claves test; patrón de 9 vs 10 ceros, mayúscula y prefijo `0x` | `fetchFn` inyectado; captura de `console.warn` o sink; `env` inyectado |
| `tests/checkout/turnstile-config.test.ts` | `resolveTurnstileSecret` sólo `TURNSTILE_SECRET_KEY`; `resolveTurnstileSiteKey` trim/vacío/runtime con entornos distintos; R5 site key en prod → `null` + warning sin valor; dev/test permitidas; ausencia de alias/NEXT_PUBLIC en `src/features/checkout/lib/turnstile/**` | Funciones puras/server-only con `env` inyectado |
| `tests/checkout/turnstile-client.test.ts` | `model`: reducer de widget (loading/ready/success/expired/error/timeout/retry/reset/ignore stale), `normalizeTurnstileToken`, `shouldResetOnForeground`, challenge reducer (resetKey +1 y token vacío tras respuesta; conserva en error de red); loader: dedupe de script/window.turnstile, timeout, error y retry | Dobles inyectados de `document`/`window.turnstile`; sin `fetch` global; sin JSX |
| `tests/checkout/turnstile-html.test.ts` | Sentinel SSR: `TurnstileWidget`/slots con `NODE_ENV=production` y siteKey usable → widget y sin input; prod sin siteKey/R5 → `role="alert"` + `turnstile-unavailable` y sin input; dev sin siteKey → input `turnstile-token-input` con id correcto; dev con siteKey → widget sin input. Verifica callbacks/opciones de render con doble de `TurnstileApi` | Compila `.tsx` con `typescript.transpileModule` y renderiza con `react-dom/server` (`renderToStaticMarkup`); dobles sin red |
| `tests/checkout/turnstile-static.test.ts` | `/checkout/pago` y `/pedido/recuperar` usan resolver server-side; `/pedido/recuperar` llama `connection()` dentro de `Suspense`; sin `NEXT_PUBLIC_TURNSTILE_`, sin lectura de site key en `'use client'`; un solo `turnstile.render` en `src/`; `.env.example` declara sólo nombres canónicos commented | Lectura de fuentes/estructural |
| `tests/cuenta/turnstile-html.test.ts` | AC-CUENTA-1…6: registro y recuperación usan `TurnstileWidget` compartido (no implementación paralela); SSR prod devuelve widget/no input, error accesible/sin input sin key, dev input con id `turnstile-token`; páginas pasan `siteKey` y son request-time; `CAPTCHA_FAILED` resetea vía hook/reducer; copy sin `detail` crudo | Igual patrón de transpile + `renderToStaticMarkup`, sin red; tests `.test.ts` captados por `run-cuenta-tests.mjs` |
| Wiring de submit (unit/static) | Checkout, Recover, Registro y RequestReset llaman `resetAfterResponse` en respuesta HTTP y bloquean submit cuando `token === ""` / `pending`; checkout con sesión no monta slot | Reducer puro + asserts estructurales/SSR; sin navegador |

Segundo eje: contrato externo (URL `api.js?render=explicit`, callbacks/opciones de `render`),
tiempo (expiración 300 s / margen 240 s, timeout script 10 s, siteverify 5 s), seguridad (fail-closed,
R5 sin filtrar valores, token no persistido/logueado) y carrera (callbacks tardíos, doble submit,
reset durante carga). `npm run test:checkout` y `npm run test:cuenta` deben quedar verdes con
`DATABASE_URL_TEST` de la BD propia; no se llama a Cloudflare ni se descarga el script.

## 7. Riesgos, bordes y deuda

- **StrictMode/efectos dobles:** callbacks por ref estable, cleanup de widget/listeners, guard por
  `widgetId`/generación; el script dedupe evita doble inyección.
- **CSP futura (D-3):** sin CSP hoy; al introducirla debe permitir `challenges.cloudflare.com`
  (script + frame/conexiones del widget). No se toca `src/proxy.ts`/`next.config.ts` en este ciclo.
- **SRI (D-5) y prueba real (D-6):** no cambian; validación manual en deploy con claves reales.
- **Dependencia externa caída/bloqueada:** loader/render falla → estado `error` accesible, submit
  deshabilitado, sin input manual; reversible.
- **Fuera de alcance:** lógica server-side de Cuenta (`register-user`, `password-reset`, `captcha.ts`
  más allá del puerto compartido), contratos HTTP, DB/migraciones, rate limits, checkout con sesión.
- **Deuda residual:** `specs/checkout/spec.md` y `specs/checkout-ui/spec.md` conservan la mención
  histórica a D-4 “Cuenta fuera de esta enmienda”; esta spec la cierra y no se reabren esas specs
  para evitar un tercer re-sello fuera del pedido.

## 8. Referencias

📚 `specs/checkout-turnstile/{spec,explore}.md`, `specs/cuenta/spec.md`,
`specs/checkout/{spec,design}.md`, `src/features/checkout/lib/turnstile/verify.ts`,
`src/features/checkout/components/{guest-turnstile-slot,checkout-payment-client,order-recover-client}.tsx`,
`src/features/cuenta/components/{turnstile-slot,password-reset-form}.tsx`,
`src/features/auth-pages/components/register-form.tsx`, `src/lib/log/app-log.ts`,
`node_modules/next/dist/docs/01-app/03-api-reference/02-components/script.md`,
`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/connection.md`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/frontend-layers.mdc e3e1370e
