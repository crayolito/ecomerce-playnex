# Tasks — checkout-turnstile (widget compartido, site key runtime, secret canónico y guard)

> Fecha: 2026-12-14. Base: `spec/checkout-turnstile` (`3843f43`) / rama
> `spec/checkout-turnstile-design`. Diseño: `specs/checkout-turnstile/design.md`.
> **Apply pendiente**: no arranca hasta OK del dev a spec+design+tasks y sello vigente de
> `specs/checkout-turnstile`. Este archivo no toca `src/**`.
>
> **Presupuesto de revisión:** cada unidad de commit debe quedar **< 400 líneas stageadas**
> (tests incluidos; `specs/` está excluido del presupuesto). Si una unidad se pasa, partirla en
> `Ux-a`/`Ux-b` antes de commitear; no usar `SDD_SIZE_EXCEPTION` sin autorización explícita del dev.
> Convención de commits: sin trailers de IA. Antes de cerrar: `npm run test:checkout`,
> `npm run test:cuenta`, `npm run typecheck`/`npx tsc --noEmit` y `npm run sdd:verify` si el hook
> pide recibo. `DATABASE_URL_TEST` apunta a la BD propia del worktree (no tocar otras).

## Preflight (cuando el dev autorice apply)

- [ ] P0 Verificar worktree/rama limpia y base con el sello de spec vigente; leer
      `specs/checkout-turnstile/{spec,design,tasks,explore}.md`.
- [ ] P1 Confirmar que `TURNSTILE_SITE_KEY`/`TURNSTILE_SECRET_KEY` no existen como
      `NEXT_PUBLIC_*` y que no hay migraciones nuevas; sin dependencias npm.
- [ ] P2 Revisar la API pública vigente de Turnstile (`api.js?render=explicit`,
      `window.turnstile.render/reset/remove` y callbacks) contra la doc oficial antes de escribir
      el widget; si cambió un nombre, actualizar `design.md`/`tasks.md` y avisar (no inventar).

## U1 — Núcleo server-side: guard R5, secret canónico y resolver de site key

**Archivos:** `src/features/checkout/lib/turnstile/guard.ts` (nuevo),
`src/features/checkout/lib/turnstile/site-key.ts` (nuevo),
`src/features/checkout/lib/turnstile/verify.ts` (ajuste),
`tests/checkout/turnstile.test.ts` (extender), `tests/checkout/turnstile-config.test.ts` (nuevo).
**Presupuesto estimado:** ~280–340 líneas stageadas (partir tests si supera 400).

- [ ] 1.1 Crear `guard.ts` con `isTurnstileTestKey` (`/^[123]x0{10,}/` sobre `trim`) e
      `isProductionEnv(env)`; sin `server-only` para poder testearlo puro.
- [ ] 1.2 Crear `site-key.ts` (`import "server-only"`) con `resolveTurnstileSiteKey(env)`:
      lee `TURNSTILE_SITE_KEY`, trim, vacío → `null`; en production + test key → warning
      `turnstile.test_key_in_production` con `variable: "TURNSTILE_SITE_KEY"` (sin valor) y
      `null`; nunca lee `NEXT_PUBLIC_*`.
- [ ] 1.3 Ajustar `verify.ts`: `resolveTurnstileSecret` lee **sólo**
      `TURNSTILE_SECRET_KEY` (eliminar alias `CLOUDFLARE_TURNSTILE_SECRET_KEY` y
      `TURNSTILE_SECRET`); antes de `fetch`, en production, si secret y/o site key matchean test
      key → `BusinessError(CAPTCHA_FAILED)` sin `fetchFn` y warning por variable afectada sin
      valores. Conservar timeout 5000 ms, token ≤2048 y forma de `CaptchaPort`.
- [ ] 1.4 Tests: AC-CFG-1/4 (secret único, alias ignorados sin fetch), AC-GUARD-1…4
      (prod secret test, prod site key test, ambas, `development`/`test` permiten; 9 vs 10 ceros,
      mayúscula/`0x`; exactamente un warn por variable, sin valor ni token), y
      `resolveTurnstileSiteKey` (trim/vacío/distintos entornos/runtime; R5). No debilitar tests
      existentes; ampliarlos.

## U2 — Widget compartido: lógica pura, loader y hook de challenge

**Archivos:** `src/components/turnstile/types.ts`, `model.ts`, `load-turnstile-script.ts`,
`use-turnstile-challenge.ts` (nuevos),
`tests/checkout/turnstile-client.test.ts` (nuevo).
**Presupuesto estimado:** ~320–380 líneas stageadas.

- [ ] 2.1 `types.ts`: props del widget, estados, `TurnstileRenderOptions` con `theme: "dark"`,
      `size: "flexible"`, callbacks `callback`, `expired-callback`, `error-callback`,
      `timeout-callback`; `TurnstileApi` con `render/reset/remove`.
- [ ] 2.2 `model.ts` puro (sin React/DOM):
      - `normalizeTurnstileToken` (`trim`).
      - `turnstileWidgetReducer`: `idle/loading/ready/success/expired/error/unavailable/dev-input`;
        callbacks de expiración/error/timeout limpian token; reset/retry/invalidación de
        callbacks tardíos; `instanceKey`.
      - `turnstileChallengeReducer` + helpers `resetAfterResponse` (token `""`, `resetKey+1`) y
        `resetAfterNetworkError` (conserva token).
      - `shouldResetOnForeground`: token presente, `hiddenMs >= 240_000` o antigüedad del token
        ≥ 240_000 ms.
- [ ] 2.3 `load-turnstile-script.ts`: URL
      `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`; inyección
      `async`/`defer` con `data-turnstile-script`; dedupe por `window.turnstile` y etiqueta
      existente; timeout 10 s; rechazo en `onerror`; retry limpia promesa/etiqueta fallida.
      Dependencias `document`/`window`/`timeoutMs` inyectables (sin DOM global en tests).
- [ ] 2.4 `use-turnstile-challenge.ts`: hook delgado con `useReducer` sobre
      `turnstileChallengeReducer`; expone `token`, `setTokenFromWidget`, `clearToken`, `resetKey`,
      `resetAfterResponse`, `resetAfterNetworkError`. Sin lógica duplicada en formularios.
- [ ] 2.5 Tests de lógica/loader: todas las transiciones del reducer (expiración/error/timeout →
      token vacío; reset/remount; callbacks viejos ignorados), challenge reducer (HTTP response
      resetea; fallo de red conserva), `shouldResetOnForeground`, loader (dedupe con
      `window.turnstile` existente, dedupe de `<script>`, timeout, error, retry), dobles de
      `document`/`window`; fallar si se intenta usar `fetch`/red real.

## U3 — `TurnstileWidget` visual, accesibilidad y sentinel SSR compartido

**Archivos:** `src/components/turnstile/TurnstileWidget.tsx`, `TurnstileSlotView.tsx`,
`index.ts` (nuevos), `tests/checkout/turnstile-html.test.ts` (nuevo).
**Presupuesto estimado:** ~300–380 líneas stageadas.

- [ ] 3.1 `TurnstileSlotView.tsx` presentacional puro para SSR: con `siteKey` usable renderiza
      contenedor `data-testid="turnstile-widget"` (placeholder/estado); en producción sin site key
      renderiza `data-testid="turnstile-unavailable"` con `role="alert"` y copy “La verificación
      anti-bot no está disponible. Intentá de nuevo más tarde.”; en no-producción sin site key
      renderiza input manual `data-testid="turnstile-token-input"` con `id={devInputId}`, label,
      `autoComplete="off"`, foco visible y `aria-invalid`/`aria-describedby` según props.
      En producción **nunca** renderiza input.
- [ ] 3.2 `TurnstileWidget.tsx` (`"use client"`): usa loader + reducer/efectos; en `useEffect`
      con site key carga script y llama `window.turnstile.render(container, { sitekey, callback,
      "expired-callback", "error-callback", "timeout-callback", theme: "dark", size: "flexible" })`;
      guarda `widgetId`; cleanup `remove(widgetId)`; `onToken` por ref estable. `resetKey` /
      cambio de `siteKey` limpia token y `reset(widgetId)` o remonta. Expiración/error/timeout
      → `onToken("")`; error/reintento con `role="alert"` y botón “Reintentar verificación”
      (`min-h-11`); expiración con `aria-live="polite"`. Fallo de script/render → estado error
      accesible y submit deshabilitado (token vacío).
- [ ] 3.3 Eventos móviles/bfcache: `pagehide` limpia token; `visibilitychange` visible con
      `shouldResetOnForeground` limpia+reset; `pageshow` con `persisted` limpia+reset/remonta.
      Cleanup de listeners/timers; callbacks tardíos ignorados por `widgetId`/generación.
- [ ] 3.4 Tests SSR sentinel (sin JSDOM/red): compilar los `.tsx` con
      `typescript.transpileModule` (`CommonJS`, `ReactJSX`) y renderizar con
      `react-dom/server` (`renderToStaticMarkup`), con `NODE_ENV` conmutado y restaurado:
      - producción + site key usable → contenedor widget, sin `turnstile-token-input`/
        `turnstile-dev-token`;
      - producción sin site key (y site key R5 resuelta a `null`) → `role="alert"` +
        `turnstile-unavailable`, sin widget ni input;
      - no-producción sin site key → input con id correspondiente;
      - no-producción con site key → widget, sin input.
      Probar también `normalizeTurnstileToken` (trim) y que `render` reciba las opciones/callbacks
      esperados con doble de `TurnstileApi`.

## U4 — Cableado Checkout y recuperación de pedidos

**Archivos:** `src/features/checkout/components/guest-turnstile-slot.tsx`,
`checkout-payment-client.tsx`, `order-recover-client.tsx`,
`src/app/(shop)/checkout/pago/page.tsx`, `src/app/(shop)/pedido/recuperar/page.tsx`,
`tests/checkout/turnstile-static.test.ts` y `tests/checkout/turnstile-html.test.ts` (ampliar).
**Presupuesto estimado:** ~280–360 líneas stageadas.

- [ ] 4.1 `GuestTurnstileSlot`: props `{ siteKey, onToken, resetKey? }`; conserva
      `data-testid="turnstile-slot"`, tarjeta, título, descripción y layout; monta
      `TurnstileWidget` con `devInputId="turnstile-dev-token"`; sin input manual propio.
- [ ] 4.2 `/checkout/pago`: `CheckoutPagoBody` llama `resolveTurnstileSiteKey()` (ya
      request-time) y pasa `turnstileSiteKey` a `CheckoutPaymentClient`; éste sólo monta el slot
      si `sessionEmail === null`. Integrar `useTurnstileChallenge`; conservar `captchaToken`,
      `canSubmit`, payload e idempotencia; en `finally` con `Response` HTTP llamar
      `resetAfterResponse` (cubre `CAPTCHA_FAILED` y éxito); sin respuesta (red) conservar token
      con `resetAfterNetworkError`. Copy de `CAPTCHA_FAILED` por `checkoutErrorCopy`.
- [ ] 4.3 `/pedido/recuperar`: dentro del `Suspense`, cuerpo async con `await connection()` y
      `resolveTurnstileSiteKey()`; pasar `turnstileSiteKey` a `OrderRecoverClient`. Integrar
      challenge hook y reset tras `Response` (éxito o error; el formulario de éxito sigue visible).
- [ ] 4.4 Tests: estáticos (resolver server-side en ambas páginas, `connection()` en
      recuperar, ausencia de `NEXT_PUBLIC_TURNSTILE_`, ausencia de lectura de site key en
      `'use client'`, un solo `turnstile.render`), SSR sentinel de `GuestTurnstileSlot` en
      producción/dev (sin input en prod en ambos estados), y unit del reducer/hook para reset tras
      `CAPTCHA_FAILED`/éxito y bloqueo de submit con token vacío.

## U5 — Cableado Cuenta (registro y recuperación de contraseña)

**Archivos:** `src/features/cuenta/components/turnstile-slot.tsx`,
`src/features/cuenta/components/password-reset-form.tsx`,
`src/features/auth-pages/components/register-form.tsx`,
`src/app/(auth)/register/page.tsx`,
`src/app/(auth)/recuperar-contrasena/page.tsx`,
`tests/cuenta/turnstile-html.test.ts` (nuevo; `.test.ts` para ser captado por el runner de Cuenta).
**Presupuesto estimado:** ~300–380 líneas stageadas.

- [ ] 5.1 `TurnstileSlot` de Cuenta: props suman `siteKey` y `resetKey?`; conserva
      `data-testid="turnstile-slot"`, copy, `showError`/`errorId` y estilos; delega en
      `TurnstileWidget` con `devInputId="turnstile-token"`; se elimina su input manual propio.
- [ ] 5.2 `/register`: en `RegisterPageBody` (dentro de `Suspense`), `await connection()`,
      resolver `resolveTurnstileSiteKey()` y pasar `turnstileSiteKey` a `RegisterForm`. En
      `RegisterForm` integrar `useTurnstileChallenge`; pasar `siteKey`/`resetKey` al slot;
      `submitDisabled` ya depende de `turnstileToken === ""`; tras respuesta de `registerAction`
      (ok o error, incluye `CAPTCHA_FAILED`) resetear token/widget; conservar copy
      `authActionMessage`.
- [ ] 5.3 `/recuperar-contrasena`: en `RecuperarContrasenaBody` (dentro de `Suspense`),
      `await connection()`, resolver site key y pasarla a `PasswordResetForm`; sólo
      `RequestResetForm` la usa (`CompleteResetForm` con `token` no monta captcha). Integrar
      challenge hook y reset tras `Response`; mapear error por `problem.code` sin mostrar
      `problem.detail` crudo (reusar texto central de `CAPTCHA_FAILED`, `TOKEN_INVALID` local y
      fallback genérico); `submit` deshabilitado sin token.
- [ ] 5.4 Tests Cuenta (AC-CUENTA-1…6): SSR sentinel de `TurnstileSlot` y pantallas de registro
      y recuperación en producción/dev (sin `turnstile-token`/`turnstile-token-input`/
      `turnstile-dev-token` en prod; widget con key; error accesible sin key; input dev sólo en
      no-producción sin key); estáticos (ambas páginas request-time y pasan `siteKey`; sin
      lectura de entorno en `features/cuenta/**`/`features/auth-pages/**`; único
      `TurnstileWidget`/sin implementación paralela; `CAPTCHA_FAILED` dispara reset; copy sin
      `detail`); no debilitar tests existentes de Cuenta.

## U6 — Env/docs, auditoría estática y verificación final

**Archivos:** `.env.example`, `docs/ops/env-produccion.md`, `docs/ops/despliegue-1.md`,
`tests/checkout/turnstile-static.test.ts` (ampliar).
**Presupuesto estimado:** ~80–180 líneas stageadas (docs pueden variar; si supera 400, separar
docs del test).

- [ ] 6.1 `.env.example`: agregar comentadas `# TURNSTILE_SITE_KEY=` y
      `# TURNSTILE_SECRET_KEY=` (sin valores reales); ninguna `NEXT_PUBLIC_TURNSTILE_*`.
- [ ] 6.2 Actualizar/regenerar `docs/ops/env-produccion.md` con el audit de env vigente:
      ambos nombres canónicos leídos por el código y declarados en `.env.example`; quitar
      instrucciones activas de los alias eliminados en `docs/ops/despliegue-1.md`.
- [ ] 6.3 Test estático: presencia de ambos nombres comentados en `.env.example`, ausencia de
      alias en `src/features/checkout/lib/turnstile/**`, ausencia de `NEXT_PUBLIC_TURNSTILE_*` en
      `src/**`/tests, y docs sin presentar alias como activos.
- [ ] 6.4 Verificación final: `npx tsc --noEmit`, `npm run lint`, `npm run test:checkout`,
      `npm run test:cuenta` (con `DATABASE_URL_TEST` del worktree), `npm run sdd:verify` si el
      hook lo requiere; revisar que no haya red real en tests ni cambios fuera de scope
      (sin tocar `src/proxy.ts`, `next.config.ts`, rutas `/api/**`, migraciones ni dependencias).

## Trazabilidad AC → tareas

| AC | Tareas |
|---|---|
| AC-CFG-1…4 | U1 (1.1–1.4), U4 (4.2–4.4), U5 (5.2–5.4), U6 (6.1–6.3) |
| AC-GUARD-1…4 | U1 (1.1–1.4), U3 (3.2), U4 (4.2), U5 (5.2) |
| AC-UI-1…5 | U2 (2.1–2.5), U3 (3.1–3.4), U4 (4.1–4.4) |
| AC-CUENTA-1…6 | U3 (3.1–3.4), U5 (5.1–5.4), U6 (6.4) |
| AC-TEST-1…2 | U1–U5 (tests con fetch/dobles inyectados y sentinels SSR sin red) |
| D-4 cerrada | U3–U5 + sentinels de U4/U5 |

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/frontend-layers.mdc e3e1370e
